import React, { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { authenticatedHeaders } from "../lib/api";
import {
  FlaskConical,
  Plus,
  Play,
  CheckCircle,
  Sparkles,
  AlertTriangle,
  X,
} from "lucide-react";
import { useProject } from "../context/ProjectContext";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import { StatusBadge } from "../components/StatusBadge";
import { EmptyState } from "../components/EmptyState";
import { AFTER_EASE, StaggerCard } from "../components/MotionPrimitives";

export function ExperimentsPage() {
  const { experiments, addExperiment, updateExperimentStatus, currentProject } = useProject();
  const { t, language } = useLanguage();
  const { toast } = useToast();
  const isPt = language === "pt";
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isAiStructuring, setIsAiStructuring] = useState(false);
  const [aiObjective, setAiObjective] = useState("");

  // Form State
  const [title, setTitle] = useState("");
  const [hypothesis, setHypothesis] = useState("");
  const [control, setControl] = useState("");
  const [variant, setVariant] = useState("");
  const [metric, setMetric] = useState("");
  const [expectedResult, setExpectedResult] = useState("");
  const [risk, setRisk] = useState("");
  const [duration, setDuration] = useState(isPt ? "14 dias" : "14 days");
  const [loading, setLoading] = useState(false);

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

  const getStatusLabel = (status: string) => {
    const map: Record<string, { pt: string; en: string }> = {
      draft: { pt: "RASCUNHO", en: "DRAFT" },
      running: { pt: "EM EXECUÇÃO", en: "RUNNING" },
      completed: { pt: "CONCLUÍDO", en: "COMPLETED" },
      cancelled: { pt: "CANCELADO", en: "CANCELLED" },
    };
    const entry = map[status.toLowerCase()];
    return entry ? (isPt ? entry.pt : entry.en) : status.toUpperCase();
  };

  const handleAiStructure = async () => {
    if (!aiObjective.trim()) return;
    setIsAiStructuring(true);
    try {
      const res = await fetch("/api/gemini/structure-experiment", {
        method: "POST",
        credentials: "include",
        headers: await authenticatedHeaders(),
        body: JSON.stringify({
          objective: aiObjective,
          projectId: currentProject.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || (isPt ? "Falha ao estruturar experimento." : "Failed to structure experiment."));
      }
      if (data.title) setTitle(data.title);
      if (data.hypothesis) setHypothesis(data.hypothesis);
      if (data.control) setControl(data.control);
      if (data.variant) setVariant(data.variant);
      if (data.metric) setMetric(data.metric);
      if (data.expectedResult) setExpectedResult(data.expectedResult);
      if (data.risk) setRisk(data.risk);
      if (data.duration) setDuration(data.duration);
      toast.success(isPt ? "Hipótese estruturada" : "Hypothesis drafted");
    } catch (e: any) {
      toast.error(
        isPt ? "Erro na formulação com IA" : "AI structuring failed",
        e?.message || String(e)
      );
    } finally {
      setIsAiStructuring(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await addExperiment({
        title,
        hypothesis,
        control,
        variant,
        metric,
        expectedResult,
        risk,
        duration,
      });
      toast.success(isPt ? "Experimento salvo" : "Experiment saved", title);
      setIsCreateModalOpen(false);
      setTitle("");
      setHypothesis("");
      setControl("");
      setVariant("");
      setMetric("");
      setExpectedResult("");
      setRisk("");
    } catch (err: any) {
      toast.error(
        isPt ? "Falha ao criar experimento" : "Failed to create experiment",
        err?.message || String(err)
      );
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: "running" | "completed" | "cancelled") => {
    try {
      await updateExperimentStatus(id, nextStatus);
      toast.success(isPt ? "Status atualizado" : "Status updated", getStatusLabel(nextStatus));
    } catch (err: any) {
      toast.error(
        isPt ? "Erro ao atualizar experimento" : "Failed to update experiment",
        err?.message || String(err)
      );
    }
  };

  return (
    <div className="p-6 sm:p-8 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-zinc-200/70 dark:border-zinc-800">
        <div>
          <div className="flex items-center space-x-2 text-xs text-zinc-500 dark:text-zinc-400 font-mono mb-1.5">
            <span>{isPt ? "EVOLUÇÃO CIENTÍFICA" : "SCIENTIFIC EVOLUTION"}</span>
            <span>•</span>
            <span>{currentProject?.name}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-zinc-950 dark:text-zinc-50">
            {isPt ? "Experimentos Arquiteturais" : "Architectural Experiments"}
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1.5">
            {isPt
              ? "Teste e valide mudanças cientificamente com hipóteses mensuráveis. Mudanças requerem confirmação explícita."
              : "Test and validate changes scientifically with measurable hypotheses. Changes require explicit confirmation."}
          </p>
        </div>

        <button
          id="new-experiment-btn"
          type="button"
          onClick={() => setIsCreateModalOpen(true)}
          className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer shadow-xs shrink-0 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>{isPt ? "Novo Experimento" : "New Experiment"}</span>
        </button>
      </div>

      {/* Notice Banner */}
      <div className="p-4 rounded-xl border border-zinc-200/70 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 text-sm text-zinc-600 dark:text-zinc-400 flex items-center space-x-3 leading-relaxed">
        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
        <span>
          <strong className="text-zinc-900 dark:text-zinc-200">{isPt ? "Diretriz de Segurança:" : "Safety Directive:"}</strong>{" "}
          {isPt
            ? "O AFTER nunca aplica alterações diretamente em produção sem aprovação manual explícita e verificação."
            : "AFTER never applies changes directly to production without explicit manual approval and verification."}
        </span>
      </div>

      {/* Experiments Grid */}
      <div className="grid grid-cols-1 gap-4">
        {experiments.length === 0 ? (
          <div className="p-12 text-center rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40">
            <FlaskConical className="w-8 h-8 text-zinc-400 mx-auto mb-3" />
            <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
              {isPt ? "Nenhum experimento ativo" : "No active experiments"}
            </h3>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1.5 max-w-md mx-auto leading-relaxed">
              {isPt
                ? "Proponha uma hipótese para testar desempenho, UX ou refatoração de dependências antes de aplicá-las."
                : "Propose a hypothesis to test performance, UX, or dependency refactors before committing them."}
            </p>
            <button
              type="button"
              onClick={() => setIsCreateModalOpen(true)}
              className="mt-5 inline-flex items-center space-x-1.5 px-4 py-2.5 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-sm font-medium cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{isPt ? "Criar Primeiro Experimento" : "Create First Experiment"}</span>
            </button>
          </div>
        ) : (
          experiments.map((exp, idx) => (
            <StaggerCard
              key={exp.id}
              index={idx}
              className="p-6 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors space-y-4"
            >
              {/* Top Row: Title + Status + Actions */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-300">
                    <FlaskConical className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                      {exp.title}
                    </h3>
                    <span className="text-xs text-zinc-400 font-mono">
                      {isPt ? "Duração" : "Duration"}: {exp.duration}
                    </span>
                  </div>
                </div>

                <div className="flex items-center space-x-2">
                  <StatusBadge
                    label={getStatusLabel(exp.status)}
                    variant={
                      exp.status === "running"
                        ? "info"
                        : exp.status === "completed"
                        ? "success"
                        : exp.status === "cancelled"
                        ? "danger"
                        : "neutral"
                    }
                  />

                  {exp.status === "draft" && (
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(exp.id, "running")}
                      className="px-3 py-1.5 rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs font-medium hover:opacity-90 transition-opacity flex items-center space-x-1 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{isPt ? "Iniciar" : "Launch"}</span>
                    </button>
                  )}

                  {exp.status === "running" && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleStatusChange(exp.id, "completed")}
                        className="px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-medium hover:bg-emerald-100 transition-colors flex items-center space-x-1 cursor-pointer"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>{isPt ? "Concluir" : "Conclude"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleStatusChange(exp.id, "cancelled")}
                        className="px-2.5 py-1.5 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 text-xs cursor-pointer"
                      >
                        {isPt ? "Cancelar" : "Cancel"}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Hypothesis */}
              <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/30 border border-zinc-100 dark:border-zinc-800/80 space-y-1.5">
                <span className="font-semibold text-zinc-500 dark:text-zinc-400 text-xs tracking-wide block">
                  {isPt ? "Hipótese Científica" : "Scientific Hypothesis"}
                </span>
                <p className="text-zinc-800 dark:text-zinc-200 leading-relaxed font-serif italic text-base">
                  "{exp.hypothesis}"
                </p>
              </div>

              {/* Control vs Variant */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div className="p-3.5 rounded-xl border border-zinc-100 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-900/30">
                  <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400 block mb-1">
                    {isPt ? "Controle (Linha de Base)" : "Baseline Control"}
                  </span>
                  <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">{exp.control}</p>
                </div>
                <div className="p-3.5 rounded-xl border border-zinc-100 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-900/30">
                  <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400 block mb-1">
                    {isPt ? "Variante Experimental" : "Experimental Variant"}
                  </span>
                  <p className="text-zinc-700 dark:text-zinc-300 font-medium leading-relaxed">{exp.variant}</p>
                </div>
              </div>

              {/* Metrics & Risk footer */}
              <div className="pt-2.5 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                <div>
                  <strong>{isPt ? "Métrica" : "Metric"}:</strong> {exp.metric} ({exp.expectedResult})
                </div>
                <div>
                  <strong>{isPt ? "Risco" : "Risk"}:</strong> {exp.risk}
                </div>
              </div>
            </StaggerCard>
          ))
        )}
      </div>

      {/* Create Experiment Modal */}
      <AnimatePresence>
        {isCreateModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-black/40 backdrop-blur-xs"
              onClick={() => setIsCreateModalOpen(false)}
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ duration: 0.22, ease: AFTER_EASE }}
              className="relative w-full max-w-2xl bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-2xl p-6 sm:p-8 z-50 max-h-[90vh] overflow-y-auto"
            >
            <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center space-x-2">
                <FlaskConical className="w-5 h-5 text-zinc-900 dark:text-zinc-100" />
                <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                  {isPt ? "Estruturar Novo Experimento" : "Structure New Experiment"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* AI Assistant helper bar */}
            <div className="my-5 p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-700/60 space-y-2.5">
              <div className="flex items-center space-x-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                <Sparkles className="w-4 h-4" />
                <span>{isPt ? "Deixar o AFTER estruturar a hipótese" : "Let AFTER Structure the Hypothesis"}</span>
              </div>
              <div className="flex items-center space-x-2">
                <input
                  type="text"
                  value={aiObjective}
                  onChange={(e) => setAiObjective(e.target.value)}
                  placeholder={isPt ? "ex: 'Migrar webhook de pagamentos para fila idempotente'" : "e.g., 'Migrate payment webhook handler to idempotent queue'"}
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-sm text-zinc-900 dark:text-zinc-100"
                />
                <button
                  type="button"
                  onClick={() => void handleAiStructure()}
                  disabled={isAiStructuring || !aiObjective.trim()}
                  className="px-4 py-2.5 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-sm font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  {isAiStructuring ? (isPt ? "Formulando..." : "Formulating...") : (isPt ? "Gerar Rascunho" : "Auto-Draft")}
                </button>
              </div>
            </div>

            {/* Form */}
            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  {isPt ? "Título" : "Title"}
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={isPt ? "ex: Fila idempotente para webhooks" : "1-Click Checkout fast-lane"}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  {isPt ? "Hipótese" : "Hypothesis"}
                </label>
                <textarea
                  rows={2}
                  required
                  value={hypothesis}
                  onChange={(e) => setHypothesis(e.target.value)}
                  placeholder={isPt ? "Se [mudança], então [impacto], porque [racional]..." : "If [change], then [impact], because [rationale]..."}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    {isPt ? "Controle (Linha de Base)" : "Control (Baseline)"}
                  </label>
                  <input
                    type="text"
                    required
                    value={control}
                    onChange={(e) => setControl(e.target.value)}
                    placeholder={isPt ? "Fluxo atual" : "Existing flow"}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    {isPt ? "Variante (Experimento)" : "Variant (Experiment)"}
                  </label>
                  <input
                    type="text"
                    required
                    value={variant}
                    onChange={(e) => setVariant(e.target.value)}
                    placeholder={isPt ? "Mudança proposta" : "Proposed change"}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    {isPt ? "Métrica Principal" : "Key Metric"}
                  </label>
                  <input
                    type="text"
                    required
                    value={metric}
                    onChange={(e) => setMetric(e.target.value)}
                    placeholder="p95 TTFB"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    {isPt ? "Resultado Esperado" : "Expected Result"}
                  </label>
                  <input
                    type="text"
                    required
                    value={expectedResult}
                    onChange={(e) => setExpectedResult(e.target.value)}
                    placeholder={isPt ? "Medir vs baseline" : "Measure vs baseline"}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    {isPt ? "Duração" : "Duration"}
                  </label>
                  <input
                    type="text"
                    required
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)}
                    placeholder={isPt ? "14 dias" : "14 days"}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  {isPt ? "Avaliação de Risco de Regressão" : "Regression Risk Assessment"}
                </label>
                <input
                  type="text"
                  required
                  value={risk}
                  onChange={(e) => setRisk(e.target.value)}
                  placeholder={isPt ? "Baixo risco técnico, fallback recomendado" : "Low technical risk, potential fallback needed"}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm"
                />
              </div>

              <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 flex justify-end space-x-2.5">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 cursor-pointer"
                >
                  {isPt ? "Cancelar" : "Cancel"}
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-4 py-2.5 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-sm font-medium hover:opacity-90 cursor-pointer"
                >
                  {loading ? (isPt ? "Salvando..." : "Saving...") : (isPt ? "Salvar Rascunho" : "Save Draft")}
                </button>
              </div>
            </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default ExperimentsPage;
