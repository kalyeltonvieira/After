import { getSupabaseAccessToken } from "./supabase";

export async function authenticatedHeaders(
  extra: Record<string, string> = {},
  _includeGitHubToken = false
) {
  const token = await getSupabaseAccessToken();
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const auth = await authenticatedHeaders({}, true);
  const headers = new Headers(auth);
  if (init.headers) {
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  }
  return fetch(input, { ...init, credentials: "include", headers });
}
