import { useCallback, useEffect, useMemo, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { getInitialsAvatar } from "./avatar";
import { getSupabaseAccessToken, isSupabaseConfigured, supabase } from "./supabase";

const PASSWORD_RECOVERY_COMPLETED_EVENT = "after-password-recovery-completed";

export interface UserPreferences {
  theme?: string;
  notifications?: boolean;
  autoAnalysis?: boolean;
  weeklySummary?: boolean;
  experimentalFeatures?: boolean;
}

export interface GitHubAuthUser {
  id: string | number;
  login: string;
  username?: string;
  name: string | null;
  email: string | null;
  avatar_url: string;
  html_url: string;
  public_repos: number;
  bio?: string | null;
  preferences?: UserPreferences;
  uid: string;
  displayName: string | null;
  photoURL: string;
  createdAt?: string;
  providers?: string[];
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** Maps a Supabase identity to the profile shape already consumed by AFTER. */
export function mapSupabaseUser(user: User): GitHubAuthUser {
  const metadata = user.user_metadata || {};
  const appMetadata = user.app_metadata || {};
  const emailName = user.email?.split("@")[0];
  const login = asString(metadata.username) || asString(metadata.user_name) || emailName || user.id.slice(0, 8);
  const name = asString(metadata.full_name) || asString(metadata.name) || asString(metadata.display_name) || emailName || login;
  const avatar = asString(metadata.avatar_url) || asString(metadata.picture) || getInitialsAvatar(login);
  return {
    id: user.id, login, username: login, name, email: user.email || null,
    avatar_url: avatar, html_url: asString(metadata.html_url) || "#", public_repos: 0,
    bio: asString(metadata.bio) || null,
    preferences: metadata.preferences && typeof metadata.preferences === "object" ? metadata.preferences as UserPreferences : undefined,
    uid: user.id, displayName: name, photoURL: avatar, createdAt: user.created_at,
    providers: Array.isArray(appMetadata.providers) ? appMetadata.providers : [],
  };
}

// Compatibility helpers. GitHub tokens are never read from browser storage.
export function getStoredToken(): string | null { return null; }
export function getStoredUser(): GitHubAuthUser | null { return null; }
export function setStoredUser(_user: GitHubAuthUser | null) {}

export function enrichGitHubUser(raw: any): GitHubAuthUser {
  const login = asString(raw?.login) || "user";
  const uid = asString(raw?.uid) || login;
  const name = asString(raw?.displayName) || asString(raw?.name) || login;
  const avatar = asString(raw?.photoURL) || asString(raw?.avatar_url) || getInitialsAvatar(login);
  return {
    id: typeof raw?.id === "string" ? raw.id : Number(raw?.id) || 1,
    login, username: asString(raw?.username) || login, name, email: asString(raw?.email) || null,
    avatar_url: avatar, html_url: asString(raw?.html_url) || "#", public_repos: Number(raw?.public_repos) || 0,
    bio: asString(raw?.bio) || null, preferences: raw?.preferences || undefined,
    uid, displayName: name, photoURL: avatar,
  };
}

export function useAuth() {
  const [user, setUserState] = useState<GitHubAuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  useEffect(() => {
    let active = true;
    try {
      localStorage.removeItem("after_github_user");
      localStorage.removeItem("after_github_token");
    } catch {}

    const applySession = async (session: Awaited<ReturnType<typeof supabase.auth.getSession>>["data"]["session"]) => {
      if (!session) {
        if (active) { setUserState(null); setLoading(false); }
        return;
      }
      try {
        const { data, error } = await supabase.auth.getUser(session.access_token);
        if (error || !data.user) {
          if (active) { setUserState(null); setLoading(false); }
          await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
          return;
        }
        if (active) { setUserState(mapSupabaseUser(data.user)); setLoading(false); }
      } catch {
        if (active) { setUserState(null); setLoading(false); }
      }
    };

    const handlePasswordRecoveryComplete = () => setIsPasswordRecovery(false);
    window.addEventListener(PASSWORD_RECOVERY_COMPLETED_EVENT, handlePasswordRecoveryComplete);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") { void applySession(session); return; }
      if (event === "PASSWORD_RECOVERY") {
        setIsPasswordRecovery(true);
        if (session) setUserState(mapSupabaseUser(session.user));
        setLoading(false);
        return;
      }
      if (!session || event === "SIGNED_OUT") {
        setIsPasswordRecovery(false);
        setUserState(null);
        setLoading(false);
        return;
      }
      setUserState(mapSupabaseUser(session.user));
      setLoading(false);
    });

    void supabase.auth.getSession()
      .then(({ data, error }) => { if (error) throw error; return applySession(data.session); })
      .catch(() => { if (active) { setUserState(null); setLoading(false); } });

    return () => {
      active = false;
      subscription.unsubscribe();
      window.removeEventListener(PASSWORD_RECOVERY_COMPLETED_EVENT, handlePasswordRecoveryComplete);
    };
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    if (!isSupabaseConfigured) throw new Error("Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.");
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
    return data;
  }, []);

  const signUpWithEmail = useCallback(async (email: string, password: string, displayName: string) => {
    if (!isSupabaseConfigured) throw new Error("Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.");
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(), password,
      options: {
        data: { display_name: displayName.trim(), full_name: displayName.trim() },
        emailRedirectTo: `${window.location.origin}/`,
      },
    });
    if (error) throw error;
    return { ...data, requiresEmailConfirmation: !data.session };
  }, []);

  const resendSignupConfirmation = useCallback(async (email: string) => {
    if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/` },
    });
    if (error) throw error;
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    if (!isSupabaseConfigured) throw new Error("Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.");
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/?auth=recovery`,
    });
    if (error) throw error;
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
    const { data, error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    return data;
  }, []);

  const completePasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
    window.dispatchEvent(new Event(PASSWORD_RECOVERY_COMPLETED_EVENT));
  }, []);

  // GitHub is a repository integration, not the AFTER account login.
  const loginWithGitHub = useCallback(async () => {
    const accessToken = await getSupabaseAccessToken();
    if (!accessToken) throw new Error("Sign in to AFTER before connecting GitHub.");
    const response = await fetch("/api/projects/github-auth-url", {
      credentials: "include", headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.url) throw new Error(data.error || "Failed to get the GitHub authorization URL.");
    window.location.assign(data.url);
  }, []);

  const signOut = useCallback(async () => {
    try {
      const accessToken = await getSupabaseAccessToken();
      if (accessToken) await fetch("/api/projects/github-session/revoke", {
        method: "POST", credentials: "include", headers: { Authorization: `Bearer ${accessToken}` },
      });
    } catch { /* Local sign-out must work if the optional GitHub integration is offline. */ }
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    try { localStorage.removeItem("after_github_user"); localStorage.removeItem("after_github_token"); } catch {}
  }, []);

  const updateUserProfile = useCallback(async (data: Record<string, any>) => {
    const metadata = {
      ...data,
      ...(data.displayName ? { display_name: data.displayName, full_name: data.displayName } : {}),
      ...(data.photoURL ? { avatar_url: data.photoURL } : {}),
    };
    const { data: updated, error } = await supabase.auth.updateUser({ data: metadata });
    if (error) throw error;
    if (updated.user) setUserState(mapSupabaseUser(updated.user));
  }, []);

  const deleteUserAccount = signOut;
  const connectGitHub = loginWithGitHub;
  const profile = useMemo(() => user ? {
    id: user.uid, email: user.email || "", displayName: user.displayName || user.name || user.login,
    username: user.username || user.login, photoURL: user.photoURL || user.avatar_url, bio: user.bio || "",
    createdAt: user.createdAt || new Date().toISOString(),
    preferences: {
      theme: user.preferences?.theme || "system", notifications: user.preferences?.notifications ?? true,
      autoAnalysis: user.preferences?.autoAnalysis ?? true, weeklySummary: user.preferences?.weeklySummary ?? true,
      experimentalFeatures: user.preferences?.experimentalFeatures ?? false,
    },
  } : null, [user]);

  return {
    user, loading, isPasswordRecovery, completePasswordRecovery,
    signInWithEmail, signUpWithEmail, resendSignupConfirmation, requestPasswordReset, updatePassword,
    loginWithGitHub, connectGitHub, signOut, updateUserProfile, deleteUserAccount,
    isGitHubConnected: Boolean(user?.providers?.includes("github")), profile,
  };
}
