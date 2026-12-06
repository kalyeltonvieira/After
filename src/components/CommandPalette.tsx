import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Search, FolderPlus, Sparkles, Settings as SettingsIcon, Sun, Moon, Laptop,
  FolderGit2, FileCode2, X, Code2, GitCommit, Brain, Network, ExternalLink,
} from "lucide-react";
import { useProject } from "../context/ProjectContext";
import { useTheme } from "../context/ThemeContext";
import { useLanguage } from "../context/LanguageContext";
import { authenticatedHeaders } from "../lib/api";
import { AFTER_EASE } from "./MotionPrimitives";

interface CommandPaletteProps {
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  onNavigate: (view: string) => void;
  openCreateProject: () => void;
}

type SearchResult = {
  kind: string;
  projectId?: string;
  projectName?: string;
  title: string;
  subtitle?: string;
  url?: string | null;
};

export function CommandPalette({
  isOpen,
  onOpen,
  onClose,
  onNavigate,
  openCreateProject,
}: CommandPaletteProps) {
  const [search, setSearch] = useState("");
  const [globalResults, setGlobalResults] = useState<SearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const { projects, setCurrentProject, setIsAskAfterOpen } = useProject();
  const { setTheme } = useTheme();
  const { language } = useLanguage();
  const isPt = language === "pt";
  const listContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        isOpen ? onClose() : onOpen();
      }
      if (!isOpen) return;
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose, onOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const query = search.trim();
    if (query.length < 2) {
      setGlobalResults([]);
      setSearchLoading(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearchLoading(true);
      try {
        const response = await fetch(`/api/repository/global-search?q=${encodeURIComponent(query)}`, {
          credentials: "include",
          headers: await authenticatedHeaders({}, true),
        });
        const data = await response.json().catch(() => ({}));
        if (!cancelled) setGlobalResults(Array.isArray(data.results) ? data.results : []);
      } catch {
        if (!cancelled) setGlobalResults([]);
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search, isOpen]);

  const handleOpenSearchResult = (result: SearchResult) => {
    if (result.projectId) {
      const targetProj = projects.find((p) => p.id === result.projectId);
      if (targetProj) setCurrentProject(targetProj);
    }

    const kindLower = (result.kind || "").toLowerCase();
    if (result.url) {
      const anchor = document.createElement("a");
      anchor.href = result.url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      onClose();
      return;
    }

    if (kindLower.includes("insight")) {
      onNavigate("insights");
    } else if (kindLower.includes("commit") || kindLower.includes("event") || kindLower.includes("timeline")) {
      onNavigate("timeline");
    } else if (kindLower.includes("memory")) {
      onNavigate("memory");
    } else if (kindLower.includes("experiment")) {
      onNavigate("experiments");
    } else if (kindLower.includes("node") || kindLower.includes("graph")) {
      onNavigate("graph");
    } else {
      onNavigate("repository");
    }
    onClose();
  };

  const actions = useMemo(() => [
    { id: "ask_after", title: isPt ? "Perguntar ao AFTER Intelligence" : "Ask AFTER Intelligence", category: isPt ? "IA" : "AI", icon: Sparkles, run: () => { onClose(); setIsAskAfterOpen(true); } },
    { id: "create_project", title: isPt ? "Conectar Novo Projeto" : "Create New Project", category: isPt ? "Projetos" : "Projects", icon: FolderPlus, run: () => { onClose(); openCreateProject(); } },
    { id: "nav_repository", title: isPt ? "Abrir Explorador de Código" : "Open Repository", category: isPt ? "Navegação" : "Navigation", icon: Code2, run: () => { onClose(); onNavigate("repository"); } },
    { id: "nav_graph", title: isPt ? "Abrir Grafo do Produto" : "Open Product Graph", category: isPt ? "Navegação" : "Navigation", icon: Brain, run: () => { onClose(); onNavigate("graph"); } },
    { id: "nav_project_graph", title: isPt ? "Abrir Canvas de Nós" : "Open Architecture Canvas", category: isPt ? "Navegação" : "Navigation", icon: Network, run: () => { onClose(); onNavigate("project-graph"); } },
    { id: "nav_insights", title: isPt ? "Ir para Radar de Insights" : "Go to Insights", category: isPt ? "Navegação" : "Navigation", icon: Sparkles, run: () => { onClose(); onNavigate("insights"); } },
    { id: "nav_timeline", title: isPt ? "Ver Alterações Recentes" : "View Recent Changes", category: isPt ? "Navegação" : "Navigation", icon: GitCommit, run: () => { onClose(); onNavigate("timeline"); } },
    { id: "nav_settings", title: isPt ? "Abrir Configurações" : "Open Settings", category: isPt ? "Navegação" : "Navigation", icon: SettingsIcon, run: () => { onClose(); onNavigate("settings"); } },
    { id: "theme_light", title: isPt ? "Mudar para Tema Claro" : "Switch to Light Theme", category: isPt ? "Aparência" : "Appearance", icon: Sun, run: () => { setTheme("light"); onClose(); } },
    { id: "theme_dark", title: isPt ? "Mudar para Tema Escuro" : "Switch to Dark Theme", category: isPt ? "Aparência" : "Appearance", icon: Moon, run: () => { setTheme("dark"); onClose(); } },
    { id: "theme_system", title: isPt ? "Seguir Tema do Sistema" : "Follow System Theme", category: isPt ? "Aparência" : "Appearance", icon: Laptop, run: () => { setTheme("system"); onClose(); } },
  ], [isPt, onClose, onNavigate, openCreateProject, setIsAskAfterOpen, setTheme]);

  const filteredProjects = useMemo(
    () => projects.filter((p) => `${p.name} ${p.repository}`.toLowerCase().includes(search.toLowerCase())).slice(0, 8),
    [projects, search]
  );
  const filteredActions = useMemo(
    () => actions.filter((a) => `${a.title} ${a.category}`.toLowerCase().includes(search.toLowerCase())),
    [actions, search]
  );

  const keyboardItems = useMemo<Array<{
    type: "search" | "project" | "action";
    run: () => void;
  }>>(
    () => [
      ...(search.trim().length >= 2
        ? globalResults.map((result) => ({
            type: "search" as const,
            run: () => handleOpenSearchResult(result),
          }))
        : []),
      ...filteredProjects.map((project) => ({
        type: "project" as const,
        run: () => { setCurrentProject(project); onClose(); },
      })),
      ...filteredActions.map((action) => ({
        type: "action" as const,
        run: action.run,
      })),
    ],
    [filteredActions, filteredProjects, globalResults, onClose, search, setCurrentProject]
  );

  useEffect(() => {
    setFocusedIndex(0);
  }, [search, globalResults.length]);

  useEffect(() => {
    if (!isOpen) return;
    const handleNavigation = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter") return;
      if (!keyboardItems.length) return;
      e.preventDefault();
      if (e.key === "ArrowDown") setFocusedIndex((current) => (current + 1) % keyboardItems.length);
      if (e.key === "ArrowUp") setFocusedIndex((current) => (current - 1 + keyboardItems.length) % keyboardItems.length);
      if (e.key === "Enter") keyboardItems[focusedIndex]?.run();
    };
    window.addEventListener("keydown", handleNavigation);
    return () => window.removeEventListener("keydown", handleNavigation);
  }, [focusedIndex, isOpen, keyboardItems]);

  useEffect(() => {
    if (!isOpen || !listContainerRef.current) return;
    const selectedEl = listContainerRef.current.querySelector<HTMLElement>('[aria-selected="true"]');
    selectedEl?.scrollIntoView({ block: "nearest" });
  }, [focusedIndex, isOpen]);

  let renderIndex = -1;
  const nextIndex = () => { renderIndex += 1; return renderIndex; };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="fixed inset-0 bg-black/30 dark:bg-black/60 backdrop-blur-xs"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ duration: 0.16, ease: AFTER_EASE }}
            className="relative w-full max-w-2xl bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 shadow-2xl overflow-hidden flex flex-col max-h-[72vh]"
          >
            <div className="px-4 py-3 border-b border-zinc-200/80 dark:border-zinc-800 flex items-center gap-3">
              <Search className="w-4 h-4 text-zinc-400 shrink-0" />
              <input
                id="command-palette-input"
                autoFocus
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isPt ? "Buscar repositórios, arquivos, commits, issues, PRs…" : "Search repositories, code, commits, issues, PRs, users…"}
                className="w-full bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none"
              />
              <button type="button" onClick={onClose} aria-label={isPt ? "Fechar" : "Close"} className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded cursor-pointer"><X className="w-4 h-4" /></button>
            </div>

            <div ref={listContainerRef} className="flex-1 overflow-y-auto p-2.5 space-y-3">
              {search.trim().length >= 2 && (
                <div>
                  <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    {isPt ? "Busca global" : "Global search"} {searchLoading ? (isPt ? "· buscando…" : "· searching…") : ""}
                  </div>
                  <div className="space-y-0.5 mt-1">
                    {globalResults.map((result) => {
                      const index = nextIndex();
                      const active = focusedIndex === index;
                      return (
                        <button key={`${result.kind}:${result.url || result.title}:${result.projectId || ""}`} type="button" aria-selected={active}
                          onMouseEnter={() => setFocusedIndex(index)}
                          onClick={() => handleOpenSearchResult(result)}
                          className="relative w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm transition-colors cursor-pointer">
                          {active && (
                            <motion.span
                              layoutId="command-palette-active"
                              transition={{ type: "spring", stiffness: 520, damping: 38 }}
                              className="absolute inset-0 rounded-xl bg-zinc-100 dark:bg-zinc-800"
                            />
                          )}
                          <FileCode2 className="relative z-10 w-4 h-4 text-zinc-400 shrink-0" />
                          <div className="relative z-10 min-w-0 flex-1">
                            <div className="font-medium truncate">{result.title}</div>
                            <div className="text-xs text-zinc-400 truncate">
                              {result.kind}{result.projectName ? ` · ${result.projectName}` : ""}{result.subtitle ? ` · ${result.subtitle}` : ""}
                            </div>
                          </div>
                          {result.url && <ExternalLink className="relative z-10 w-3.5 h-3.5 text-zinc-400 shrink-0" />}
                        </button>
                      );
                    })}
                    {!searchLoading && globalResults.length === 0 && (
                      <div className="px-3 py-5 text-center text-sm text-zinc-400">
                        {isPt ? "Nenhum resultado real encontrado." : "No real repository result matched."}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {filteredProjects.length > 0 && (
                <div>
                  <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    {isPt ? "Projetos" : "Projects"}
                  </div>
                  <div className="space-y-0.5 mt-1">
                    {filteredProjects.map((project) => {
                      const index = nextIndex();
                      const active = focusedIndex === index;
                      return (
                        <button key={project.id} type="button" aria-selected={active}
                          onMouseEnter={() => setFocusedIndex(index)}
                          onClick={() => { setCurrentProject(project); onClose(); }}
                          className="relative w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-left transition-colors cursor-pointer">
                          {active && (
                            <motion.span
                              layoutId="command-palette-active"
                              transition={{ type: "spring", stiffness: 520, damping: 38 }}
                              className="absolute inset-0 rounded-xl bg-zinc-100 dark:bg-zinc-800"
                            />
                          )}
                          <div className="relative z-10 flex items-center gap-2.5 truncate">
                            <FolderGit2 className="w-4 h-4 text-zinc-400 shrink-0" />
                            <span className="font-medium truncate">{project.name}</span>
                            <span className="text-zinc-400 font-mono text-xs truncate">{project.repository}</span>
                          </div>
                          <span className="relative z-10 text-xs text-zinc-400 shrink-0">{isPt ? "Abrir" : "Open"}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  {isPt ? "Ações" : "Actions"}
                </div>
                <div className="space-y-0.5 mt-1">
                  {filteredActions.map((action) => {
                    const Icon = action.icon;
                    const index = nextIndex();
                    const active = focusedIndex === index;
                    return (
                      <button key={action.id} type="button" aria-selected={active}
                        onMouseEnter={() => setFocusedIndex(index)}
                        onClick={action.run}
                        className="relative w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-left transition-colors cursor-pointer">
                        {active && (
                          <motion.span
                            layoutId="command-palette-active"
                            transition={{ type: "spring", stiffness: 520, damping: 38 }}
                            className="absolute inset-0 rounded-xl bg-zinc-100 dark:bg-zinc-800"
                          />
                        )}
                        <div className="relative z-10 flex items-center gap-3">
                          <Icon className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
                          <span className="font-medium">{action.title}</span>
                        </div>
                        <span className="relative z-10 text-[11px] px-2 py-0.5 rounded bg-zinc-100/80 dark:bg-zinc-800/80 text-zinc-400 uppercase font-mono">{action.category}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-4 py-2 bg-zinc-50 dark:bg-zinc-900/50 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-[11px] text-zinc-400 font-mono">
              <span>{isPt ? "↑ ↓ navegar · Enter abrir · ⌘K / Ctrl+K alternar" : "↑ ↓ navigate · Enter open · ⌘K / Ctrl+K toggle"}</span>
              <span>ESC</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
