import React, { lazy, Suspense, useEffect, useState } from "react";
import { motion, AnimatePresence, MotionConfig } from "motion/react";
import { ThemeProvider } from "./context/ThemeContext";
import { LanguageProvider, useLanguage } from "./context/LanguageContext";
import { useAuth } from "./lib/auth";
import { ProjectProvider, useProject } from "./context/ProjectContext";
import { ToastProvider } from "./context/ToastContext";
import { LandingPage } from "./pages/LandingPage";
import { AuthPage } from "./pages/AuthPage";
import { GitHubAuthPage } from "./pages/GitHubAuthPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { ConnectProjectPage } from "./pages/ConnectProjectPage";
import { SettingsPage } from "./pages/SettingsPage";
import { Navbar } from "./components/Navbar";
import { Sidebar } from "./components/Sidebar";
import { WhyDrawer } from "./components/WhyDrawer";
import { AskAfterModal } from "./components/AskAfterModal";
import { CommandPalette } from "./components/CommandPalette";

const OverviewPage = lazy(() => import("./pages/OverviewPage").then((m) => ({ default: m.OverviewPage })));
const RepositoryPage = lazy(() => import("./pages/RepositoryPage").then((m) => ({ default: m.RepositoryPage })));
const ProductGraphPage = lazy(() => import("./pages/ProductGraphPage").then((m) => ({ default: m.ProductGraphPage })));
const ProjectGraphPage = lazy(() => import("./pages/ProjectGraphPage").then((m) => ({ default: m.ProjectGraphPage })));
const SoftwareMemoryPage = lazy(() => import("./pages/SoftwareMemoryPage").then((m) => ({ default: m.SoftwareMemoryPage })));
const InsightsPage = lazy(() => import("./pages/InsightsPage").then((m) => ({ default: m.InsightsPage })));
const ExperimentsPage = lazy(() => import("./pages/ExperimentsPage").then((m) => ({ default: m.ExperimentsPage })));
const TimelinePage = lazy(() => import("./pages/TimelinePage").then((m) => ({ default: m.TimelinePage })));
const WatchPage = lazy(() => import("./pages/WatchPage").then((m) => ({ default: m.WatchPage })));
const ArchitectureComparePage = lazy(() => import("./pages/ArchitectureComparePage").then((m) => ({ default: m.ArchitectureComparePage })));
const ExecutiveReportPage = lazy(() => import("./pages/ExecutiveReportPage").then((m) => ({ default: m.ExecutiveReportPage })));

function MainApp() {
  const { user, loading: authLoading, isPasswordRecovery, signOut } = useAuth();
  const { projects, loadingProjects, currentProject } = useProject();

  const skippedGitHubOnboarding = user ? (() => {
    try {
      return localStorage.getItem(`after_skip_github_onboarding:${user.uid}`) === "true";
    } catch {
      return false;
    }
  })() : false;

  const [currentView, setCurrentView] = useState<string>("overview");
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isCmdPaletteOpen, setIsCmdPaletteOpen] = useState(false);
  const [forceDashboard, setForceDashboard] = useState(false);

  useEffect(() => {
    const press = (event: PointerEvent) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(
        "button:not(:disabled), [role=\"button\"], a.inline-flex, a.flex"
      );
      if (!target) return;
      target.classList.remove("after-pressing");
      void target.offsetWidth;
      target.classList.add("after-pressing");
      window.setTimeout(() => target.classList.remove("after-pressing"), 380);
    };

    document.addEventListener("pointerdown", press, { passive: true });
    return () => document.removeEventListener("pointerdown", press);
  }, []);

  useEffect(() => {
    const handleSidebarShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping = target?.matches("input, textarea, select, [contenteditable=\"true\"]");
      if (isTyping || event.key.toLowerCase() !== "b" || (!event.ctrlKey && !event.metaKey) || event.altKey) return;

      event.preventDefault();
      setIsSidebarCollapsed((collapsed) => !collapsed);
    };

    window.addEventListener("keydown", handleSidebarShortcut);
    return () => window.removeEventListener("keydown", handleSidebarShortcut);
  }, []);



  // Instead of showing a full-screen loader, render the LandingPage immediately if auth is loading, 
  // or allow the MainApp to handle user-null state.
  if (authLoading) {
    return (
      <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 flex flex-col items-center justify-center space-y-4">
        <span className="font-mono font-bold tracking-tighter text-2xl text-zinc-950 dark:text-zinc-50">
          AFTER
        </span>
      </div>
    );
  }

  // Password recovery sessions must complete the reset flow before entering the dashboard.
  if (isPasswordRecovery) {
    return <AuthPage initialMode="recovery" onBack={() => { void signOut(); }} />;
  }

  // If user is not logged in:
  if (!user) {
    return <LandingPage />;
  }

  // If user is logged in but has no projects yet, show onboarding repository selection
  if (!loadingProjects && projects.length === 0 && currentView !== "connect-project" && !forceDashboard && !skippedGitHubOnboarding) {
    return (
      <GitHubAuthPage
        onComplete={() => {
          try {
            localStorage.setItem(`after_skip_github_onboarding:${user.uid}`, "true");
          } catch {}
          setForceDashboard(true);
          setCurrentView("overview");
        }}
      />
    );
  }

  return (
    <div className="after-surface h-screen max-h-screen overflow-hidden bg-[#fafafa] dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col transition-colors selection:bg-zinc-900 selection:text-white dark:selection:bg-zinc-100 dark:selection:text-zinc-900">
      {/* Top Navbar */}
      <Navbar
        onOpenCommandPalette={() => setIsCmdPaletteOpen(true)}
        onOpenCreateProject={() => setCurrentView("connect-project")}
        onNavigate={(view) => setCurrentView(view)}
        onToggleMobileSidebar={() => setIsMobileSidebarOpen(true)}
      />

      {/* Main Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Sidebar */}
        <Sidebar
          currentView={currentView}
          onNavigate={(view) => setCurrentView(view)}
          isMobileOpen={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed((collapsed) => !collapsed)}
        />

        {/* Dynamic Main View */}
        <main className="min-w-0 min-h-0 flex-1 h-full overflow-x-hidden overflow-y-auto overscroll-y-contain transition-[padding] duration-300 ease-out">
          <Suspense
            fallback={
              <div className="p-6 sm:p-8 max-w-6xl mx-auto space-y-6">
                <div className="space-y-2 pb-4 border-b border-zinc-200/70 dark:border-zinc-800/70">
                  <div className="h-3 w-32 rounded after-skeleton" />
                  <div className="h-7 w-64 rounded-lg after-skeleton" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="h-28 rounded-2xl after-skeleton" />
                  <div className="h-28 rounded-2xl after-skeleton" />
                  <div className="h-28 rounded-2xl after-skeleton" />
                  <div className="h-28 rounded-2xl after-skeleton" />
                </div>
                <div className="h-52 rounded-2xl after-skeleton" />
              </div>
            }
          >
            <AnimatePresence mode="wait">
              <motion.div
              key={currentView}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="w-full min-h-full"
            >
              {currentView === "overview" && (
                <OverviewPage
                  onNavigate={(view) => setCurrentView(view)}
                  onOpenCreateProject={() => setCurrentView("connect-project")}
                />
              )}

              {currentView === "repository" && <RepositoryPage />}

              {currentView === "projects" && (
                <ProjectsPage
                  onOpenCreateProject={() => setCurrentView("connect-project")}
                  onNavigate={(view) => setCurrentView(view)}
                />
              )}

              {currentView === "connect-project" && (
                <ConnectProjectPage onBack={() => setCurrentView("projects")} />
              )}

              {currentView === "graph" && <ProductGraphPage />}

              {currentView === "project-graph" && <ProjectGraphPage />}

              {currentView === "memory" && <SoftwareMemoryPage />}

              {currentView === "insights" && (
                <InsightsPage onNavigate={(view) => setCurrentView(view)} />
              )}

              {currentView === "experiments" && <ExperimentsPage />}

              {currentView === "timeline" && <TimelinePage />}

              {currentView === "settings" && <SettingsPage />}

              {currentView === "watch" && <WatchPage />}

              {currentView === "compare" && <ArchitectureComparePage />}

              {currentView === "report" && <ExecutiveReportPage />}
              </motion.div>
            </AnimatePresence>
          </Suspense>
        </main>
      </div>

      {/* Global Drawers & Modals */}
      <WhyDrawer />
      <AskAfterModal />
      <CommandPalette
        isOpen={isCmdPaletteOpen}
        onOpen={() => setIsCmdPaletteOpen(true)}
        onClose={() => setIsCmdPaletteOpen(false)}
        onNavigate={(view) => setCurrentView(view)}
        openCreateProject={() => setCurrentView("connect-project")}
      />
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <LanguageProvider>
          <ProjectProvider>
            <ToastProvider>
              <MainApp />
            </ToastProvider>
          </ProjectProvider>
        </LanguageProvider>
      </ThemeProvider>
    </MotionConfig>
  );
}
