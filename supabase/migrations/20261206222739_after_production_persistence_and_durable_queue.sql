-- AFTER production persistence: project documents, graph snapshots, durable jobs,
-- distributed leases, OAuth state, encrypted GitHub token vault and webhook dedup.
-- All application tables are private to the server-side service_role client.
CREATE EXTENSION IF NOT EXISTS pgmq;

CREATE TABLE IF NOT EXISTS public.after_projects (
  id text PRIMARY KEY,
  owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  legacy_owner_id text,
  document jsonb NOT NULL DEFAULT '{}'::jsonb,
  version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS after_projects_owner_updated_idx
  ON public.after_projects (owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS after_projects_legacy_owner_idx
  ON public.after_projects (legacy_owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS after_projects_repository_idx
  ON public.after_projects ((document ->> 'repository'));
CREATE INDEX IF NOT EXISTS after_projects_document_gin_idx
  ON public.after_projects USING gin (document jsonb_path_ops);

CREATE TABLE IF NOT EXISTS public.after_graph_snapshots (
  project_id text PRIMARY KEY REFERENCES public.after_projects(id) ON DELETE CASCADE,
  analysis_version text NOT NULL DEFAULT 'graph-v2',
  nodes jsonb NOT NULL DEFAULT '[]'::jsonb,
  edges jsonb NOT NULL DEFAULT '[]'::jsonb,
  node_count integer NOT NULL DEFAULT 0,
  edge_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.after_analysis_jobs (
  job_id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES public.after_projects(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','fetching','analyzing','building_graph','completed','failed')),
  attempt_count integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  queue_message_id bigint,
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  lease_expires_at timestamptz,
  heartbeat_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS after_analysis_jobs_project_status_idx
  ON public.after_analysis_jobs (project_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS after_analysis_jobs_owner_status_idx
  ON public.after_analysis_jobs (owner_id, status, scheduled_at);

CREATE TABLE IF NOT EXISTS public.after_analysis_project_leases (
  project_id text PRIMARY KEY REFERENCES public.after_projects(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  worker_id text NOT NULL,
  lease_expires_at timestamptz NOT NULL,
  heartbeat_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.after_oauth_states (
  state text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS after_oauth_states_expiry_idx
  ON public.after_oauth_states (expires_at);

CREATE TABLE IF NOT EXISTS public.after_github_tokens (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  encrypted_access_token jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.after_webhook_deliveries (
  project_id text NOT NULL REFERENCES public.after_projects(id) ON DELETE CASCADE,
  delivery_id text NOT NULL,
  event_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, delivery_id)
);
CREATE INDEX IF NOT EXISTS after_webhook_deliveries_created_idx
  ON public.after_webhook_deliveries (created_at DESC);

CREATE TABLE IF NOT EXISTS public.after_deleted_accounts (
  owner_id uuid PRIMARY KEY,
  deleted_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.after_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.after_graph_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.after_analysis_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.after_analysis_project_leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.after_oauth_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.after_github_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.after_webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.after_deleted_accounts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.after_projects, public.after_graph_snapshots,
  public.after_analysis_jobs, public.after_analysis_project_leases,
  public.after_oauth_states, public.after_github_tokens,
  public.after_webhook_deliveries, public.after_deleted_accounts
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.after_projects, public.after_graph_snapshots,
  public.after_analysis_jobs, public.after_analysis_project_leases,
  public.after_oauth_states, public.after_github_tokens,
  public.after_webhook_deliveries, public.after_deleted_accounts
  TO service_role;

DO $queue$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pgmq.list_queues() WHERE queue_name = 'after_analysis') THEN
    PERFORM pgmq.create('after_analysis');
  END IF;
END;
$queue$;

CREATE OR REPLACE FUNCTION public.after_save_project(
  p_project_id text,
  p_owner_id text,
  p_document jsonb,
  p_merge boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_document jsonb := coalesce(p_document, '{}'::jsonb);
  v_owner_text text := coalesce(nullif(p_owner_id, ''), nullif(v_document ->> 'ownerId', ''));
  v_owner_id uuid;
  v_legacy_owner_id text;
  v_result jsonb;
BEGIN
  IF p_project_id IS NULL OR length(btrim(p_project_id)) = 0 THEN
    RAISE EXCEPTION 'project id is required';
  END IF;
  v_document := pg_catalog.jsonb_set(v_document, '{id}', pg_catalog.to_jsonb(p_project_id), true);
  IF v_owner_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_owner_id := v_owner_text::uuid;
  ELSE
    v_legacy_owner_id := v_owner_text;
  END IF;
  INSERT INTO public.after_projects AS current_project
    (id, owner_id, legacy_owner_id, document, created_at, updated_at)
  VALUES
    (p_project_id, v_owner_id, v_legacy_owner_id, v_document, now(), now())
  ON CONFLICT (id) DO UPDATE SET
    document = CASE
      WHEN p_merge THEN current_project.document || EXCLUDED.document
      ELSE EXCLUDED.document
    END,
    owner_id = coalesce(EXCLUDED.owner_id, current_project.owner_id),
    legacy_owner_id = CASE
      WHEN EXCLUDED.owner_id IS NOT NULL THEN NULL
      WHEN EXCLUDED.legacy_owner_id IS NOT NULL THEN EXCLUDED.legacy_owner_id
      ELSE current_project.legacy_owner_id
    END,
    version = current_project.version + 1,
    updated_at = now()
  RETURNING document INTO v_result;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.after_replace_project_version(
  p_project_id text,
  p_expected_version bigint,
  p_document jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_updated integer;
  v_document jsonb := pg_catalog.jsonb_set(
    coalesce(p_document, '{}'::jsonb),
    '{id}',
    pg_catalog.to_jsonb(p_project_id),
    true
  );
BEGIN
  UPDATE public.after_projects
  SET document = v_document, version = version + 1, updated_at = now()
  WHERE id = p_project_id AND version = p_expected_version;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.after_import_legacy_project(
  p_project_id text,
  p_document jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_document jsonb := pg_catalog.jsonb_set(
    coalesce(p_document, '{}'::jsonb),
    '{id}',
    pg_catalog.to_jsonb(p_project_id),
    true
  );
  v_owner_text text := nullif(v_document ->> 'ownerId', '');
  v_owner_id uuid;
  v_legacy_owner_id text;
  v_inserted integer;
BEGIN
  IF v_owner_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_owner_id := v_owner_text::uuid;
    IF EXISTS (SELECT 1 FROM public.after_deleted_accounts WHERE owner_id = v_owner_id) THEN
      RETURN false;
    END IF;
  ELSE
    v_legacy_owner_id := v_owner_text;
  END IF;

  INSERT INTO public.after_projects (id, owner_id, legacy_owner_id, document)
  VALUES (p_project_id, v_owner_id, v_legacy_owner_id, v_document)
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.after_take_oauth_state(p_state text)
RETURNS TABLE(owner_id uuid, expires_at timestamptz)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  DELETE FROM public.after_oauth_states
  WHERE state = p_state AND expires_at >= now()
  RETURNING after_oauth_states.owner_id, after_oauth_states.expires_at;
$function$;

CREATE OR REPLACE FUNCTION public.after_enqueue_analysis(
  p_job_id text,
  p_project_id text,
  p_owner_id uuid,
  p_payload jsonb,
  p_scheduled_at timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_inserted integer;
  v_message_id bigint;
  v_existing_status text;
  v_existing_message_id bigint;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
BEGIN
  INSERT INTO public.after_analysis_jobs
    (job_id, project_id, owner_id, payload, status, scheduled_at)
  VALUES
    (p_job_id, p_project_id, p_owner_id, v_payload, 'queued', coalesce(p_scheduled_at, now()))
  ON CONFLICT (job_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted = 0 THEN
    SELECT status, queue_message_id
      INTO v_existing_status, v_existing_message_id
    FROM public.after_analysis_jobs
    WHERE job_id = p_job_id
    FOR UPDATE;

    IF v_existing_status IS DISTINCT FROM 'queued' THEN
      RETURN pg_catalog.jsonb_build_object('queued', false, 'duplicate', true);
    END IF;

    IF v_existing_message_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM pgmq.q_after_analysis WHERE msg_id = v_existing_message_id
    ) THEN
      RETURN pg_catalog.jsonb_build_object('queued', false, 'duplicate', true);
    END IF;

    UPDATE public.after_analysis_jobs
    SET payload = v_payload,
        queue_message_id = NULL,
        scheduled_at = coalesce(p_scheduled_at, now()),
        lease_expires_at = NULL,
        last_error = NULL,
        updated_at = now()
    WHERE job_id = p_job_id;
  END IF;

  SELECT sent.message_id INTO v_message_id
  FROM pgmq.send(
    'after_analysis',
    v_payload || pg_catalog.jsonb_build_object(
      'jobId', p_job_id,
      'projectId', p_project_id,
      'ownerId', p_owner_id
    ),
    GREATEST(0, ceil(extract(epoch FROM (coalesce(p_scheduled_at, now()) - now())))::integer)
  ) AS sent(message_id);

  UPDATE public.after_analysis_jobs
  SET queue_message_id = v_message_id,
      status = 'queued',
      scheduled_at = coalesce(p_scheduled_at, now()),
      updated_at = now()
  WHERE job_id = p_job_id;

  RETURN pg_catalog.jsonb_build_object('queued', true, 'jobId', p_job_id, 'messageId', v_message_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.after_dequeue_analysis(p_visibility_timeout integer DEFAULT 180)
RETURNS TABLE(
  msg_id bigint,
  read_ct integer,
  enqueued_at timestamptz,
  vt timestamptz,
  message jsonb
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT m.msg_id, m.read_ct, m.enqueued_at, m.vt, m.message
  FROM pgmq.read('after_analysis', greatest(30, least(p_visibility_timeout, 900)), 1) AS m;
$function$;

CREATE OR REPLACE FUNCTION public.after_archive_analysis(
  p_message_id bigint,
  p_job_id text,
  p_status text DEFAULT 'completed',
  p_error text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_archived boolean;
BEGIN
  SELECT pgmq.archive('after_analysis', p_message_id) INTO v_archived;
  UPDATE public.after_analysis_jobs
  SET status = CASE WHEN p_status = 'failed' THEN 'failed' ELSE 'completed' END,
      last_error = p_error,
      lease_expires_at = NULL,
      heartbeat_at = now(),
      updated_at = now()
  WHERE job_id = p_job_id;
  RETURN coalesce(v_archived, false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.after_reschedule_analysis(
  p_message_id bigint,
  p_job_id text,
  p_delay_seconds integer DEFAULT 30,
  p_error text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_result record;
BEGIN
  SELECT * INTO v_result
  FROM pgmq.set_vt('after_analysis', p_message_id, greatest(15, least(p_delay_seconds, 900)));
  UPDATE public.after_analysis_jobs
  SET status = 'queued',
      scheduled_at = now() + pg_catalog.make_interval(secs => greatest(15, least(p_delay_seconds, 900))),
      last_error = p_error,
      lease_expires_at = NULL,
      heartbeat_at = now(),
      updated_at = now()
  WHERE job_id = p_job_id;
  RETURN v_result.msg_id IS NOT NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.after_extend_analysis_message(p_message_id bigint, p_seconds integer DEFAULT 180)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_result record;
BEGIN
  SELECT * INTO v_result
  FROM pgmq.set_vt('after_analysis', p_message_id, greatest(60, least(p_seconds, 900)));
  RETURN v_result.msg_id IS NOT NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.after_claim_project_lease(
  p_project_id text,
  p_owner_id uuid,
  p_worker_id text,
  p_lease_seconds integer DEFAULT 180
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_rows integer;
BEGIN
  INSERT INTO public.after_analysis_project_leases
    (project_id, owner_id, worker_id, lease_expires_at, heartbeat_at)
  VALUES
    (p_project_id, p_owner_id, p_worker_id,
     now() + pg_catalog.make_interval(secs => greatest(60, least(p_lease_seconds, 900))), now())
  ON CONFLICT (project_id) DO UPDATE SET
    owner_id = EXCLUDED.owner_id,
    worker_id = EXCLUDED.worker_id,
    lease_expires_at = EXCLUDED.lease_expires_at,
    heartbeat_at = now()
  WHERE public.after_analysis_project_leases.lease_expires_at <= now()
     OR public.after_analysis_project_leases.worker_id = p_worker_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.after_renew_project_lease(
  p_project_id text,
  p_worker_id text,
  p_lease_seconds integer DEFAULT 180
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_rows integer;
BEGIN
  UPDATE public.after_analysis_project_leases
  SET lease_expires_at = now() + pg_catalog.make_interval(secs => greatest(60, least(p_lease_seconds, 900))),
      heartbeat_at = now()
  WHERE project_id = p_project_id AND worker_id = p_worker_id;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.after_release_project_lease(p_project_id text, p_worker_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  DELETE FROM public.after_analysis_project_leases
  WHERE project_id = p_project_id AND worker_id = p_worker_id;
  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.after_purge_owner_queue(p_owner_id uuid)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_count bigint := 0;
  v_message record;
BEGIN
  FOR v_message IN
    SELECT q.msg_id
    FROM pgmq.q_after_analysis AS q
    WHERE q.message ->> 'ownerId' = p_owner_id::text
  LOOP
    IF pgmq.archive('after_analysis', v_message.msg_id) THEN
      v_count := v_count + 1;
    END IF;
  END LOOP;
  DELETE FROM public.after_analysis_jobs WHERE owner_id = p_owner_id;
  RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.after_mark_account_deleted(p_owner_id uuid)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_archived bigint;
BEGIN
  INSERT INTO public.after_deleted_accounts(owner_id, deleted_at)
  VALUES (p_owner_id, now())
  ON CONFLICT (owner_id) DO NOTHING;
  v_archived := public.after_purge_owner_queue(p_owner_id);
  RETURN v_archived;
END;
$function$;

REVOKE ALL ON FUNCTION public.after_save_project(text,text,jsonb,boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_replace_project_version(text,bigint,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_import_legacy_project(text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_take_oauth_state(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_enqueue_analysis(text,text,uuid,jsonb,timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_dequeue_analysis(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_archive_analysis(bigint,text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_reschedule_analysis(bigint,text,integer,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_extend_analysis_message(bigint,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_claim_project_lease(text,uuid,text,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_renew_project_lease(text,text,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_release_project_lease(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_purge_owner_queue(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.after_mark_account_deleted(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.after_save_project(text,text,jsonb,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.after_replace_project_version(text,bigint,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.after_import_legacy_project(text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.after_take_oauth_state(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.after_enqueue_analysis(text,text,uuid,jsonb,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.after_dequeue_analysis(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.after_archive_analysis(bigint,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.after_reschedule_analysis(bigint,text,integer,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.after_extend_analysis_message(bigint,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.after_claim_project_lease(text,uuid,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.after_renew_project_lease(text,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.after_release_project_lease(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.after_purge_owner_queue(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.after_mark_account_deleted(uuid) TO service_role;
