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

    // Revoke refresh tokens across devices before removing the Auth identity.
    const signOutResponse = await fetch(`${supabaseUrl}/auth/v1/logout?scope=global`, {
      method: "POST",
      headers: { apikey: apiKey, Authorization: authorization },
      signal: AbortSignal.timeout(10_000),
    });
    if (!signOutResponse.ok) {
      console.error("Could not revoke all user sessions before account deletion:", signOutResponse.status);
      return json(502, { error: "Could not revoke active sessions. The account was not deleted." });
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

    // public.profiles cascades through its FK to auth.users.
    return json(200, { ok: true, deleted: true });
  } catch (error) {
    console.error("Account deletion request failed:", error);
    return json(502, { error: "Account deletion could not be completed." });
  }
});
