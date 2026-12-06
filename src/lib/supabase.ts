import { createClient } from "@supabase/supabase-js";

// This project-scoped URL and publishable key are safe for browser use.
// Environment variables may override them for staging or another deployment.
const DEFAULT_SUPABASE_URL = "https://gwdglanswgrcivskjfza.supabase.co";
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_m_Qnph80z_bDsTMYzW6a3Q_XaicxbSb";

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL).trim().replace(/\\/+$/, "");
const publishableKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && publishableKey);

export const supabase = createClient(
  supabaseUrl || "https://supabase-not-configured.invalid",
  publishableKey || "supabase-not-configured",
  { auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true, flowType: "pkce" } }
);

export async function getSupabaseAccessToken(): Promise<string | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.access_token ?? null;
}
