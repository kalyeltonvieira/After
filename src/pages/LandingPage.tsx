import React, { useEffect, useState } from "react";
import {
  Sparkles,
  ArrowRight,
  Layers,
  Activity,
  Github,
  Cpu,
  Globe,
  Sun,
  Moon,
} from "lucide-react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { useLanguage } from "../context/LanguageContext";
import { useTheme } from "../context/ThemeContext";
import { AFTER_EASE } from "../components/MotionPrimitives";
import { AuthPage } from "./AuthPage";

export function LandingPage() {
  const { language, setLanguage } = useLanguage();
  const { effectiveTheme, setTheme } = useTheme();
  const prefersReduced = useReducedMotion();

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [activeLoopIndex, setActiveLoopIndex] = useState(0);
  const [isLoopPaused, setIsLoopPaused] = useState(false);
  const [showAuthPage, setShowAuthPage] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    return Boolean(
      query.get("error_code") || query.get("error") ||
      fragment.get("error_code") || fragment.get("error")
    );
  });

  const isPt = language === "pt";

  const evidenceSteps = [
    {
      id: "observe",
      label: isPt ? "Observar Repositório" : "Observe Repository",
      detail: isPt
        ? "Monitora commits, pull requests e metadados reais via API e webhooks do GitHub."
        : "Monitors real commits, pull requests, and metadata via GitHub API and webhooks.",
    },
    {
      id: "topology",
      label: isPt ? "Extrair Topologia" : "Extract Topology",
      detail: isPt
        ? "Constrói o grafo de páginas, componentes, rotas backend, funções e dependências."
        : "Constructs the dependency graph of pages, UI components, API routes, and packages.",
    },
    {
      id: "rationale",
      label: isPt ? "Explicar Racional" : "Explain Rationale",
      detail: isPt
        ? "Registra o porquê de cada módulo existir separando fatos CONHECIDOS, INFERIDOS e DESCONHECIDOS."
        : "Documents why each module exists, separating KNOWN, INFERRED, and UNKNOWN facts.",
    },
    {
      id: "drift",
      label: isPt ? "Detectar Desvios" : "Detect Drift",
      detail: isPt
        ? "Identifica acoplamentos silenciosos, dependências soltas e lacunas de verificação."
        : "Identifies silent architectural drift, floating dependencies, and missing verification.",
    },
    {
      id: "hypotheses",
      label: isPt ? "Verificar Hipóteses" : "Verify Hypotheses",
      detail: isPt
        ? "Converte insights técnicos em experimentos controlados antes de alterar a produção."
        : "Converts technical insights into controlled experiments before altering production.",
    },
  ];

  useEffect(() => {
    if (prefersReduced || isLoopPaused) return;
    const timer = window.setInterval(() => {
      setActiveLoopIndex((prev) => (prev + 1) % evidenceSteps.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, [prefersReduced, isLoopPaused, evidenceSteps.length]);

  const handleLogin = () => {
    setLoginError(null);
    setIsLoggingIn(false);
    setShowAuthPage(true);
  };

  const pillars = [
    {
      icon: Github,
      title: isPt ? "Conexão Real com Repositório" : "Real Repository Connection",
      description: isPt
        ? "Conecte sua conta GitHub quando quiser ou pesquise qualquer repositório público. O AFTER analisa arquivos reais, manifestos e histórico Git sem inventar dados."
        : "Connect your GitHub account when you want, or search any public repository. AFTER analyzes real files, manifests, and Git history without inventing placeholder data.",
    },
    {
      icon: Layers,
      title: isPt ? "Grafo de Arquitetura do Produto" : "Product Architecture Graph",
      description: isPt
        ? "Mapeia páginas da aplicação, componentes de UI, rotas backend, funções de lógica e dependências diretas em um grafo relacional claro."
        : "Maps your application pages, UI components, backend routes, logic functions, configuration files, and direct dependencies into a clear relational graph.",
    },
    {
      icon: Sparkles,
      title: isPt ? "Racional IA Fundamentado" : "Grounded AI Rationale",
      description: isPt
        ? "Inspecione 'Por que isso existe?' em qualquer elemento de código. Movido no servidor pelo Gemini, distinguindo rigorosamente entre fatos CONHECIDOS, inferências e fronteiras DESCONHECIDAS."
        : 'Inspect "Why does this exist?" on any code element. Powered server-side by Gemini, strictly distinguishing between KNOWN facts, INFERRED patterns, and UNKNOWN boundaries.',
    },
  ];

  const epistemicLevels = [
    {
      label: isPt ? "CONHECIDO" : "KNOWN",
      description: isPt
        ? "Documentado em commits git, PRs ou comentários no código fonte."
        : "Documented in git commits, PR descriptions, or source code comments.",
    },
    {
      label: isPt ? "INFERIDO" : "INFERRED",
      description: isPt
        ? "Deduzido de chamadas, árvore de execução e grafos de dependência."
        : "Deduced from callers, call trees, import graphs, and dependency graphs.",
    },
    {
      label: isPt ? "DESCONHECIDO" : "UNKNOWN",
      description: isPt
        ? "Explicitamente sinalizado quando a intenção histórica não está registrada."
        : "Explicitly flagged when historical intent or telemetry is unrecorded.",
    },
  ];

  if (showAuthPage) return <AuthPage onBack={() => setShowAuthPage(false)} />;

  return (
    <div className="after-surface min-h-screen bg-[#fafafa] dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 selection:bg-zinc-900 selection:text-white dark:selection:bg-zinc-100 dark:selection:text-zinc-900 transition-colors">
      {/* Top minimal header */}
      <motion.nav
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: AFTER_EASE }}
        className="w-full max-w-6xl mx-auto px-6 sm:px-8 h-[72px] flex items-center justify-between border-b border-zinc-200/60 dark:border-zinc-800/70"
      >
        <div className="flex items-center">
          <span className="font-sans font-bold tracking-[-0.04em] text-xl whitespace-nowrap shrink-0 text-zinc-950 dark:text-zinc-50">
            AFTER
          </span>
        </div>

        <div className="flex items-center space-x-2.5 sm:space-x-3">
          {/* Language toggle */}
          <button
            id="landing-language-btn"
            type="button"
            onClick={() => setLanguage(language === "pt" ? "en" : "pt")}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl border border-zinc-200/80 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-mono text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title={isPt ? "Mudar para Inglês" : "Mudar para Português"}
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="font-semibold uppercase">{language}</span>
          </button>

          <button
            id="landing-theme-toggle-btn"
            type="button"
            onClick={() => setTheme(effectiveTheme === "dark" ? "light" : "dark")}
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-zinc-200/80 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            title={effectiveTheme === "dark" ? "Ativar modo claro" : "Ativar modo escuro"}
            aria-label={effectiveTheme === "dark" ? "Ativar modo claro" : "Ativar modo escuro"}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={effectiveTheme}
                initial={{ opacity: 0, rotate: -35, scale: 0.8 }}
                animate={{ opacity: 1, rotate: 0, scale: 1 }}
                exit={{ opacity: 0, rotate: 35, scale: 0.8 }}
                transition={{ duration: 0.16, ease: AFTER_EASE }}
                className="inline-flex items-center justify-center"
              >
                {effectiveTheme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </motion.span>
            </AnimatePresence>
          </button>

          <button
            id="landing-signin-btn"
            type="button"
            onClick={handleLogin}
            disabled={isLoggingIn}
            className="hidden sm:inline-flex text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-zinc-50 px-3.5 py-2 rounded-lg transition-colors cursor-pointer items-center space-x-2 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isLoggingIn ? <Sparkles className="w-4 h-4 animate-spin" /> : <Github className="w-4 h-4" />}
            <span>{isPt ? "Entrar" : "Sign in"}</span>
          </button>
          <button
            id="landing-getstarted-btn"
            type="button"
            onClick={handleLogin}
            disabled={isLoggingIn}
            className="text-sm font-medium px-4.5 py-2 rounded-full bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950 hover:opacity-90 transition-all shadow-xs cursor-pointer active:scale-98 inline-flex items-center space-x-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <span>{isPt ? (isLoggingIn ? "Aguarde..." : "Começar Agora") : (isLoggingIn ? "Wait..." : "Get Started")}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </motion.nav>

      {/* Hero Section */}
      <section className="w-full max-w-5xl mx-auto px-6 sm:px-8 pt-24 sm:pt-28 pb-20 text-center">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: AFTER_EASE }}
          className="inline-flex items-center space-x-2 text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-6 tracking-wide"
        >
          <Activity className="w-4 h-4 text-zinc-400 dark:text-zinc-500" />
          <span>
            {isPt
              ? "Plataforma Contínua de Racional & Evolução de Software"
              : "Continuous Software Rationale & Evolution Platform"}
          </span>
        </motion.div>

        {/* Primary proposition */}
        <motion.h1
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.34, delay: 0.05, ease: AFTER_EASE }}
          className="text-4xl sm:text-6xl lg:text-[72px] font-semibold tracking-[-0.04em] leading-[1.04] text-zinc-950 dark:text-zinc-50 max-w-4xl mx-auto text-balance"
        >
          {isPt
            ? "Software que não envelhece sozinho."
            : "Software that doesn't age alone."}
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, delay: 0.1, ease: AFTER_EASE }}
          className="mt-7 text-lg sm:text-[21px] text-zinc-600 dark:text-zinc-400 max-w-2xl mx-auto font-normal leading-[1.58] tracking-[-0.01em]"
        >
          {isPt
            ? "Código é escrito uma vez, mas esquecido continuamente. O AFTER conecta-se aos seus repositórios reais para registrar memória institucional, saúde de dependências e deriva arquitetural silenciosa."
            : "Code is written once, but forgotten continuously. AFTER connects to your real repositories to track institutional memory, dependency health, and silent architectural drift."}
        </motion.p>

        {/* CTAs */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.15, ease: AFTER_EASE }}
          className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-3"
        >
          <motion.button
            id="hero-cta-start-btn"
            type="button"
            onClick={handleLogin}
            disabled={isLoggingIn}
            whileHover={isLoggingIn ? undefined : { y: -2 }}
            whileTap={isLoggingIn ? undefined : { scale: 0.98 }}
            transition={{ duration: 0.16, ease: AFTER_EASE }}
            className="w-full sm:w-auto px-8 py-4 rounded-2xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold text-base hover:opacity-95 transition-opacity shadow-lg flex items-center justify-center space-x-2.5 cursor-pointer disabled:opacity-70 group"
          >
            {isLoggingIn ? <Sparkles className="w-5 h-5 animate-spin" /> : <Github className="w-5 h-5" />}
            <span>{isPt ? "Entrar" : "Sign in"}</span>
            {!isLoggingIn && (
              <ArrowRight className="w-4 h-4 ml-1 opacity-70 transition-transform duration-150 group-hover:translate-x-0.5" />
            )}
          </motion.button>
        </motion.div>

        <AnimatePresence>
          {loginError && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: AFTER_EASE }}
              className="mt-6 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/20 border border-red-100 dark:border-red-900/30 text-red-600 dark:text-red-400 text-sm max-w-md mx-auto"
            >
              {loginError}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Interactive Evidence Loop Stepper */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.3, delay: 0.22, ease: AFTER_EASE }}
          onMouseEnter={() => setIsLoopPaused(true)}
          onMouseLeave={() => setIsLoopPaused(false)}
          className="mt-16 pt-8 border-t border-zinc-200/50 dark:border-zinc-800/50 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-mono">
            {evidenceSteps.map((step, index) => {
              const isActive = activeLoopIndex === index;
              return (
                <React.Fragment key={step.id}>
                  <button
                    type="button"
                    onClick={() => setActiveLoopIndex(index)}
                    onMouseEnter={() => setActiveLoopIndex(index)}
                    className={`relative px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? "text-zinc-950 dark:text-zinc-50 font-semibold"
                        : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="landing-loop-active"
                        transition={{ type: "spring", stiffness: 420, damping: 34 }}
                        className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-700/80 shadow-2xs"
                      />
                    )}
                    <span className="relative z-10">{step.label}</span>
                  </button>
                  {index < evidenceSteps.length - 1 && (
                    <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700 select-none">
                      →
                    </span>
                  )}
                </React.Fragment>
              );
            })}
          </div>

          <div className="min-h-7 flex items-center justify-center">
            <AnimatePresence mode="wait">
              <motion.p
                key={evidenceSteps[activeLoopIndex].id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: AFTER_EASE }}
                className="text-sm text-zinc-500 dark:text-zinc-400 max-w-xl mx-auto leading-relaxed"
              >
                {evidenceSteps[activeLoopIndex].detail}
              </motion.p>
            </AnimatePresence>
          </div>
        </motion.div>
      </section>

      {/* Feature Pillars */}
      <section className="w-full max-w-6xl mx-auto px-6 sm:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {pillars.map((pillar, index) => {
            const Icon = pillar.icon;
            return (
              <motion.div
                key={pillar.title}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                whileHover={{ y: -3 }}
                transition={{
                  duration: 0.28,
                  delay: index * 0.06,
                  ease: AFTER_EASE,
                }}
                className="group p-7 rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors space-y-4"
              >
                <div className="w-11 h-11 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-900 dark:text-zinc-100 transition-transform duration-200 group-hover:scale-105">
                  <Icon className="w-5 h-5 stroke-[1.6]" />
                </div>
                <h3 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50 tracking-[-0.02em]">
                  {pillar.title}
                </h3>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {pillar.description}
                </p>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* Rationale Engine Principle */}
      <section className="w-full max-w-6xl mx-auto px-6 sm:px-8 py-12">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.3, ease: AFTER_EASE }}
          className="rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-8 sm:p-12 space-y-6"
        >
          <div className="flex items-center space-x-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <Cpu className="w-4 h-4" />
            <span>{isPt ? "Mandato de integridade arquitetural" : "Architectural integrity mandate"}</span>
          </div>

          <h2 className="text-2xl sm:text-4xl font-semibold tracking-[-0.03em] leading-[1.15] text-zinc-950 dark:text-zinc-50 max-w-2xl text-balance">
            {isPt
              ? "Nunca substituir dados ausentes por dados fabricados."
              : "Never replace absent data with synthetic fabrications."}
          </h2>

          <p className="text-base text-zinc-600 dark:text-zinc-300 max-w-3xl leading-relaxed">
            {isPt
              ? "Ao contrário de ferramentas superficiais que inventam dados fictícios e tráfego simulado, o AFTER opera estritamente com base na verdade real. Se um projeto não possui eventos registrados, exibe um estado vazio. Se uma dependência não está no lockfile, ela nunca é presumida."
              : "Unlike superficial demo tools that invent fake users and simulated traffic metrics, AFTER operates strictly on ground truth. If a project has no logged events, it displays an empty timeline. If a dependency is not in your lockfile, it is never assumed."}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6 border-t border-zinc-100 dark:border-zinc-800">
            {epistemicLevels.map((item, idx) => (
              <motion.div
                key={item.label}
                initial={{ opacity: 0, y: 8 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.24, delay: 0.08 + idx * 0.05, ease: AFTER_EASE }}
                className="space-y-1.5 p-3 -m-3 rounded-xl hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors"
              >
                <span className="text-sm font-semibold text-zinc-950 dark:text-zinc-50 block">
                  {item.label}
                </span>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  {item.description}
                </p>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </section>

      {/* Footer */}
      <footer className="w-full border-t border-zinc-200/60 dark:border-zinc-800/80 py-12 px-6 mt-12 text-center text-xs text-zinc-500">
        <p className="font-medium text-zinc-700 dark:text-zinc-300">{isPt ? "AFTER — Software que não envelhece sozinho." : "AFTER — Software that doesn't age alone."}</p>
        <p className="mt-1.5 text-xs text-zinc-400">Built with React, TypeScript, Node.js, and Gemini API.</p>
      </footer>
    </div>
  );
}
