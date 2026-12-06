import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Sparkles,
  Search,
  Bell,
  ChevronDown,
  Plus,
  LogOut,
  Settings as SettingsIcon,
  Sun,
  Moon,
  Laptop,
  Check,
  FolderGit2,
  Menu,
  Globe,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { useProject } from "../context/ProjectContext";
import { useTheme } from "../context/ThemeContext";
import { useLanguage } from "../context/LanguageContext";
import { getInitialsAvatar } from "../lib/avatar";
import { authenticatedHeaders } from "../lib/api";

interface NavbarProps {
  onOpenCommandPalette: () => void;
  onOpenCreateProject: () => void;
  onNavigate: (view: string) => void;
  onToggleMobileSidebar: () => void;
}

export function Navbar({
  onOpenCommandPalette,
  onOpenCreateProject,
  onNavigate,
  onToggleMobileSidebar,
}: NavbarProps) {
  const { user, profile, signOut } = useAuth();
  const { projects, currentProject, setCurrentProject, insights, setIsAskAfterOpen } = useProject();
  const { theme, setTheme } = useTheme();
  const { language, setLanguage, t } = useLanguage();

  const [isProjectDropdownOpen, setIsProjectDropdownOpen] = useState(false);
  const [isUserDropdownOpen, setIsUserDropdownOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);

  const unreadNotifications = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    let cancelled = false;
    if (!currentProject?.id || !user) {
      setNotifications([]);
      return () => { cancelled = true; };
    }

    const load = async () => {
      try {
        const res = await fetch(
          `/api/repository/notifications?projectId=${encodeURIComponent(currentProject.id)}`,
          { credentials: "include", headers: await authenticatedHeaders({}, true) }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
      } catch {
        if (!cancelled) setNotifications([]);
      }
    };

    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 10000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [currentProject?.id, user]);

  const markNotificationRead = async (id: string) => {
    if (!currentProject?.id) return;
    try {
      const response = await fetch(`/api/repository/notifications/${encodeURIComponent(id)}/read`, {
        method: "POST",
        credentials: "include",
        headers: await authenticatedHeaders({}, true),
        body: JSON.stringify({ projectId: currentProject.id }),
      });
      if (!response.ok) return;
      setNotifications((current) =>
        current.map((notification) =>
          notification.id === id ? { ...notification, read: true } : notification
        )
      );
    } catch {
      // Leave the local state untouched when the persistence call fails.
    }
  };

  const markAllNotificationsRead = async () => {
    if (!currentProject?.id) return;
    try {
      await fetch("/api/repository/notifications/read-all", {
        method: "POST",
        credentials: "include",
        headers: await authenticatedHeaders({}, true),
        body: JSON.stringify({ projectId: currentProject.id }),
      });
      setNotifications((current) => current.map((notification) => ({ ...notification, read: true })));
    } catch {
      // Leave unread state when persistence fails.
    }
  };

  return (
    <header className="sticky top-0 z-30 w-full h-16 bg-white/85 dark:bg-zinc-950/85 backdrop-blur-md border-b border-zinc-200/70 dark:border-zinc-800/80 px-4 sm:px-6 flex items-center justify-between transition-colors">
      {/* Left: Mobile menu toggle + Project switcher */}
      <div className="flex items-center space-x-3.5">
        <button
          type="button"
          onClick={onToggleMobileSidebar}
          className="md:hidden p-2 rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Brand */}
        <button
          type="button"
          onClick={() => onNavigate("overview")}
          className="font-bold tracking-[-0.04em] text-lg text-zinc-950 dark:text-zinc-50 hover:opacity-80 transition-opacity flex items-center cursor-pointer whitespace-nowrap shrink-0"
        >
          AFTER
        </button>

        {/* Project Selector Dropdown */}
        <div className="relative">
          <button
            id="project-selector-dropdown-btn"
            type="button"
            onClick={() => setIsProjectDropdownOpen(!isProjectDropdownOpen)}
            className="flex items-center space-x-2 px-3 py-1.5 rounded-xl text-sm font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 transition-colors border border-zinc-200/70 dark:border-zinc-800 cursor-pointer whitespace-nowrap"
          >
            <FolderGit2 className="w-4 h-4 text-zinc-400 shrink-0" />
            <span className="max-w-[160px] truncate font-medium">
              {currentProject ? currentProject.name : t("nav_select_project")}
            </span>
            <motion.span
              animate={{ rotate: isProjectDropdownOpen ? 180 : 0 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="inline-flex items-center justify-center shrink-0"
            >
              <ChevronDown className="w-4 h-4 text-zinc-400" />
            </motion.span>
          </button>

          <AnimatePresence>
          {isProjectDropdownOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setIsProjectDropdownOpen(false)}
              />
              <motion.div initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: 0.98 }} transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }} className="absolute left-0 mt-1.5 w-64 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 shadow-xl py-1.5 z-50 origin-top-left">
                <div className="px-3.5 py-1.5 text-xs font-semibold tracking-wide text-zinc-400">
                  {t("nav_projects")} ({projects.length})
                </div>
                <div className="max-h-56 overflow-y-auto py-1">
                  {projects.map((proj) => (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => {
                        setCurrentProject(proj);
                        setIsProjectDropdownOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-3.5 py-2 text-sm text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left transition-colors cursor-pointer"
                    >
                      <div className="truncate pr-2">
                        <p className="font-medium truncate">{proj.name}</p>
                        <p className="text-xs text-zinc-400 truncate font-mono mt-0.5">
                          {proj.repository}
                        </p>
                      </div>
                      {currentProject?.id === proj.id && (
                        <Check className="w-3.5 h-3.5 text-zinc-900 dark:text-zinc-100 shrink-0" />
                      )}
                    </button>
                  ))}
                </div>
                <div className="border-t border-zinc-100 dark:border-zinc-800 pt-1 mt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsProjectDropdownOpen(false);
                      onOpenCreateProject();
                    }}
                    className="w-full flex items-center space-x-2 px-3 py-2 text-xs font-medium text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t("nav_create_project")}</span>
                  </button>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
        </div>
      </div>

      {/* Center: Search & Command Palette trigger */}
      <div className="hidden sm:flex items-center justify-center max-w-md w-full mx-4">
        <button
          id="open-cmd-palette-btn"
          type="button"
          onClick={onOpenCommandPalette}
          className="w-full flex items-center justify-between px-3.5 py-2 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/50 hover:bg-zinc-100 dark:hover:bg-zinc-855 text-xs text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300 transition-all cursor-pointer shadow-2xs"
        >
          <div className="flex items-center space-x-2.5 truncate">
            <Search className="w-4 h-4 shrink-0" />
            <span className="truncate">{t("nav_search_placeholder")}</span>
          </div>
          <kbd className="text-[11px] font-mono px-1.5 py-0.5 rounded-md bg-zinc-200/70 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 shrink-0 ml-2">
            ⌘K
          </kbd>
        </button>
      </div>

      {/* Right: Language, Ask AFTER, Notifications, Theme, User profile */}
      <div className="flex items-center space-x-2 sm:space-x-3 shrink-0">
        {/* Language Switcher */}
        <button
          id="nav-language-toggle-btn"
          type="button"
          onClick={() => setLanguage(language === "pt" ? "en" : "pt")}
          className="flex items-center space-x-1.5 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer border border-zinc-200/70 dark:border-zinc-800 whitespace-nowrap"
          title={language === "pt" ? "Switch to English" : "Mudar para Português (Brasil)"}
        >
          <Globe className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
          <span className="font-mono text-xs uppercase tracking-wider font-semibold">
            {language === "pt" ? "PT" : "EN"}
          </span>
        </button>

        {/* Ask AFTER Trigger */}
        <button
          id="nav-ask-after-btn"
          type="button"
          onClick={() => setIsAskAfterOpen(true)}
          className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950 hover:opacity-90 transition-opacity cursor-pointer shadow-xs active:scale-98 whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{t("nav_ask_after")}</span>
        </button>

        {/* Notifications Dropdown */}
        <div className="relative">
          <button
            id="notifications-bell-btn"
            type="button"
            onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
            className="p-2 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors relative cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            <AnimatePresence>
              {unreadNotifications > 0 && (
                <motion.span
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 500, damping: 25 }}
                  className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500"
                />
              )}
            </AnimatePresence>
          </button>

          <AnimatePresence>
          {isNotificationsOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setIsNotificationsOpen(false)}
              />
              <motion.div initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: 0.98 }} transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }} className="absolute right-0 mt-2 w-80 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 shadow-xl p-3 z-50 origin-top-right">
                <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100 dark:border-zinc-800">
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {t("nav_notifications")}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-zinc-400 font-mono tabular-nums">
                      {unreadNotifications} {language === "pt" ? "não lidas" : "unread"}
                    </span>
                    {unreadNotifications > 0 && (
                      <button
                        type="button"
                        onClick={() => void markAllNotificationsRead()}
                        className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                      >
                        {language === "pt" ? "Marcar todas" : "Mark all read"}
                      </button>
                    )}
                  </div>
                </div>
                <div className="max-h-60 overflow-y-auto py-2 space-y-2">
                  {notifications.length === 0 ? (
                    <p className="text-sm text-zinc-500 py-4 text-center">
                      {t("nav_notifications_empty")}
                    </p>
                  ) : (
                    notifications.slice(0, 4).map((notification) => (
                      <div
                        key={notification.id}
                        className={`p-2.5 rounded-lg text-xs space-y-1 cursor-pointer hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors ${
                          notification.read
                            ? "bg-zinc-50 dark:bg-zinc-900/40"
                            : "bg-amber-50/70 dark:bg-amber-950/20"
                        }`}
                        onClick={() => {
                          void markNotificationRead(String(notification.id));
                          setIsNotificationsOpen(false);
                          onNavigate("repository");
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {notification.title}
                          </span>
                          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-700 shrink-0">
                            {notification.type || (language === "pt" ? "repositório" : "repository")}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 leading-relaxed">
                          {notification.body || notification.evidence || (language === "pt" ? "Evento do repositório registrado." : "Repository event recorded.")}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            </>
          )}
          </AnimatePresence>
        </div>

        {/* Quick Theme Switcher */}
        <button
          type="button"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          className="p-2 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          title={language === "pt" ? `Tema: ${theme === "dark" ? "Escuro" : "Claro"}` : `Theme: ${theme}`}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={theme}
              initial={{ opacity: 0, rotate: -35, scale: 0.8 }}
              animate={{ opacity: 1, rotate: 0, scale: 1 }}
              exit={{ opacity: 0, rotate: 35, scale: 0.8 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="inline-flex items-center justify-center"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </motion.span>
          </AnimatePresence>
        </button>

        {/* User Profile Avatar & Dropdown */}
        <div className="relative">
          <button
            id="user-avatar-menu-btn"
            type="button"
            onClick={() => setIsUserDropdownOpen(!isUserDropdownOpen)}
            className="flex items-center space-x-2 rounded-full p-0.5 hover:ring-2 hover:ring-zinc-300 dark:hover:ring-zinc-700 transition-all cursor-pointer"
          >
            <img
              src={
                profile?.photoURL ||
                user?.photoURL ||
                getInitialsAvatar(profile?.username || user?.email || "user")
              }
              alt="Avatar"
              className="w-7 h-7 rounded-full object-cover border border-zinc-200 dark:border-zinc-700 bg-zinc-100"
            />
          </button>

          <AnimatePresence>
          {isUserDropdownOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setIsUserDropdownOpen(false)}
              />
              <motion.div initial={{ opacity: 0, y: -6, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: 0.98 }} transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }} className="absolute right-0 mt-2 w-56 bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 shadow-xl py-1.5 z-50 origin-top-right">
                <div className="px-3.5 py-2.5 border-b border-zinc-100 dark:border-zinc-800">
                  <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {profile?.displayName || user?.displayName || "User"}
                  </p>
                  <p className="text-xs text-zinc-400 truncate mt-0.5">
                    @{profile?.username || "anonymous"}{user?.email ? ` · ${user.email}` : ""}
                  </p>
                </div>

                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsUserDropdownOpen(false);
                      onNavigate("settings");
                    }}
                    className="w-full flex items-center space-x-2 px-3.5 py-2 text-xs text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    <SettingsIcon className="w-4 h-4 text-zinc-400" />
                    <span>{t("nav_settings")}</span>
                  </button>
                </div>

                <div className="border-t border-zinc-100 dark:border-zinc-800 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      setIsUserDropdownOpen(false);
                      await signOut();
                    }}
                    className="w-full flex items-center space-x-2 px-3.5 py-2 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{t("nav_sign_out")}</span>
                  </button>
                </div>
              </motion.div>
            </>
          )}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
}
