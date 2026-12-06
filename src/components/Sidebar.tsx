import React from "react";
import {
  LayoutDashboard,
  FolderGit2,
  Network,
  Share2,
  Sparkles,
  FlaskConical,
  History,
  Settings,
  X,
  Code2,
  Brain,
  Eye,
  GitCompareArrows,
  FileText,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useProject } from "../context/ProjectContext";
import { useLanguage } from "../context/LanguageContext";

interface SidebarProps {
  currentView: string;
  onNavigate: (view: string) => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
}

export function Sidebar({
  currentView,
  onNavigate,
  isMobileOpen,
  onCloseMobile,
  isCollapsed,
  onToggleCollapse,
}: SidebarProps) {
  const { insights, experiments } = useProject();
  const { t, language } = useLanguage();
  const isCompact = isCollapsed && !isMobileOpen;
  const isPt = language === "pt";

  const navigationItems = [
    { id: "overview", label: t("nav_overview"), icon: LayoutDashboard },
    { id: "projects", label: t("nav_projects"), icon: FolderGit2 },
    { id: "repository", label: isPt ? "Repositório" : "Repository", icon: Code2 },
    { id: "graph", label: t("nav_graph"), icon: Share2 },
    { id: "project-graph", label: isPt ? "Canvas de Nós" : "Architecture Canvas", icon: Network },
    { id: "memory", label: isPt ? "Memória" : "Memory", icon: Brain },
    {
      id: "insights",
      label: t("nav_insights"),
      icon: Sparkles,
      badge: insights.length > 0 ? insights.length : undefined,
    },
    {
      id: "experiments",
      label: t("nav_experiments"),
      icon: FlaskConical,
      badge: experiments.filter((e) => e.status === "running").length || undefined,
    },
    { id: "timeline", label: t("nav_timeline"), icon: History },
    { id: "watch", label: isPt ? "Observar" : "Watch", icon: Eye },
    { id: "compare", label: isPt ? "Comparar arquitetura" : "Architecture compare", icon: GitCompareArrows },
    { id: "report", label: isPt ? "Relatório executivo" : "Executive report", icon: FileText },
    { id: "settings", label: t("nav_settings"), icon: Settings },
  ];

  const expandLabel = isPt ? "Expandir navegação" : "Expand navigation";
  const collapseLabel = isPt ? "Recolher navegação" : "Collapse navigation";

  const content = (
    <motion.div layout className={`flex flex-col h-full justify-between py-4 ${isCompact ? "px-2" : "px-3"}`} transition={{ layout: { duration: 0.32, ease: [0.16, 1, 0.3, 1] } }}>
      {/* Top Nav Items */}
      <div className="flex-1 min-h-0 flex flex-col">
        <div className="px-3 pb-3 mb-2 border-b border-zinc-100 dark:border-zinc-800/80 md:hidden flex items-center justify-between shrink-0">
          <span className="font-mono font-bold tracking-tight text-sm text-zinc-900 dark:text-zinc-100">
            AFTER
          </span>
          <button
            type="button"
            onClick={onCloseMobile}
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className={`hidden md:flex items-center mb-3 shrink-0 ${isCompact ? "justify-center" : "justify-between px-2"}`}>
          <AnimatePresence initial={false} mode="popLayout">
            {!isCompact && (
              <motion.span initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.18 }} className="font-mono text-xs font-semibold tracking-[0.12em] text-zinc-400 whitespace-nowrap">
                AFTER / NAV
              </motion.span>
            )}
          </AnimatePresence>
          <button
            type="button"
            onClick={onToggleCollapse}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 cursor-pointer"
            aria-label={isCompact ? expandLabel : collapseLabel}
            title={`${isCompact ? expandLabel : collapseLabel} (Ctrl+B / ⌘B)`}
          >
            {isCompact ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        <div className={`px-3 py-1.5 text-xs font-semibold tracking-[0.04em] text-zinc-400 shrink-0 ${isCompact ? "text-center" : ""}`}>
          <AnimatePresence initial={false} mode="wait">
            {isCompact ? (
              <motion.span key="compact-nav" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.14 }}>•••</motion.span>
            ) : (
              <motion.span key="expanded-nav" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -6 }} transition={{ duration: 0.18 }}>{t("nav_navigation")}</motion.span>
            )}
          </AnimatePresence>
        </div>

        <nav className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-0.5">
        {navigationItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentView === item.id;
          return (
            <motion.button
              id={`nav-item-${item.id}`}
              key={item.id}
              type="button"
              title={isCompact ? item.label : undefined}
              whileTap={{ scale: 0.98 }}
              layout
              onClick={() => {
                onNavigate(item.id);
                onCloseMobile();
              }}
              className={`relative w-full flex items-center ${isCompact ? "justify-center px-2" : "justify-between px-3.5"} py-2.5 rounded-xl text-[14px] leading-snug font-medium transition-colors duration-150 cursor-pointer ${
                isActive
                  ? "text-white dark:text-zinc-900 font-semibold"
                  : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/60 hover:text-zinc-900 dark:hover:text-zinc-100"
              }`}
            >
              {isActive && (
                <motion.div
                  layoutId="sidebar-active-indicator"
                  className="absolute inset-0 rounded-xl bg-zinc-900 dark:bg-zinc-100 shadow-xs"
                  transition={{
                    type: "spring",
                    stiffness: 450,
                    damping: 35,
                  }}
                />
              )}
              <div className="relative z-10 flex items-center space-x-3 min-w-0">
                <Icon className="w-[18px] h-[18px] shrink-0 stroke-[1.75]" />
                <AnimatePresence initial={false} mode="popLayout">
                  {!isCompact && <motion.span initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.16 }} className="whitespace-nowrap truncate">{item.label}</motion.span>}
                </AnimatePresence>
              </div>
              <AnimatePresence initial={false}>
              {item.badge !== undefined && !isCompact && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.7 }}
                  className={`relative z-10 px-1.5 py-0.5 rounded-md text-[11px] font-mono tabular-nums leading-none ${
                    isActive
                      ? "bg-zinc-700 text-zinc-100 dark:bg-zinc-200 dark:text-zinc-800"
                      : "bg-zinc-200/80 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                  }`}
                >
                  {item.badge}
                </motion.span>
              )}
              </AnimatePresence>
            </motion.button>
          );
        })}
        </nav>
      </div>

      {/* Bottom Philosophy Card */}
      <AnimatePresence initial={false}>
      {!isCompact && <motion.div initial={{ opacity: 0, y: 8, height: 0 }} animate={{ opacity: 1, y: 0, height: "auto" }} exit={{ opacity: 0, y: 8, height: 0 }} transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }} className="mt-3 shrink-0 p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200/60 dark:border-zinc-800/80 space-y-1.5 overflow-hidden">
        <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
          {isPt ? "Observação Contínua" : "Continuous Observation"}
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed font-sans">
          "{isPt ? "Software que não envelhece sozinho." : "Software that doesn't age alone."}"
        </p>
      </motion.div>}
      </AnimatePresence>
    </motion.div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar */}
      <motion.aside animate={{ width: isCompact ? 76 : 256 }} transition={{ type: "spring", stiffness: 320, damping: 32, mass: 0.8 }} className="hidden md:block h-full shrink-0 sticky top-0 border-r border-zinc-200/70 dark:border-zinc-800/80 bg-white dark:bg-zinc-950">
        {content}
      </motion.aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {isMobileOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-black/40 backdrop-blur-xs"
              onClick={onCloseMobile}
            />
            <motion.div
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="fixed inset-y-0 left-0 max-w-xs w-full bg-white dark:bg-zinc-950 border-r border-zinc-200 dark:border-zinc-800 shadow-2xl z-50"
            >
              {content}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
