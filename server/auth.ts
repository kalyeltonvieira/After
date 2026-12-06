import type { NextFunction, Request, Response } from "express";
import { getSession, readEncryptedGitHubTokenCookie } from "./githubSession.js";

export interface AuthenticatedRequest extends Request {
  user?: { uid: string; login?: string; email?: string; [key: string]: unknown };
  githubToken?: string;
}

function setGitHubIdentity(req: AuthenticatedRequest, uid: string, token: string) {
  req.user = { uid, login: uid };
  req.githubToken = token;
}

const verifiedTokenCache = new Map<string, { login: string; expiresAt: number }>();
const VERIFIED_TOKEN_CACHE_TTL_MS = 60_000;

async function verifyGitHubToken(token: string): Promise<{ login: string } | null> {
  const cached = verifiedTokenCache.get(token);
  if (cached && cached.expiresAt > Date.now()) {
    return { login: cached.login };
  }
  verifiedTokenCache.delete(token);

  try {
    const response = await fetch("https://api.github.com/user", {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "AFTER-Software-Evolution-Platform",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    const user = await response.json() as { login?: unknown };
    if (typeof user.login === "string" && user.login) {
      verifiedTokenCache.set(token, {
        login: user.login,
        expiresAt: Date.now() + VERIFIED_TOKEN_CACHE_TTL_MS,
      });
      return { login: user.login };
    }
    return null;
  } catch {
    return null;
  }
}

async function authenticateRequest(req: AuthenticatedRequest): Promise<boolean> {
  const sessionId = req.cookies?.after_github_session;
  if (sessionId) {
    const session = getSession(sessionId);
    if (session) {
      setGitHubIdentity(req, session.uid, session.token);
      return true;
    }
  }

  // Encrypted token cookies are not identities. Resolve the real GitHub user
  // before granting access, rather than mapping every cookie to "github-user".
  const cookieToken = readEncryptedGitHubTokenCookie(req.cookies?.after_github_token);
  if (cookieToken) {
    const githubUser = await verifyGitHubToken(cookieToken);
    if (githubUser) {
      setGitHubIdentity(req, githubUser.login, cookieToken);
      return true;
    }
  }

  const header = req.headers.authorization || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const token = match[1].trim().replace(/^['"]|['"]$/g, "");

  // GitHub tokens are accepted only after GitHub confirms the identity.
  if (token.startsWith("gho_") || token.startsWith("ghp_") || (token.length >= 30 && !token.includes("."))) {
    const githubUser = await verifyGitHubToken(token);
    if (!githubUser) return false;
    setGitHubIdentity(req, githubUser.login, token);
    return true;
  }

  return false;
}

export async function requireGitHubUser(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (await authenticateRequest(req)) return next();
  return res.status(401).json({ error: "A valid authenticated session is required." });
}

export const requireAuth = requireGitHubUser;

export function optionalGitHubUser(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
  void authenticateRequest(req).finally(() => next());
}
