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

    -- Message IDs can collide after restoring PGMQ into a fresh database.
    -- Match both the ID and the payload job ID before treating it as present.
    IF v_existing_message_id IS NOT NULL AND EXISTS (
      SELECT 1
      FROM pgmq.q_after_analysis
      WHERE msg_id = v_existing_message_id
        AND message ->> 'jobId' = p_job_id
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

REVOKE ALL ON FUNCTION public.after_enqueue_analysis(text,text,uuid,jsonb,timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.after_enqueue_analysis(text,text,uuid,jsonb,timestamptz)
  TO service_role;
