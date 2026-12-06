import type { NextFunction, Request, Response } from "express";
import { createGitHubSession, getGitHubToken, getPersistentGitHubToken } from "./githubSession.js";

export interface AuthenticatedRequest extends Request {
  user?: { uid: string; login?: string; email?: string; [key: string]: unknown };
  githubToken?: string;
}

interface SupabaseAuthUser {
  id?: unknown;
  email?: unknown;
  user_metadata?: Record<string, unknown>;
}

const DEFAULT_SUPABASE_URL = "https://gwdglanswgrcivskjfza.supabase.co";
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_m_Qnph80z_bDsTMYzW6a3Q_XaicxbSb";

function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL).trim().replace(/\\/+$/, "");
  const key = (
    process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_PUBLISHABLE_KEY
  ).trim();
  return url && key ? { url, key } : null;
}

async function verifySupabaseToken(token: string): Promise<SupabaseAuthUser | null> {
  const config = getSupabaseConfig();
  if (!config) return null;

  try {
    const response = await fetch(`${config.url}/auth/v1/user`, {
      headers: {
        apikey: config.key,
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const user = await response.json() as SupabaseAuthUser;
    return typeof user.id === "string" && user.id ? user : null;
  } catch {
    return null;
  }
}

function setSupabaseIdentity(req: AuthenticatedRequest, user: SupabaseAuthUser) {
  const uid = String(user.id);
  const metadata = user.user_metadata || {};
  const login = typeof metadata.username === "string"
    ? metadata.username
    : typeof user.email === "string" ? user.email : uid;
  req.user = { uid, login, ...(typeof user.email === "string" ? { email: user.email } : {}) };
}

/** Validates private AFTER API calls against Supabase Auth on the server. */
async function authenticateRequest(req: AuthenticatedRequest, res: Response): Promise<boolean> {
  const match = (req.headers.authorization || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return false;

  const token = match[1].trim().replace(/^["\']|["\']$/g, "");
  const verifiedUser = await verifySupabaseToken(token);
  if (!verifiedUser) return false;

  setSupabaseIdentity(req, verifiedUser);
  const uid = req.user!.uid;

  // GitHub stays an optional integration. Its token is restored only from
  // the encrypted server-side vault attached to this Supabase user ID.
  let githubToken = getGitHubToken(req.cookies?.after_github_session, uid);
  if (!githubToken) {
    githubToken = await getPersistentGitHubToken(uid) || undefined;
    if (githubToken) {
      const sessionId = createGitHubSession(uid, githubToken);
      res.cookie("after_github_session", sessionId, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: 7 * 24 * 60 * 60 * 1000,
        path: "/",
      });
    }
  }
  req.githubToken = githubToken || undefined;
  return true;
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const hasBearerToken = /^Bearer\s+\S+$/i.test(req.headers.authorization || "");
  if (!hasBearerToken) {
    return res.status(401).json({ error: "A valid Supabase Auth session is required." });
  }
  if (!getSupabaseConfig()) {
    return res.status(503).json({ error: "Supabase Auth is not configured on the server." });
  }
  if (await authenticateRequest(req, res)) return next();
  return res.status(401).json({ error: "A valid Supabase Auth session is required." });
}

// Keep the old import name for existing route files while changing its trust boundary.
export const requireGitHubUser = requireAuth;

export function optionalGitHubUser(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  void authenticateRequest(req, res).finally(() => next());
}
