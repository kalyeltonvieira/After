ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_username_format_check
  CHECK (
    username IS NULL OR (
      username = lower(btrim(username))
      AND char_length(username) BETWEEN 3 AND 30
      AND username ~ '^[a-z0-9_]+$'
      AND username NOT IN (
        'admin', 'root', 'after', 'support', 'system',
        'api', 'auth', 'settings', 'null', 'undefined'
      )
    )
  );

REVOKE ALL ON FUNCTION public.sync_auth_user_profile() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.sync_auth_user_profile() FROM anon, authenticated;
