import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { getInitialsAvatar } from "./avatar";
import { getSupabaseAccessToken, isSupabaseConfigured, supabase } from "./supabase";
import { validateUsername } from "./profileRules";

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

type SupabaseProfile = {
  id?: string;
  display_name?: string | null;
  username?: string | null;
  avatar_url?: string | null;
  bio?: string | null;
  created_at?: string;
};

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** Maps Supabase Auth plus the RLS-protected profile row to AFTER's UI shape. */
export function mapSupabaseUser(user: User, profile?: SupabaseProfile | null): GitHubAuthUser {
  const metadata = user.user_metadata || {};
  const appMetadata = user.app_metadata || {};
  const emailName = user.email?.split("@")[0];
  const profileUsername = asString(profile?.username);
  const metadataUsername = asString(metadata.username) || asString(metadata.user_name);
  const login = profileUsername || metadataUsername || user.id.slice(0, 8);
  const name = asString(profile?.display_name) ||
    asString(metadata.display_name) ||
    asString(metadata.full_name) ||
    asString(metadata.name) ||
    emailName ||
    login;
  const avatar = asString(profile?.avatar_url) ||
    asString(metadata.avatar_url) ||
    asString(metadata.picture) ||
    getInitialsAvatar(login);

  return {
    id: user.id,
    login,
    username: profileUsername || metadataUsername || undefined,
    name,
    email: user.email || null,
    avatar_url: avatar,
    html_url: asString(metadata.html_url) || "#",
    public_repos: 0,
    bio: typeof profile?.bio === "string" ? profile.bio : asString(metadata.bio) || null,
    preferences: metadata.preferences && typeof metadata.preferences === "object"
      ? metadata.preferences as UserPreferences
      : undefined,
    uid: user.id,
    displayName: name,
    photoURL: avatar,
    createdAt: profile?.created_at || user.created_at,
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

  const hydrationRevision = useRef(0);

  useEffect(() => {
    let active = true;

    try {
      localStorage.removeItem("after_github_user");
      localStorage.removeItem("after_github_token");
    } catch {}

    const applySession = async (session: import("@supabase/supabase-js").Session | null) => {
      const revision = ++hydrationRevision.current;
      if (!session) {
        if (active && revision === hydrationRevision.current) {
          setUserState(null);
          setLoading(false);
        }
        return;
      }

      try {
        const { data, error } = await supabase.auth.getUser(session.access_token);
        if (!active || revision !== hydrationRevision.current) return;
        if (error || !data.user) {
          setUserState(null);
          setLoading(false);
          const status = Number((error as { status?: number } | null)?.status || 0);
          if (status === 401 || status === 403) {
            await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
          }
          return;
        }

        // Profile reads are protected by RLS. A temporary profile read failure
        // must not invalidate an otherwise valid Auth session.
        const { data: profileRow, error: profileError } = await supabase
          .from("profiles")
          .select("id,display_name,username,avatar_url,bio,created_at")
          .eq("id", data.user.id)
          .maybeSingle();

        if (!active || revision !== hydrationRevision.current) return;
        if (profileError) {
          console.warn("Could not load AFTER user profile:", profileError.message);
        }
        setUserState(mapSupabaseUser(data.user, profileRow || null));
        setLoading(false);
      } catch {
        if (active && revision === hydrationRevision.current) {
          setUserState(null);
          setLoading(false);
        }
      }
    };

    const handlePasswordRecoveryComplete = () => setIsPasswordRecovery(false);
    window.addEventListener(PASSWORD_RECOVERY_COMPLETED_EVENT, handlePasswordRecoveryComplete);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") setIsPasswordRecovery(true);

      if (!session || event === "SIGNED_OUT") {
        hydrationRevision.current += 1;
        setIsPasswordRecovery(false);
        setUserState(null);
        setLoading(false);
        return;
      }

      // Never call Supabase APIs from inside onAuthStateChange. Deferring the
      // profile hydration avoids holding the client's auth lock.
      const scheduledRevision = ++hydrationRevision.current;
      queueMicrotask(() => {
        if (active && scheduledRevision === hydrationRevision.current) {
          void applySession(session);
        }
      });
    });

    return () => {
      active = false;
      hydrationRevision.current += 1;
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
    if (!user?.uid) throw new Error("You must be signed in to update your profile.");

    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user || authData.user.id !== user.uid) {
      throw new Error("Your session could not be verified. Sign in again and retry.");
    }

    const profileChanges: Record<string, string> = {};
    if (Object.prototype.hasOwnProperty.call(data, "displayName")) {
      const displayName = String(data.displayName ?? "").trim();
      if (!displayName || displayName.length > 80) {
        throw Object.assign(new Error("Display name must contain between 1 and 80 characters."), { code: "PROFILE_INVALID" });
      }
      profileChanges.display_name = displayName;
    }

    if (Object.prototype.hasOwnProperty.call(data, "username")) {
      const validation = validateUsername(data.username);
      if (!validation.valid) {
        throw Object.assign(new Error(validation.reason || "Invalid username."), { code: "USERNAME_INVALID" });
      }
      profileChanges.username = validation.username;
    }

    if (Object.prototype.hasOwnProperty.call(data, "bio")) {
      const bio = String(data.bio ?? "").trim();
      if (bio.length > 500) {
        throw Object.assign(new Error("Bio must be 500 characters or fewer."), { code: "PROFILE_INVALID" });
      }
      profileChanges.bio = bio;
    }

    if (Object.prototype.hasOwnProperty.call(data, "photoURL")) {
      const photoURL = String(data.photoURL ?? "").trim();
      if (photoURL.length > 500_000) {
        throw Object.assign(new Error("Profile image is too large."), { code: "PROFILE_INVALID" });
      }
      profileChanges.avatar_url = photoURL;
    }

    let latestProfile: SupabaseProfile = {
      id: user.uid,
      display_name: user.displayName,
      username: user.username || null,
      avatar_url: user.photoURL,
      bio: user.bio || null,
      created_at: user.createdAt,
    };

    if (Object.keys(profileChanges).length > 0) {
      const { data: savedProfile, error } = await supabase
        .from("profiles")
        .upsert({
          id: user.uid,
          ...profileChanges,
          updated_at: new Date().toISOString(),
        }, { onConflict: "id" })
        .select("id,display_name,username,avatar_url,bio,created_at")
        .single();

      if (error) {
        if (error.code === "23505" && Object.prototype.hasOwnProperty.call(profileChanges, "username")) {
          throw Object.assign(new Error("This username is already in use."), { code: "USERNAME_TAKEN" });
        }
        throw new Error(error.message || "Could not save the profile.");
      }
      latestProfile = savedProfile;
    }

    let authUser: User = authData.user;
    if (data.preferences && typeof data.preferences === "object") {
      const { data: updated, error } = await supabase.auth.updateUser({
        data: { preferences: data.preferences },
      });
      if (error) throw error;
      if (updated.user) authUser = updated.user;
    }

    setUserState(mapSupabaseUser(authUser, latestProfile));
  }, [user]);

  const deleteUserAccount = useCallback(async () => {
    const accessToken = await getSupabaseAccessToken();
    if (!accessToken) throw new Error("Your session has expired. Sign in again before deleting your account.");

    const response = await fetch("/api/projects/account", {
      method: "DELETE",
      credentials: "include",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.deleted !== true) {
      throw new Error(result.error || "Could not delete your account.");
    }

    if (result.localCleanupComplete === false) {
      console.warn("AFTER account deleted, but some local project data could not be removed.");
    }

    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) throw new Error("Your account was deleted, but this browser could not clear its local session.");
    try {
      if (user?.uid) localStorage.removeItem(`after.cached_projects.${user.uid}`);
      localStorage.removeItem("after_github_user");
      localStorage.removeItem("after_github_token");
    } catch {}
    return result;
  }, [user?.uid]);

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
