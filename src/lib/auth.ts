import { useState, useEffect, useCallback } from "react";
import { getInitialsAvatar } from "./avatar";

export interface UserPreferences {
  theme?: string;
  notifications?: boolean;
  autoAnalysis?: boolean;
  weeklySummary?: boolean;
  experimentalFeatures?: boolean;
}

export interface GitHubAuthUser {
  id: number;
  login: string;
  username?: string;
  name: string | null;
  email: string | null;
  avatar_url: string;
  html_url: string;
  public_repos: number;
  bio?: string | null;
  preferences?: UserPreferences;
  // Compatibility fields
  uid: string;
  displayName: string | null;
  photoURL: string;
}

const USER_STORAGE_KEY = "after_github_user";
const TOKEN_STORAGE_KEY = "after_github_token";
const AUTH_UPDATED_EVENT = "after-auth-updated";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string) {
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function getStoredUser(): GitHubAuthUser | null {
  try {
    const data = localStorage.getItem(USER_STORAGE_KEY);
    return data ? enrichGitHubUser(JSON.parse(data)) : null;
  } catch {
    return null;
  }
}

export function setStoredUser(user: GitHubAuthUser | null) {
  if (user) {
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(enrichGitHubUser(user)));
  } else {
    localStorage.removeItem(USER_STORAGE_KEY);
  }
  window.dispatchEvent(new Event(AUTH_UPDATED_EVENT));
}

/**
 * Simple hook for GitHub authentication state using localStorage.
 * No Providers required. Reactivity handled by custom events and storage listeners.
 */
export function useAuth() {
  const [user, setUserState] = useState<GitHubAuthUser | null>(getStoredUser);
  const [loading] = useState(false);

  // Sync state if localStorage changes in this window or other tabs
  useEffect(() => {
    const syncUser = () => {
      setUserState(getStoredUser());
    };
    window.addEventListener("storage", syncUser);
    window.addEventListener(AUTH_UPDATED_EVENT, syncUser);
    return () => {
      window.removeEventListener("storage", syncUser);
      window.removeEventListener(AUTH_UPDATED_EVENT, syncUser);
    };
  }, []);

  const loginWithGitHub = useCallback(async () => {
    try {
      const response = await fetch("/api/projects/github-auth-url", {
        credentials: "include",
      });
      const data = await response.json();
      if (response.ok && data.url) {
        window.location.href = data.url;
      } else {
        throw new Error(data.error || "Failed to get auth URL");
      }
    } catch (err) {
      console.error("Login error:", err);
      throw err;
    }
  }, []);

  const signOut = useCallback(async () => {
    localStorage.removeItem(USER_STORAGE_KEY);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setUserState(null);
    window.dispatchEvent(new Event(AUTH_UPDATED_EVENT));

    try {
      await fetch("/api/projects/github-session/revoke", { method: "POST", credentials: "include" });
    } catch {}

    window.location.href = "/";
  }, []);

  const connectGitHub = loginWithGitHub;

  const updateUserProfile = useCallback(async (data: Record<string, any>) => {
    const current = getStoredUser();
    if (!current) return;

    const merged = enrichGitHubUser({
      ...current,
      ...data,
      ...(data.photoURL ? { avatar_url: data.photoURL, photoURL: data.photoURL } : {}),
      ...(data.displayName ? { name: data.displayName, displayName: data.displayName } : {}),
      ...(data.preferences ? { preferences: { ...current.preferences, ...data.preferences } } : {}),
      uid: current.uid,
      login: current.login,
    });

    setStoredUser(merged);
    setUserState(merged);
  }, []);

  const deleteUserAccount = signOut;

  return {
    user,
    loading,
    loginWithGitHub,
    connectGitHub,
    signOut,
    updateUserProfile,
    deleteUserAccount,
    isGitHubConnected: Boolean(user),
    profile: user ? {
      id: user.uid,
      email: user.email || "",
      displayName: user.displayName || user.name || user.login,
      username: user.username || user.login,
      photoURL: user.photoURL || user.avatar_url,
      bio: user.bio || "",
      createdAt: new Date().toISOString(),
      preferences: {
        theme: user.preferences?.theme || "system",
        notifications: user.preferences?.notifications ?? true,
        autoAnalysis: user.preferences?.autoAnalysis ?? true,
        weeklySummary: user.preferences?.weeklySummary ?? true,
        experimentalFeatures: user.preferences?.experimentalFeatures ?? false,
      },
    } : null,
  };
}

export function enrichGitHubUser(raw: any): GitHubAuthUser {
  const login = raw?.login || "github-user";
  const uid = raw?.uid || login;
  const name = raw?.displayName || raw?.name || login;
  const avatar = raw?.photoURL || raw?.avatar_url || getInitialsAvatar(login);

  return {
    id: Number(raw?.id) || 1,
    login,
    username: raw?.username || login,
    name,
    email: raw?.email || null,
    avatar_url: avatar,
    html_url: raw?.html_url || `https://github.com/${login}`,
    public_repos: Number(raw?.public_repos) || 0,
    bio: raw?.bio || null,
    preferences: raw?.preferences || undefined,
    // Compatibility fields
    uid,
    displayName: name,
    photoURL: avatar,
  };
}
