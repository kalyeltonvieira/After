import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const jsonHeaders = { "content-type": "application/json; charset=utf-8" };

function json(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), { status, headers: jsonHeaders });
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") {
    return json(405, { error: "Method not allowed." });
  }

  const authorization = request.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+$/i.test(authorization)) {
    return json(401, { error: "A valid user session is required." });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.replace(/\/+$/, "");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const apiKey = Deno.env.get("SUPABASE_ANON_KEY") || serviceRoleKey;
  if (!supabaseUrl || !serviceRoleKey || !apiKey) {
    console.error("Account deletion function is missing required Supabase environment.");
    return json(503, { error: "Account deletion is not configured." });
  }

  try {
    const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: apiKey, Authorization: authorization },
      signal: AbortSignal.timeout(10_000),
    });
    if (!userResponse.ok) {
      return json(401, { error: "The current user session is invalid or expired." });
    }

    const user = await userResponse.json();
    if (typeof user?.id !== "string" || !user.id) {
      return json(401, { error: "The current user session is invalid." });
    }

    // Revoke refresh tokens across devices before deleting the Auth identity.
    const signOutResponse = await fetch(`${supabaseUrl}/auth/v1/logout?scope=global`, {
      method: "POST",
      headers: { apikey: apiKey, Authorization: authorization },
      signal: AbortSignal.timeout(10_000),
    });
    if (!signOutResponse.ok) {
      console.error("Could not revoke all user sessions before account deletion:", signOutResponse.status);
      return json(502, { error: "Could not revoke active sessions. The account was not deleted." });
    }

    // Mark the owner as permanently deleted and archive their pending PGMQ
    // messages before removing Auth. A stale local disk snapshot can therefore
    // never re-import this user's records after a restart.
    const tombstoneResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/after_mark_account_deleted`, {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_owner_id: user.id }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!tombstoneResponse.ok) {
      console.error("Could not tombstone user data and purge durable jobs:", tombstoneResponse.status);
      return json(502, { error: "Could not safely prepare account data for deletion. The account was not deleted." });
    }

    const deleteResponse = await fetch(
      `${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(user.id)}`,
      {
        method: "DELETE",
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!deleteResponse.ok) {
      console.error("Supabase Auth account deletion failed:", deleteResponse.status);
      return json(502, { error: "Supabase could not delete this account." });
    }

    // public.profiles is removed by its ON DELETE CASCADE foreign key.
    return json(200, { ok: true, deleted: true });
  } catch (error) {
    console.error("Account deletion request failed:", error);
    return json(502, { error: "Account deletion could not be completed." });
  }
});
