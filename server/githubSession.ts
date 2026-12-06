import crypto from "node:crypto";
import {
  deleteTokenVaultEntry,
  getTokenVaultEntry,
  saveOAuthState,
  saveTokenVaultEntry,
  takeOAuthState,
} from "./localStore.js";

interface GitHubSession {
  uid: string;
  token: string;
  expiresAt: number;
}

const sessions = new Map<string, GitHubSession>();
const userSessions = new Map<string, { token: string; expiresAt: number }>();
const states = new Map<string, { uid: string; expiresAt: number }>();
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
const STATE_TTL = 10 * 60 * 1000;

export async function createOAuthState(uid: string): Promise<string> {
  const state = crypto.randomBytes(32).toString("hex");
  const expiresAt = Date.now() + STATE_TTL;
  states.set(state, { uid, expiresAt });
  try {
    await saveOAuthState(state, {
      uid,
      expiresAt,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // In-memory state remains active as fallback
  }
  return state;
}

export async function consumeOAuthState(state: string): Promise<{ uid: string; expiresAt: number } | null> {
  const record = states.get(state);
  states.delete(state);
  if (record && record.expiresAt >= Date.now()) {
    try {
      await takeOAuthState(state);
    } catch {}
    return record;
  }

  try {
    return await takeOAuthState(state);
  } catch {}

  return null;
}

export function createGitHubSession(uid: string, token: string) {
  const sessionId = crypto.randomBytes(32).toString("hex");
  const expiresAt = Date.now() + SESSION_TTL;
  sessions.set(sessionId, { uid, token, expiresAt });
  userSessions.set(uid, { token, expiresAt });
  return sessionId;
}

export function getSession(sessionId: string | undefined) {
  if (!sessionId) return null;
  const session = sessions.get(sessionId);
  if (session && session.expiresAt > Date.now()) {
    return session;
  }
  return null;
}

export function getGitHubToken(sessionId: string | undefined, uid?: string) {
  // 1. Try session ID cookie
  if (sessionId) {
    const session = sessions.get(sessionId);
    if (session && (!uid || session.uid === uid) && session.expiresAt > Date.now()) {
      return session.token;
    }
    if (session?.expiresAt && session.expiresAt <= Date.now()) {
      sessions.delete(sessionId);
    }
  }

  // 2. Fallback to memory map for iframe environments where third-party cookies are partitioned
  if (uid) {
    const userSession = userSessions.get(uid);
    if (userSession && userSession.expiresAt > Date.now()) {
      return userSession.token;
    }
    if (userSession?.expiresAt && userSession.expiresAt <= Date.now()) {
      userSessions.delete(uid);
    }
  }

  return null;
}

export async function revokeGitHubSession(sessionId: string | undefined, uid?: string): Promise<boolean> {
  if (sessionId) sessions.delete(sessionId);
  if (uid) {
    for (const [id, session] of sessions) {
      if (session.uid === uid) sessions.delete(id);
    }
    userSessions.delete(uid);
  }
  if (uid) {
    try {
      await deleteTokenVaultEntry(uid);
    } catch (error: any) {
      console.warn("Could not remove persisted GitHub token:", error?.message || error);
      return false;
    }
  }
  return true;
}

function encryptionKey(): Buffer {
  const raw = process.env.GITHUB_TOKEN_ENCRYPTION_KEY?.trim();
  if (!raw || !/^[0-9a-fA-F]{64}$/.test(raw)) {
    throw new Error("GITHUB_TOKEN_ENCRYPTION_KEY must be configured as exactly 64 hexadecimal characters (32 bytes).");
  }
  return Buffer.from(raw, "hex");
}

function encryptToken(token: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}

function decryptToken(data: any): string | null {
  try {
    if (!data?.ciphertext || !data?.iv || !data?.tag) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(data.iv, "base64"));
    decipher.setAuthTag(Buffer.from(data.tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(data.ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

export function createEncryptedGitHubTokenCookie(token: string): string {
  return Buffer.from(JSON.stringify(encryptToken(token.trim())), "utf8").toString("base64url");
}

export function readEncryptedGitHubTokenCookie(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const decoded = Buffer.from(value, "base64url").toString("utf8");
    return decryptToken(JSON.parse(decoded));
  } catch {
    return null;
  }
}

export async function persistGitHubToken(uid: string, token: string) {
  if (!uid || !token.trim()) return false;

  try {
    const encrypted = encryptToken(token.trim());
    await saveTokenVaultEntry(uid, encrypted);
    return true;
  } catch (error: any) {
    console.warn("Could not persist GitHub token:", error?.message || error);
    return false;
  }
}

export async function getPersistentGitHubToken(uid: string) {
  if (!uid) return null;

  try {
    const accessToken = await getTokenVaultEntry(uid);
    return decryptToken(accessToken);
  } catch (error: any) {
    console.warn("Could not restore GitHub token:", error?.message || error);
    return null;
  }
}
