import { authenticatedHeaders } from "../lib/api";
import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { X, Sparkles, AlertCircle, CheckCircle2 } from "lucide-react";
import { useProject } from "../context/ProjectContext";
import { useLanguage } from "../context/LanguageContext";
import { KnowledgeBadge, SeverityBadge } from "./StatusBadge";
import { WhyAnalysisResult } from "../types";
import { AFTER_EASE } from "./MotionPrimitives";

export function WhyDrawer() {
  const { selectedNodeForWhy, setSelectedNodeForWhy, currentProject, events } = useProject();
  const { language } = useLanguage();
  const isPt = language === "pt";
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<WhyAnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedNodeForWhy) {
      setResult(null);
      setError(null);
      return;
    }

    let isMounted = true;
    const fetchWhy = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/gemini/why", {
          method: "POST",
          credentials: "include",
          headers: await authenticatedHeaders({}, true),
          body: JSON.stringify({
            nodeName: selectedNodeForWhy.label || selectedNodeForWhy.id,
            nodeType: selectedNodeForWhy.type,
            projectId: currentProject?.id,
          }),
        });

        if (!res.ok) {
          throw new Error(
            isPt
              ? `O servidor retornou status ${res.status}`
              : `Server returned ${res.status}`
          );
        }

        const data = await res.json();
        if (isMounted) {
          setResult(data);
        }
      } catch (err: any) {
        if (isMounted) {
          setError(
            err?.message ||
              (isPt
                ? "Não foi possível carregar o racional arquitetural."
                : "Failed to load architectural reasoning")
          );
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    void fetchWhy();

    return () => {
      isMounted = false;
    };
  }, [selectedNodeForWhy, currentProject?.id, events.length, isPt]);

  return (
    <AnimatePresence>
      {selectedNodeForWhy && (
        <div className="fixed inset-0 z-50 overflow-hidden">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="absolute inset-0 bg-black/20 dark:bg-black/40 backdrop-blur-xs"
            onClick={() => setSelectedNodeForWhy(null)}
          />

          <div className="fixed inset-y-0 right-0 max-w-full flex pl-10 pointer-events-none">
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ duration: 0.26, ease: AFTER_EASE }}
              className="pointer-events-auto w-screen max-w-lg bg-white dark:bg-zinc-900 border-l border-zinc-200/80 dark:border-zinc-800 shadow-2xl flex flex-col"
            >
              {/* Header */}
              <div className="px-6 py-5 border-b border-zinc-200/70 dark:border-zinc-800 flex items-center justify-between">
                <div className="flex items-center space-x-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-900 dark:text-zinc-100 font-serif italic text-base shrink-0">
                    ?
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center space-x-2">
                      <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100 tracking-[-0.02em] truncate">
                        {isPt ? "Por que isso existe?" : "Why does this exist?"}
                      </h2>
                      <span className="text-xs font-mono text-zinc-500 dark:text-zinc-400 px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 shrink-0">
                        {selectedNodeForWhy.type}
                      </span>
                    </div>
                    <p className="text-sm text-zinc-500 dark:text-zinc-400 truncate max-w-xs mt-0.5">
                      {selectedNodeForWhy.label}
                    </p>
                  </div>
                </div>
                <button
                  id="close-why-drawer-btn"
                  type="button"
                  onClick={() => setSelectedNodeForWhy(null)}
                  aria-label={isPt ? "Fechar painel" : "Close drawer"}
                  className="p-1.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body content */}
              <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
                {loading ? (
                  <div className="space-y-4 py-8">
                    <div className="flex items-center space-x-3 text-sm text-zinc-500 dark:text-zinc-400">
                      <Sparkles className="w-4 h-4 animate-spin text-zinc-600 dark:text-zinc-300" />
                      <span>
                        {isPt
                          ? "Inspecionando histórico do projeto e topologia da arquitetura..."
                          : "Scanning project timeline and architecture topology..."}
                      </span>
                    </div>
                    <div className="h-4 rounded after-skeleton w-3/4" />
                    <div className="h-16 rounded-xl after-skeleton" />
                    <div className="h-24 rounded-xl after-skeleton" />
                    <div className="h-20 rounded-xl after-skeleton" />
                  </div>
                ) : error ? (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/50 dark:bg-rose-950/20 text-rose-800 dark:text-rose-300 text-sm"
                  >
                    <div className="flex items-center space-x-2 font-medium mb-1">
                      <AlertCircle className="w-4 h-4" />
                      <span>{isPt ? "Erro na Análise" : "Analysis Error"}</span>
                    </div>
                    <p className="text-sm opacity-90">{error}</p>
                  </motion.div>
                ) : result ? (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, ease: AFTER_EASE }}
                    className="space-y-6"
                  >
                    {/* Executive Summary */}
                    <div className="p-4 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50">
                      <span className="text-xs font-semibold tracking-wide text-zinc-500 dark:text-zinc-400 block mb-1.5">
                        {isPt ? "Análise Executiva" : "Executive Analysis"}
                      </span>
                      <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 leading-relaxed">
                        {result.summary}
                      </p>
                    </div>

                    {/* Classification Rule Notice */}
                    <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 py-2 px-2 border-y border-zinc-100 dark:border-zinc-800/60 font-mono">
                      <span>{isPt ? "Classificação de evidências:" : "Evidence classification:"}</span>
                      <div className="flex items-center space-x-2">
                        <span className="font-semibold text-zinc-700 dark:text-zinc-300">KNOWN</span>
                        <span>·</span>
                        <span className="text-indigo-600 dark:text-indigo-400 font-semibold">INFERRED</span>
                        <span>·</span>
                        <span className="text-amber-600 dark:text-amber-400 font-semibold">UNKNOWN</span>
                      </div>
                    </div>

                    {/* 1. Why it exists */}
                    {result.whyExists && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                            {isPt ? "1. Intenção Original & Existência" : "1. Original Intent & Existence"}
                          </span>
                          <KnowledgeBadge status={result.whyExists.status} />
                        </div>
                        <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed bg-zinc-50/40 dark:bg-zinc-800/30 p-3.5 rounded-xl border border-zinc-100 dark:border-zinc-800/60">
                          {result.whyExists.explanation}
                        </p>
                      </div>
                    )}

                    {/* 2. When created */}
                    {result.createdContext && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                            {isPt ? "2. Contexto Histórico de Criação" : "2. Historical Creation Context"}
                          </span>
                          <KnowledgeBadge status={result.createdContext.status} />
                        </div>
                        <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed bg-zinc-50/40 dark:bg-zinc-800/30 p-3.5 rounded-xl border border-zinc-100 dark:border-zinc-800/60">
                          {result.createdContext.explanation}
                        </p>
                      </div>
                    )}

                    {/* 3. Problem Solved */}
                    {result.problemSolved && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                            {isPt ? "3. Problema Resolvido" : "3. Problem Addressed"}
                          </span>
                          <KnowledgeBadge status={result.problemSolved.status} />
                        </div>
                        <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed bg-zinc-50/40 dark:bg-zinc-800/30 p-3.5 rounded-xl border border-zinc-100 dark:border-zinc-800/60">
                          {result.problemSolved.explanation}
                        </p>
                      </div>
                    )}

                    {/* 4. Dependencies */}
                    {result.dependencies && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                            {isPt ? "4. Topologia de Dependências" : "4. Dependency Topology"}
                          </span>
                          <KnowledgeBadge status={result.dependencies.status} />
                        </div>
                        <div className="grid grid-cols-1 gap-2 text-xs">
                          {result.dependencies.dependsOn?.length > 0 && (
                            <div className="p-3 rounded-xl bg-zinc-50/50 dark:bg-zinc-800/30 border border-zinc-100 dark:border-zinc-800/60">
                              <span className="font-semibold text-zinc-700 dark:text-zinc-300 block mb-1.5">
                                {isPt ? "Depende de:" : "Relies On:"}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {result.dependencies.dependsOn.map((item, idx) => (
                                  <span
                                    key={idx}
                                    className="px-2.5 py-0.5 rounded-md bg-zinc-200/60 dark:bg-zinc-700/60 font-mono text-xs"
                                  >
                                    {item}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {result.dependencies.dependedOnBy?.length > 0 && (
                            <div className="p-3 rounded-xl bg-zinc-50/50 dark:bg-zinc-800/30 border border-zinc-100 dark:border-zinc-800/60">
                              <span className="font-semibold text-zinc-700 dark:text-zinc-300 block mb-1.5">
                                {isPt ? "Consumido por:" : "Depended On By:"}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {result.dependencies.dependedOnBy.map((item, idx) => (
                                  <span
                                    key={idx}
                                    className="px-2.5 py-0.5 rounded-md bg-zinc-200/60 dark:bg-zinc-700/60 font-mono text-xs"
                                  >
                                    {item}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* 5. Removal Risks */}
                    {result.removalRisks && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                            {isPt ? "5. Riscos e Impacto de Remoção" : "5. Removal Impact & Risks"}
                          </span>
                          <div className="flex items-center space-x-1.5">
                            <KnowledgeBadge status={result.removalRisks.status} />
                            <SeverityBadge severity={result.removalRisks.riskLevel} />
                          </div>
                        </div>
                        <ul className="space-y-2 bg-rose-50/30 dark:bg-rose-950/20 p-3.5 rounded-xl border border-rose-200/40 dark:border-rose-900/40">
                          {result.removalRisks.details?.map((detail, idx) => (
                            <li
                              key={idx}
                              className="text-sm text-rose-900 dark:text-rose-300 flex items-start space-x-2"
                            >
                              <span className="text-rose-500 font-bold">·</span>
                              <span>{detail}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Recommendation */}
                    {result.recommendation && (
                      <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-900 text-zinc-100 dark:bg-zinc-100 dark:text-zinc-900 flex items-start space-x-3">
                        <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-400 dark:text-emerald-600" />
                        <div>
                          <span className="text-xs font-semibold block tracking-wide opacity-75">
                            {isPt ? "Recomendação Forense" : "Forensic Recommendation"}
                          </span>
                          <p className="text-sm font-medium mt-1 leading-relaxed">
                            {result.recommendation}
                          </p>
                        </div>
                      </div>
                    )}
                  </motion.div>
                ) : null}
              </div>
            </motion.div>
          </div>
        </div>
      )}
    </AnimatePresence>
  );
}