import React, { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Sparkles,
  CheckCircle,
  RefreshCw,
  Plus,
} from "lucide-react";
import { useProject } from "../context/ProjectContext";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import { StatusBadge, SeverityBadge, ConfidenceBadge } from "../components/StatusBadge";
import { ProjectInsight } from "../types";
import { EmptyState } from "../components/EmptyState";
import { AFTER_EASE } from "../components/MotionPrimitives";

const CATEGORY_LABELS: Record<string, { pt: string; en: string }> = {
  All: { pt: "Todos", en: "All" },
  "Bug risk": { pt: "Risco de bug", en: "Bug risk" },
  Security: { pt: "Segurança", en: "Security" },
  Performance: { pt: "Desempenho", en: "Performance" },
  UX: { pt: "UX", en: "UX" },
  Cost: { pt: "Custo", en: "Cost" },
  Dependency: { pt: "Dependência", en: "Dependency" },
  Architecture: { pt: "Arquitetura", en: "Architecture" },
  Opportunity: { pt: "Oportunidade", en: "Opportunity" },
};

export function InsightsPage({ onNavigate }: { onNavigate: (view: string) => void }) {
  const { insights, refreshAnalysis, isAnalyzing, addExperiment, currentProject } = useProject();
  const { t, language } = useLanguage();
  const { toast } = useToast();
  const isPt = language === "pt";
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [creatingExpId, setCreatingExpId] = useState<string | null>(null);

  if (!currentProject) {
    return (
      <div className="p-8 max-w-4xl mx-auto">
        <EmptyState
          title={t("empty_no_project_title")}
          description={t("empty_no_project_desc")}
        />
      </div>
    );
  }

  const categories = [
    "All",
    "Bug risk",
    "Security",
    "Performance",
    "UX",
    "Cost",
    "Dependency",
    "Architecture",
    "Opportunity",
  ];

  const getCategoryLabel = (cat: string) => {
    const entry = CATEGORY_LABELS[cat];
    if (entry) return isPt ? entry.pt : entry.en;
    const matchedKey = Object.keys(CATEGORY_LABELS).find((k) => k.toLowerCase() === cat.toLowerCase());
    if (matchedKey) return isPt ? CATEGORY_LABELS[matchedKey].pt : CATEGORY_LABELS[matchedKey].en;
    return cat;
  };

  const filteredInsights = insights.filter((i) => {
    if (selectedCategory === "All") return true;
    return i.category.toLowerCase() === selectedCategory.toLowerCase();
  });

  const handleCreateExperimentFromInsight = async (insight: ProjectInsight) => {
    setCreatingExpId(insight.id);
    const localizedCategory = getCategoryLabel(insight.category);
    try {
      await addExperiment({
        title: isPt ? `Mitigar: ${insight.title}` : `Resolve: ${insight.title}`,
        hypothesis: isPt
          ? `Ao tratar "${insight.title}" aplicando "${insight.suggestedAction}", mitigamos riscos em ${localizedCategory} e fortalecemos a estabilidade do sistema.`
          : `If we address ${insight.title} by applying "${insight.suggestedAction}", we mitigate ${insight.category} risks and improve system stability.`,
        control: isPt ? "Arquitetura atual sem remediação aplicada" : "Existing architecture without remediation",
        variant: insight.suggestedAction,
        metric: isPt
          ? `Taxa de erros / latência em ${localizedCategory}`
          : `${insight.category} error rate / latency traces`,
        expectedResult: isPt
          ? "Medir a variação em relação à linha de base do projeto; ainda não há ganho quantificado."
          : "Measure the change against the project baseline; no quantified result is known yet.",
        risk: isPt
          ? "O risco deve ser validado com testes e telemetria observada do projeto."
          : "Risk must be validated with tests and observed project telemetry.",
        duration: isPt ? "7 dias" : "7 days",
      });
      toast.success(isPt ? "Experimento criado" : "Experiment drafted", insight.title);
      onNavigate("experiments");
    } catch (err: any) {
      toast.error(
        isPt ? "Não foi possível criar o experimento" : "Failed to convert insight to experiment",
        err?.message || String(err)
      );
    } finally {
      setCreatingExpId(null);
    }
  };

  return (
    <div className="p-6 sm:p-8 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-zinc-200/70 dark:border-zinc-800">
        <div>
          <div className="flex items-center space-x-2 text-xs text-zinc-500 dark:text-zinc-400 font-mono mb-1.5">
            <span>{isPt ? "RADAR CONTÍNUO" : "CONTINUOUS RADAR"}</span>
            <span>•</span>
            <span>{currentProject?.name}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-zinc-950 dark:text-zinc-50">
            {t("insights_title")}
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1.5">
            {t("insights_subtitle")}
          </p>
        </div>

        <button
          id="insights-scan-btn"
          type="button"
          onClick={() => void refreshAnalysis()}
          disabled={isAnalyzing}
          className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 shadow-xs shrink-0 whitespace-nowrap"
        >
          <RefreshCw className={`w-4 h-4 ${isAnalyzing ? "animate-spin" : ""}`} />
          <span>{isAnalyzing ? t("overview_scanning") : t("insights_scan_btn")}</span>
        </button>
      </div>

      {insights.length === 0 ? (
        <div className="p-12 text-center rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 space-y-4 max-w-xl mx-auto">
          <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center mx-auto text-zinc-500">
            <Sparkles className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
            {t("insights_empty_title")}
          </h3>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed max-w-md mx-auto">
            {t("insights_empty_desc")}
          </p>
          <button
            type="button"
            onClick={() => void refreshAnalysis()}
            disabled={isAnalyzing}
            className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer shadow-xs disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isAnalyzing ? "animate-spin" : ""}`} />
            <span>{isAnalyzing ? t("overview_scanning") : t("insights_empty_btn")}</span>
          </button>
        </div>
      ) : (
        <>
          {/* Category Filters */}
          <div className="flex items-center space-x-1.5 overflow-x-auto pb-2">
            {categories.map((cat) => {
              const count =
                cat === "All"
                  ? insights.length
                  : insights.filter((i) => i.category.toLowerCase() === cat.toLowerCase()).length;
              const isActive = selectedCategory === cat;

              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`relative px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer flex items-center space-x-1.5 ${
                    isActive
                      ? "text-white dark:text-zinc-900"
                      : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="insights-active-category"
                      transition={{ type: "spring", stiffness: 450, damping: 35 }}
                      className="absolute inset-0 rounded-lg bg-zinc-900 dark:bg-zinc-100 shadow-2xs"
                    />
                  )}
                  <span className="relative z-10">{getCategoryLabel(cat)}</span>
                  <span
                    className={`relative z-10 text-xs px-1.5 rounded-md tabular-nums ${
                      isActive
                        ? "bg-zinc-700 text-white dark:bg-zinc-200 dark:text-zinc-900"
                        : "bg-zinc-200/60 dark:bg-zinc-800 text-zinc-500"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Cards List */}
          <div className="space-y-4">
            <AnimatePresence mode="popLayout">
              {filteredInsights.length === 0 ? (
                <motion.div
                  key="insights-empty-filter"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: AFTER_EASE }}
                  className="p-12 text-center rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40"
                >
                  <CheckCircle className="w-8 h-8 text-emerald-500 mx-auto mb-2.5" />
                  <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    {isPt ? "Nenhuma anomalia detectada nesta categoria" : "No anomalies detected in this category"}
                  </h3>
                  <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1.5">
                    {isPt ? "Dispare uma nova varredura forense para avaliar commits recentes e telemetria." : "Trigger a new forensic scan to evaluate recent git commits and telemetry."}
                  </p>
                </motion.div>
              ) : (
                filteredInsights.map((insight, index) => (
                  <motion.div
                    layout
                    key={insight.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{
                      duration: 0.22,
                      delay: Math.min(index * 0.03, 0.18),
                      ease: AFTER_EASE,
                    }}
                    whileHover={{ y: -2 }}
                    className="p-6 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors space-y-4"
                  >
                    {/* Header tags */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                        <StatusBadge label={getCategoryLabel(insight.category)} variant="neutral" />
                        <SeverityBadge severity={insight.impact} />
                        <ConfidenceBadge confidence={insight.confidence} />
                      </div>
                      <div className="flex items-center space-x-1.5 text-xs text-zinc-400 font-mono">
                        <span>{isPt ? "Componentes:" : "Components:"}</span>
                        <span className="text-zinc-700 dark:text-zinc-300">
                          {insight.affectedComponents?.join(", ") || (isPt ? "Global" : "Global")}
                        </span>
                      </div>
                    </div>

                    {/* Title & Description */}
                    <div>
                      <h3 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                        {insight.title}
                      </h3>
                      <p className="text-sm text-zinc-600 dark:text-zinc-300 mt-1.5 leading-relaxed">
                        {insight.description}
                      </p>
                    </div>

                    {/* Evidence quote */}
                    <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-100 dark:border-zinc-800 text-xs">
                      <span className="font-semibold text-zinc-500 dark:text-zinc-400 text-xs tracking-wide block mb-1">
                        {isPt ? "Evidência Técnica Observada" : "Technical Evidence Observed"}
                      </span>
                      <p className="text-zinc-700 dark:text-zinc-300 font-mono text-xs leading-relaxed">
                        {insight.evidence}
                      </p>
                    </div>

                    {/* Action row */}
                    <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                        <strong className="text-zinc-800 dark:text-zinc-200">{isPt ? "Ação Sugerida" : "Suggested Action"}:</strong>{" "}
                        {insight.suggestedAction}
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleCreateExperimentFromInsight(insight)}
                        disabled={creatingExpId === insight.id}
                        className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t("insights_turn_into_experiment")}</span>
                      </button>
                    </div>
                  </motion.div>
                ))
              )}
            </AnimatePresence>
          </div>
        </>
      )}
    </div>
  );
}
