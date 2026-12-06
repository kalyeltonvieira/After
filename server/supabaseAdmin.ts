import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const DEFAULT_SUPABASE_URL = "https://gwdglanswgrcivskjfza.supabase.co";
let cachedClient: SupabaseClient | null = null;
let cachedUrl = "";

export function isSupabaseAdminConfigured(): boolean {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL).trim();
  return Boolean(url && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

/**
 * Server-only Supabase client. The service-role credential must never be
 * imported by browser bundles or exposed in VITE_* environment variables.
 */
export function getSupabaseAdminClient(): SupabaseClient {
  let url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL).trim();
  while (url.endsWith("/")) url = url.slice(0, -1);
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !serviceRoleKey) {
    throw new Error(
      "Supabase production storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the server.",
    );
  }

  if (!cachedClient || cachedUrl !== url) {
    cachedClient = createClient(url, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
      global: {
        headers: { "X-Client-Info": "after-server-storage/1.0" },
      },
    });
    cachedUrl = url;
  }

  return cachedClient;
}
