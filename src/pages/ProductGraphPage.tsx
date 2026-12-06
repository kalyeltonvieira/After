import React, { useState, useEffect, useMemo, useRef } from "react";
import { authenticatedHeaders } from "../lib/api";
import {
  Layers,
  ArrowRight,
  Sparkles,
  Info,
  ZoomIn,
  ZoomOut,
  Focus,
  FileText,
  Blocks,
  Zap,
  Database,
  Package,
  Settings,
  FlaskConical,
  Code2,
  CircleDot,
  ShieldAlert,
  RefreshCw,
} from "lucide-react";
import { useProject } from "../context/ProjectContext";
import { useLanguage } from "../context/LanguageContext";
import { GraphNode, NodeType, VulnerabilityScanReport, VulnerabilityScanHistory } from "../types";
import { StatusBadge } from "../components/StatusBadge";
import { EmptyState } from "../components/EmptyState";
import { buildNodeAdjacency, getViewportEdges, getViewportNodeIds } from "../lib/graphRendering";

export function ProductGraphPage() {
  const {
    graphNodes,
    graphEdges,
    setSelectedNodeForWhy,
    setCurrentProject,
    currentProject,
    setAiContext,
    setIsAskAfterOpen,
    refreshAnalysis,
    isAnalyzing,
  } = useProject();
  const { t, language } = useLanguage();
  const isPt = language === "pt";
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [filterLayer, setFilterLayer] = useState<string>("all");
  const [impactLoading, setImpactLoading] = useState(false);
  const [impactResult, setImpactResult] = useState<any>(null);
  const [graphZoom, setGraphZoom] = useState(0.85);
  const [focusGraph, setFocusGraph] = useState(false);
  const [vulnerabilityScan, setVulnerabilityScan] = useState<VulnerabilityScanReport | null>(null);
  const [vulnerabilityHistory, setVulnerabilityHistory] = useState<VulnerabilityScanHistory | null>(null);
  const [securityScanning, setSecurityScanning] = useState(false);
  const [securityError, setSecurityError] = useState<string | null>(null);
  const graphViewportRef = useRef<HTMLDivElement>(null);
  const [graphViewport, setGraphViewport] = useState({ left: 0, top: 0, width: 980, height: 500 });
  const [visibleCardLimit, setVisibleCardLimit] = useState(60);
  const graphViewportFrameRef = useRef<number | null>(null);

  const measureGraphViewport = () => {
    if (graphViewportFrameRef.current !== null) return;
    graphViewportFrameRef.current = window.requestAnimationFrame(() => {
      graphViewportFrameRef.current = null;
      const element = graphViewportRef.current;
      if (!element) return;
      const next = {
        left: element.scrollLeft,
        top: element.scrollTop,
        width: Math.max(1, element.clientWidth - 32),
        height: Math.max(1, element.clientHeight - 32),
      };
      setGraphViewport((current) =>
        current.left === next.left &&
        current.top === next.top &&
        current.width === next.width &&
        current.height === next.height
          ? current
          : next
      );
    });
  };

  useEffect(() => {
    const element = graphViewportRef.current;
    if (!element) return;
    measureGraphViewport();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measureGraphViewport);
      return () => {
        window.removeEventListener("resize", measureGraphViewport);
        if (graphViewportFrameRef.current !== null) window.cancelAnimationFrame(graphViewportFrameRef.current);
      };
    }
    const observer = new ResizeObserver(measureGraphViewport);
    observer.observe(element);
    return () => {
      observer.disconnect();
      if (graphViewportFrameRef.current !== null) window.cancelAnimationFrame(graphViewportFrameRef.current);
    };
  }, [currentProject?.id, graphNodes.length]);

  useEffect(() => {
    if (graphNodes.length > 0 && (!selectedNode || !graphNodes.find((n) => n.id === selectedNode.id))) {
      setSelectedNode(graphNodes[0]);
    } else if (graphNodes.length === 0) {
      setSelectedNode(null);
    }
  }, [graphNodes]);


  useEffect(() => {
    let cancelled = false;
    setVulnerabilityScan(null);
    setVulnerabilityHistory(null);
    setSecurityError(null);
    if (!currentProject?.id) return;
    const loadScan = async () => {
      try {
        const response = await fetch("/api/projects/vulnerabilities?projectId=" + encodeURIComponent(currentProject.id), {
          credentials: "include",
          headers: await authenticatedHeaders(),
        });
        if (!response.ok) return;
        const body = await response.json();
        if (!cancelled) {
          setVulnerabilityScan(body.scan || null);
          setVulnerabilityHistory(body.history || null);
        }
      } catch {
        // Optional security history must not block graph navigation.
      }
    };
    void loadScan();
    return () => { cancelled = true; };
  }, [currentProject?.id, currentProject?.updatedAt]);

  const runVulnerabilityScan = async () => {
    if (!currentProject) return;
    setSecurityScanning(true);
    setSecurityError(null);
    try {
      const response = await fetch("/api/projects/vulnerabilities/scan", {
        method: "POST",
        credentials: "include",
        headers: await authenticatedHeaders({}, true),
        body: JSON.stringify({ projectId: currentProject.id }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error || (isPt ? "Falha ao consultar OSV.dev." : "Could not query OSV.dev."));
      setVulnerabilityScan(body.scan || null);
      setVulnerabilityHistory(body.history || body.project?.vulnerabilityHistory || null);
      if (body.project && currentProject) {
        setCurrentProject({ ...currentProject, ...body.project });
      }
    } catch (error: any) {
      setSecurityError(error?.message || (isPt ? "Falha na verificação de segurança." : "Security scan failed."));
    } finally {
      setSecurityScanning(false);
    }
  };

  const filteredNodes = useMemo(() => {
    const list = graphNodes.filter((node) => {
      if (filterLayer === "all") return true;
      if (filterLayer === "frontend") return node.category === "frontend";
      if (filterLayer === "backend") return node.category === "backend" || node.category === "logic";
      if (filterLayer === "storage") return node.category === "storage";
      if (filterLayer === "config") return node.category === "config";
      if (filterLayer === "external") return node.category === "external";
      if (filterLayer === "experiments") return node.type === "experiment";
      return true;
    });

    const seen = new Set<string>();
    return list.filter((node) => {
      if (!node?.id || seen.has(node.id)) return false;
      seen.add(node.id);
      return true;
    });
  }, [graphNodes, filterLayer]);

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

  const renderNodeIcon = (type: NodeType) => {
    const cls = "w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0";
    switch (type) {
      case "page":
        return <FileText className={cls} />;
      case "component":
        return <Blocks className={cls} />;
      case "api":
        return <Zap className={cls} />;
      case "database":
        return <Database className={cls} />;
      case "dependency":
        return <Package className={cls} />;
      case "config":
        return <Settings className={cls} />;
      case "experiment":
        return <FlaskConical className={cls} />;
      case "function":
        return <Code2 className={cls} />;
      default:
        return <CircleDot className={cls} />;
    }
  };

  const getOutgoingEdges = (nodeId: string) => {
    return graphEdges.filter((e) => e.from === nodeId);
  };

  const getIncomingEdges = (nodeId: string) => {
    return graphEdges.filter((e) => e.to === nodeId);
  };

  const inspectImpact = async () => {
    if (!selectedNode || !currentProject) return;
    setImpactLoading(true);
    try {
      const res = await fetch("/api/projects/impact", {
        method: "POST",
        credentials: "include",
        headers: await authenticatedHeaders({}, true),
        body: JSON.stringify({ projectId: currentProject.id, nodeId: selectedNode.id }),
      });
      if (!res.ok) throw new Error(isPt ? "Falha na análise de impacto" : "Impact analysis failed");
      setImpactResult(await res.json());
    } catch {
      setImpactResult({
        error: isPt
          ? "Nenhuma evidência de impacto disponível para este nó."
          : "No impact evidence is available for this node.",
      });
    } finally {
      setImpactLoading(false);
    }
  };

  const adjacency = useMemo(() => buildNodeAdjacency(graphEdges), [graphEdges]);
  const graphNeighborhood = useMemo(
    () => selectedNode ? new Set([selectedNode.id, ...(adjacency.get(selectedNode.id) || [])]) : new Set<string>(),
    [selectedNode?.id, adjacency],
  );

  const visibleGraphNodes = useMemo(
    () => focusGraph && selectedNode
      ? filteredNodes.filter((node) => graphNeighborhood.has(node.id))
      : filteredNodes,
    [focusGraph, selectedNode?.id, filteredNodes, graphNeighborhood],
  );

  const graphColumns = Math.max(
    4,
    Math.min(10, Math.ceil(Math.sqrt(Math.max(visibleGraphNodes.length, 1))))
  );
  const graphCellWidth = 175;
  const graphCellHeight = 105;
  const graphCanvasWidth = Math.max(980, graphColumns * graphCellWidth + 60);
  const graphRows = Math.ceil(visibleGraphNodes.length / graphColumns);
  const graphCanvasHeight = Math.max(430, graphRows * graphCellHeight + 80);
  const graphPositions = useMemo(() => new Map<string, { x: number; y: number }>(
    visibleGraphNodes.map((node, index) => [
      node.id,
      {
        x: 40 + (index % graphColumns) * graphCellWidth,
        y: 45 + Math.floor(index / graphColumns) * graphCellHeight,
      },
    ])
  ), [visibleGraphNodes, graphColumns]);
  const viewportNodeIds = useMemo(
    () => getViewportNodeIds(
      visibleGraphNodes,
      graphPositions,
      { width: graphViewport.width, height: graphViewport.height },
      { x: -graphViewport.left, y: -graphViewport.top },
      graphZoom,
      180,
    ),
    [visibleGraphNodes, graphPositions, graphViewport, graphZoom],
  );
  const renderedGraphNodes = useMemo(
    () => visibleGraphNodes.filter((node) => viewportNodeIds.has(node.id)),
    [visibleGraphNodes, viewportNodeIds],
  );
  const positionedEdges = useMemo(
    () => graphEdges.filter((edge) => graphPositions.has(edge.from) && graphPositions.has(edge.to)),
    [graphEdges, graphPositions],
  );
  const renderedGraphEdges = useMemo(
    () => getViewportEdges(positionedEdges, viewportNodeIds),
    [positionedEdges, viewportNodeIds],
  );
  const outgoingEdgeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const edge of graphEdges) counts.set(edge.from, (counts.get(edge.from) || 0) + 1);
    return counts;
  }, [graphEdges]);
  const displayedNodes = filteredNodes.slice(0, visibleCardLimit);

  useEffect(() => setVisibleCardLimit(60), [filterLayer, currentProject?.id]);

  return (
    <div className="p-6 sm:p-8 max-w-7xl mx-auto space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-zinc-200/70 dark:border-zinc-800">
        <div>
          <div className="flex items-center space-x-2 text-xs text-zinc-500 dark:text-zinc-400 font-mono mb-1.5">
            <span>{isPt ? "MAPA DE TOPOLOGIA" : "TOPOLOGY MAP"}</span>
            <span>·</span>
            <span>{currentProject.name}</span>
            <span>·</span>
            <span>{currentProject.repository}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-zinc-950 dark:text-zinc-50">
            {isPt ? "Grafo de Arquitetura do Produto" : "Product Architecture Graph"}
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1.5">
            {isPt
              ? "Topologia visual mapeando entidades de código real, dependências e relacionamentos de racional. Clique em qualquer nó para inspecionar 'Por quê?'."
              : 'Visual topology mapping real code entities, dependencies, and rationale relationships. Click any node to inspect "Why?".'}
          </p>
        </div>

        {/* Filter controls */}
        {graphNodes.length > 0 && (
          <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 overflow-x-auto">
            {[
              { id: "all", label: isPt ? "Todas as Camadas" : "All Layers" },
              { id: "frontend", label: "Frontend" },
              { id: "backend", label: isPt ? "Backend & Lógica" : "Backend & Logic" },
              { id: "config", label: isPt ? "Configurações" : "Config" },
              { id: "external", label: isPt ? "Dependências" : "Dependencies" },
              { id: "experiments", label: isPt ? "Experimentos" : "Experiments" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterLayer(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterLayer === tab.id
                    ? "bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-xs font-semibold"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}
      </div>


      {graphNodes.length > 0 && (
        <section className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {isPt ? "Segurança das dependências" : "Dependency security"}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {isPt
                    ? "Consulta versões Rust e Java no banco público OSV.dev."
                    : "Checks Rust and Java versions against the public OSV.dev database."}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={runVulnerabilityScan}
              disabled={securityScanning || !graphNodes.some((node: any) => node.type === "dependency" && (node.ecosystem === "rust" || node.ecosystem === "java"))}
              className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs font-medium hover:opacity-90 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
            >
              <RefreshCw className={"w-3.5 h-3.5 " + (securityScanning ? "animate-spin" : "")} />
              {securityScanning
                ? (isPt ? "Consultando OSV.dev..." : "Querying OSV.dev...")
                : (isPt ? "Verificar vulnerabilidades" : "Scan vulnerabilities")}
            </button>
          </div>

          {securityError && (
            <p className="text-xs text-red-600 dark:text-red-400">{securityError}</p>
          )}

          {vulnerabilityScan && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                <span>{vulnerabilityScan.findings.length} {isPt ? "alertas" : "findings"}</span>
                <span>{vulnerabilityScan.scannedDependencies}/{vulnerabilityScan.totalDependencies} {isPt ? "dependências verificadas" : "dependencies scanned"}</span>
                <span>{vulnerabilityScan.scannedVersions} {isPt ? "versões consultadas" : "versions queried"}</span>
                <span>{isPt ? "Última consulta" : "Last scan"}: {new Date(vulnerabilityScan.scannedAt).toLocaleString()}</span>
              </div>

              {vulnerabilityScan.stale && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  {isPt
                    ? "As dependências mudaram desde esta consulta. Execute uma nova verificação."
                    : "Dependencies changed since this scan. Run a new scan."}
                </p>
              )}

              {vulnerabilityScan.truncated && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  {isPt ? "O limite de segurança de 500 dependências foi atingido." : "The 500-dependency safety limit was reached."}
                </p>
              )}

              {vulnerabilityScan.findings.length > 0 ? (
                <div className="space-y-2">
                  {vulnerabilityScan.findings.slice(0, 8).map((finding) => (
                    <div key={finding.dependencyId + "-" + finding.version + "-" + finding.advisoryId} className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={"px-2 py-0.5 rounded-md text-[9px] font-semibold uppercase tracking-wide " + (
                          finding.severity === "critical" || finding.severity === "high"
                            ? "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300"
                            : finding.severity === "medium"
                              ? "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                              : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                        )}>{finding.severity}</span>
                        <span className="text-[10px] font-mono text-zinc-500">{finding.advisoryId}</span>
                        <a href={finding.url} target="_blank" rel="noreferrer" className="text-[10px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 underline underline-offset-2">
                          OSV.dev
                        </a>
                      </div>
                      <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 break-all">
                        {finding.dependencyName}@{finding.version}
                      </p>
                      <p className="text-xs text-zinc-600 dark:text-zinc-300">{finding.summary}</p>
                      {finding.fixedVersions.length > 0 && (
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                          {isPt ? "Versão corrigida:" : "Fixed in:"} {finding.fixedVersions.join(", ")}
                        </p>
                      )}
                    </div>
                  ))}
                  {vulnerabilityScan.findings.length > 8 && (
                    <p className="text-[11px] text-zinc-500">
                      {isPt ? "Mostrando 8 de" : "Showing 8 of"} {vulnerabilityScan.findings.length} {isPt ? "alertas." : "findings."}
                    </p>
                  )}
                </div>
              ) : vulnerabilityScan.scannedDependencies > 0 ? (
                <p className="text-xs text-zinc-600 dark:text-zinc-300">
                  {isPt
                    ? "Nenhuma vulnerabilidade foi encontrada nas versões que puderam ser verificadas."
                    : "No vulnerabilities were found in the versions that could be checked."}
                </p>
              ) : (
                <p className="text-xs text-zinc-600 dark:text-zinc-300">
                  {isPt
                    ? "Nenhuma versão resolvida/fixa disponível para uma consulta confiável. Verifique os lockfiles."
                    : "No resolved/fixed versions are available for a reliable scan. Check the lockfiles."}
                </p>
              )}

              {vulnerabilityScan.skippedDependencies > 0 && (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {vulnerabilityScan.skippedDependencies} {isPt
                    ? "dependências não foram verificadas porque não tinham versão resolvida/fixa."
                    : "dependencies were skipped because no resolved/fixed version was available."}
                </p>
              )}


              {vulnerabilityHistory && (
                <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                        {isPt ? "Histórico de segurança" : "Security history"}
                      </h3>
                      <p className="text-[10px] text-zinc-500 mt-0.5">
                        {vulnerabilityHistory.snapshots.length} {isPt ? "verificações registradas" : "scans recorded"}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-[10px] tabular-nums text-zinc-500">
                      <span>{vulnerabilityHistory.activeFindings.length} {isPt ? "ativos" : "active"}</span>
                      <span>{vulnerabilityHistory.events.filter((event) => event.status === "resolved").length} {isPt ? "resolvidos" : "resolved"}</span>
                    </div>
                  </div>

                  {vulnerabilityHistory.snapshots.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { label: isPt ? "Novos" : "New", value: vulnerabilityHistory.events.filter((event) => event.status === "new").length },
                        { label: isPt ? "Reintroduzidos" : "Reintroduced", value: vulnerabilityHistory.events.filter((event) => event.status === "reintroduced").length },
                        { label: isPt ? "Resolvidos" : "Resolved", value: vulnerabilityHistory.events.filter((event) => event.status === "resolved").length },
                        { label: isPt ? "Não verificados" : "Unverified", value: vulnerabilityHistory.activeFindings.filter((finding) => !vulnerabilityScan?.scannedDependencyIds?.includes(finding.dependencyId)).length },
                      ].map((metric) => (
                        <div key={metric.label} className="rounded-lg bg-zinc-50 dark:bg-zinc-800/50 px-2.5 py-2">
                          <p className="text-[10px] text-zinc-500">{metric.label}</p>
                          <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200 tabular-nums">{metric.value}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {vulnerabilityHistory.events.length > 0 ? (
                    <div className="space-y-1.5">
                      {vulnerabilityHistory.events.slice(-8).reverse().map((event) => {
                        const labels: Record<string, { pt: string; en: string }> = {
                          new: { pt: "Nova", en: "New" },
                          reintroduced: { pt: "Reintroduzida", en: "Reintroduced" },
                          resolved: { pt: "Resolvida", en: "Resolved" },
                          removed: { pt: "Dependência removida", en: "Dependency removed" },
                          unverified: { pt: "Revalidação pendente", en: "Revalidation pending" },
                        };
                        const statusLabel = labels[event.status] || { pt: event.status, en: event.status };
                        const statusClass = event.status === "new" || event.status === "reintroduced"
                          ? "text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30"
                          : event.status === "resolved"
                            ? "text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30"
                            : "text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30";
                        return (
                          <div key={event.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-2">
                            <div className="min-w-0">
                              <p className="text-[11px] font-medium text-zinc-800 dark:text-zinc-200 truncate">
                                {event.dependencyName}@{event.version} · {event.advisoryId}
                              </p>
                              <p className="text-[10px] text-zinc-500 mt-0.5">{new Date(event.observedAt).toLocaleString()}</p>
                            </div>
                            <span className={"self-start sm:self-auto px-2 py-1 rounded-md text-[9px] font-semibold whitespace-nowrap " + statusClass}>
                              {isPt ? statusLabel.pt : statusLabel.en}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[11px] text-zinc-500">
                      {isPt ? "As próximas verificações vão formar a linha do tempo de segurança." : "Future scans will build the security timeline."}
                    </p>
                  )}

                  {vulnerabilityHistory.snapshots.length > 1 && (
                    <div className="space-y-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                        {isPt ? "Verificações recentes" : "Recent scans"}
                      </p>
                      {vulnerabilityHistory.snapshots.slice(-5).reverse().map((snapshot) => (
                        <div key={snapshot.id} className="flex items-center justify-between gap-2 text-[10px] text-zinc-500">
                          <span>{new Date(snapshot.scannedAt).toLocaleString()}</span>
                          <span className="tabular-nums">
                            {snapshot.findingCount} {isPt ? "alertas" : "findings"} · +{snapshot.newCount} / -{snapshot.resolvedCount}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {graphNodes.length === 0 ? (
        <div className="p-12 rounded-3xl border border-zinc-200/70 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 text-center space-y-4 max-w-2xl mx-auto">
          <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center mx-auto text-zinc-500">
            <Layers className="w-6 h-6" />
          </div>
          <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            {isPt ? "Nenhuma topologia mapeada ainda" : "No architecture topology mapped yet"}
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto leading-relaxed">
            {isPt
              ? "Conecte um repositório GitHub para descobrir e mapear automaticamente páginas, componentes de UI, rotas de backend, configurações e pacotes externos sem dados falsos."
              : "Connect a GitHub repository to automatically discover and map pages, UI components, backend routes, configurations, and external packages without synthetic placeholders."}
          </p>
          <button
            type="button"
            onClick={refreshAnalysis}
            disabled={isAnalyzing}
            className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer shadow-xs disabled:opacity-50"
          >
            <Sparkles className={`w-3.5 h-3.5 ${isAnalyzing ? "animate-spin" : ""}`} />
            <span>{isAnalyzing ? (isPt ? "Mapeando Arquitetura..." : "Mapping Architecture...") : (isPt ? "Mapear Topologia Agora" : "Map Architecture Topology")}</span>
          </button>
        </div>
      ) : (
        /* Main interactive area: Graph canvas + inspector */
        <div className="space-y-6">
          <section className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3">
              <div>
                <div className="text-[10px] uppercase tracking-wider font-semibold text-zinc-400 font-mono">
                  {isPt ? "GRAFO DE SOFTWARE AO VIVO" : "LIVE SOFTWARE GRAPH"}
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                  {focusGraph && selectedNode
                    ? isPt
                      ? `Focado em ${selectedNode.label} e vizinhança registrada`
                      : `Focused on ${selectedNode.label} and its recorded neighborhood`
                    : isPt
                      ? `${visibleGraphNodes.length} nós mapeados · ${graphEdges.length} relacionamentos registrados`
                      : `${visibleGraphNodes.length} mapped nodes · ${graphEdges.length} recorded relationships`}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFocusGraph((value) => !value)}
                  disabled={!selectedNode}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[10px] font-medium cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0 ${focusGraph ? "bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100" : "border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300"}`}
                >
                  <Focus className="w-3 h-3" />
                  {focusGraph ? (isPt ? "Grafo completo" : "Full graph") : (isPt ? "Foco" : "Focus")}
                </button>
                <button
                  type="button"
                  onClick={() => setGraphZoom((value) => Math.max(0.55, Number((value - 0.1).toFixed(2))))}
                  className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  title={isPt ? "Diminuir zoom" : "Zoom out"}
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="w-12 text-center text-[10px] font-mono text-zinc-400 tabular-nums">
                  {Math.round(graphZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setGraphZoom((value) => Math.min(1.5, Number((value + 0.1).toFixed(2))))}
                  className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  title={isPt ? "Aumentar zoom" : "Zoom in"}
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div
              ref={graphViewportRef}
              onScroll={measureGraphViewport}
              className="overflow-auto max-h-[650px] bg-zinc-50/40 dark:bg-zinc-950/30 p-4"
            >
              <div
                className="origin-top-left"
                style={{
                  width: graphCanvasWidth * graphZoom,
                  minHeight: graphCanvasHeight * graphZoom,
                }}
              >
                <svg
                  width={graphCanvasWidth * graphZoom}
                  height={graphCanvasHeight * graphZoom}
                  viewBox={`0 0 ${graphCanvasWidth} ${graphCanvasHeight}`}
                  className="overflow-visible"
                >
                  {renderedGraphEdges.map((edge, index) => {
                    const from = graphPositions.get(edge.from);
                    const to = graphPositions.get(edge.to);
                    if (!from || !to) return null;
                    const highlighted = selectedNode
                      ? edge.from === selectedNode.id || edge.to === selectedNode.id
                      : false;
                    return (
                      <line
                        key={`edge_${index}`}
                        x1={from.x}
                        y1={from.y}
                        x2={to.x}
                        y2={to.y}
                        stroke="currentColor"
                        strokeOpacity={highlighted ? 0.65 : 0.14}
                        strokeWidth={highlighted ? 2 : 1}
                      />
                    );
                  })}

                  {renderedGraphNodes.map((node) => {
                    const pos = graphPositions.get(node.id) || { x: 40, y: 45 };
                    const selected = selectedNode?.id === node.id;
                    const connected = selectedNode
                      ? node.id === selectedNode.id || (adjacency.get(selectedNode.id)?.has(node.id) ?? false)
                      : true;
                    return (
                      <g
                        key={`svg_${node.id}`}
                        transform={`translate(${pos.x} ${pos.y})`}
                        onClick={() => {
                          setSelectedNode(node);
                          setImpactResult(null);
                        }}
                        className="cursor-pointer"
                        opacity={connected ? 1 : 0.28}
                      >
                        <circle
                          r={selected ? 16 : 13}
                          className="fill-white dark:fill-zinc-900 stroke-zinc-700 dark:stroke-zinc-300"
                          strokeWidth={selected ? 3 : 1.5}
                        />
                        <circle
                          r="4"
                          className={
                            node.status === "warning"
                              ? "fill-amber-500"
                              : node.status === "updated"
                              ? "fill-sky-500"
                              : "fill-emerald-500"
                          }
                        />
                        <text
                          x="0"
                          y="31"
                          textAnchor="middle"
                          className="fill-zinc-700 dark:fill-zinc-200 text-[9px] font-medium"
                        >
                          {node.label.length > 24 ? `${node.label.slice(0, 23)}…` : node.label}
                        </text>
                        {node.filePath && (
                          <text
                            x="0"
                            y="44"
                            textAnchor="middle"
                            className="fill-zinc-400 text-[7px] font-mono"
                          >
                            {node.filePath.length > 30 ? `${node.filePath.slice(-29)}…` : node.filePath}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left 2 Cols: Visual Nodes Matrix */}
            <div className="lg:col-span-2 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-6 min-h-[480px] flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-zinc-400 font-mono pb-4 border-b border-zinc-100 dark:border-zinc-800">
                <span className="tabular-nums">
                  {isPt ? `NÓS MAPEADOS (${filteredNodes.length})` : `MAPPED NODES (${filteredNodes.length})`}
                </span>
                <span className="flex items-center space-x-1">
                  <Info className="w-3.5 h-3.5" />
                  <span>{isPt ? "Selecione um nó para rastrear decisões" : "Select node to trace decisions"}</span>
                </span>
              </div>

              {/* Grid of Interactive Architecture Nodes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 py-4">
                {displayedNodes.map((node) => {
                  const isSelected = selectedNode?.id === node.id;
                  const outgoingCount = outgoingEdgeCounts.get(node.id) || 0;

                  return (
                    <div
                      key={`card_${node.id}`}
                      onClick={() => {
                        setSelectedNode(node);
                        setImpactResult(null);
                      }}
                      className={`p-4 rounded-xl border transition-all cursor-pointer relative ${
                        isSelected
                          ? "border-zinc-900 dark:border-zinc-100 bg-zinc-50 dark:bg-zinc-800/70 shadow-sm ring-1 ring-zinc-900/10 dark:ring-zinc-100/10"
                          : "border-zinc-200/80 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 bg-white dark:bg-zinc-900/20"
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex items-center space-x-2">
                          <div className="w-7 h-7 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                            {renderNodeIcon(node.type)}
                          </div>
                          <div>
                            <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate max-w-[160px]">
                              {node.label}
                            </h4>
                            <span className="text-[10px] text-zinc-400 font-mono uppercase">
                              {node.category}
                            </span>
                          </div>
                        </div>
                        <StatusBadge
                          label={node.status}
                          variant={
                            node.status === "warning"
                              ? "warning"
                              : node.status === "updated"
                              ? "info"
                              : "success"
                          }
                        />
                      </div>

                      <p className="mt-2 text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-2">
                        {node.description || (isPt ? "Componente real mapeado no repositório." : "Real component mapped from repository.")}
                      </p>

                      {node.filePath && (
                        <p className="mt-1 text-[10px] font-mono text-zinc-400 truncate">
                          {node.filePath}
                        </p>
                      )}

                      <div className="mt-3 pt-2 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between text-[10px] text-zinc-400 font-mono tabular-nums">
                        <span>{node.changesCount} {isPt ? "alterações registradas" : "recorded changes"}</span>
                        {outgoingCount > 0 && <span>{outgoingCount} {isPt ? "conexões" : "connections"}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>

              {visibleCardLimit < filteredNodes.length && (
                <div className="pt-3 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCardLimit((limit) => Math.min(filteredNodes.length, limit + 60))}
                    className="rounded-xl border border-zinc-200 px-4 py-2 text-[11px] font-medium text-zinc-500 transition-colors hover:border-zinc-400 hover:text-zinc-900 dark:border-zinc-700 dark:hover:border-zinc-500 dark:hover:text-zinc-100"
                  >
                    {isPt
                      ? `Carregar mais nós (${Math.min(60, filteredNodes.length - visibleCardLimit)} de ${filteredNodes.length - visibleCardLimit})`
                      : `Load more nodes (${Math.min(60, filteredNodes.length - visibleCardLimit)} of ${filteredNodes.length - visibleCardLimit})`}
                  </button>
                  <p className="mt-2 text-[10px] text-zinc-400">
                    {isPt ? `Exibindo ${displayedNodes.length} de ${filteredNodes.length} nós` : `Showing ${displayedNodes.length} of ${filteredNodes.length} nodes`}
                  </p>
                </div>
              )}

              {/* Graph legend */}
              <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center gap-4 text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                <span className="flex items-center space-x-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                  <span>{isPt ? "Saudável" : "Healthy"}</span>
                </span>
                <span className="flex items-center space-x-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                  <span>{isPt ? "Desvio / Alerta" : "Drift / Warning"}</span>
                </span>
                <span className="flex items-center space-x-1.5">
                  <span className="w-2 h-2 rounded-full bg-sky-500 inline-block" />
                  <span>{isPt ? "Atualizado" : "Updated"}</span>
                </span>
              </div>
            </div>

            {/* Right 1 Col: Selected Node Detail & "Why?" Trigger */}
            <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-6 flex flex-col justify-between space-y-6">
              {selectedNode ? (
                <>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
                      <span className="text-[11px] font-mono text-zinc-400 uppercase">
                        {isPt ? "Inspetor Forense de Nó" : "Forensic Node Inspector"}
                      </span>
                      <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                        {selectedNode.type}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                        {selectedNode.label}
                      </h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                        {selectedNode.description}
                      </p>
                    </div>

                    {selectedNode.type === "dependency" && (selectedNode.securityFindingCount || 0) > 0 && (
                      <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/20 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                            {isPt ? "Alertas de segurança" : "Security findings"}
                          </span>
                          <span className="text-[10px] uppercase font-semibold text-amber-700 dark:text-amber-300">
                            {selectedNode.securityHighestSeverity}
                          </span>
                        </div>
                        {(selectedNode.securityFindings || []).map((finding) => (
                          <div key={finding.advisoryId + "-" + finding.version} className="text-xs space-y-1 border-t border-amber-200/70 dark:border-amber-900/50 pt-2 first:border-0 first:pt-0">
                            <a href={finding.url} target="_blank" rel="noreferrer" className="font-mono text-amber-800 dark:text-amber-200 underline underline-offset-2">
                              {finding.advisoryId}
                            </a>
                            <p className="text-amber-900/90 dark:text-amber-100">{finding.summary}</p>
                            {finding.fixedVersions.length > 0 && (
                              <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                                {isPt ? "Corrigida em:" : "Fixed in:"} {finding.fixedVersions.join(", ")}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Real Code Location Reference */}
                    {selectedNode.filePath && (
                      <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-100 dark:border-zinc-800 text-xs space-y-1">
                        <span className="text-[10px] text-zinc-400 font-mono uppercase block">
                          {isPt ? "Fonte no Repositório" : "Repository Source"}
                        </span>
                        <p className="font-mono text-xs text-zinc-800 dark:text-zinc-200 break-all">
                          {selectedNode.filePath}
                        </p>
                      </div>
                    )}

                    {/* Direct Connections / Graph Relationships */}
                    <div className="space-y-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        {isPt ? "Relações Arquiteturais" : "Architecture Relationships"}
                      </span>
                      <div className="space-y-1.5">
                        {getOutgoingEdges(selectedNode.id).map((edge, idx) => (
                          <div
                            key={idx}
                            className="text-xs p-2 rounded-lg bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2"
                          >
                            <span className="text-zinc-500 font-mono text-[11px]">{edge.label}</span>
                            <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                              {edge.to}
                            </span>
                          </div>
                        ))}

                        {getIncomingEdges(selectedNode.id).map((edge, idx) => (
                          <div
                            key={`in_${idx}`}
                            className="text-xs p-2 rounded-lg bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2"
                          >
                            <span className="text-zinc-500 font-mono text-[11px]">
                              {isPt ? "invocado por" : "invoked by"}
                            </span>
                            <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                              {edge.from}
                            </span>
                          </div>
                        ))}

                        {getOutgoingEdges(selectedNode.id).length === 0 && getIncomingEdges(selectedNode.id).length === 0 && (
                          <p className="text-[11px] text-zinc-400 italic py-1">
                            {isPt
                              ? "Nenhuma dependência direta entre componentes declarada."
                              : "No direct cross-component dependencies declared."}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-100 dark:border-zinc-800 text-xs space-y-1">
                      <span className="text-[11px] text-zinc-400 font-mono block">
                        {isPt ? "Registro de Evolução" : "Evolution Record"}
                      </span>
                      <p className="text-zinc-700 dark:text-zinc-300">
                        Status: {selectedNode.lastModified || (isPt ? "Observado no repositório" : "Observed in repository")}
                      </p>
                    </div>
                  </div>

                  {impactResult && (
                    <div className="mb-4 p-3 rounded-xl bg-sky-50 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-900 text-xs space-y-2">
                      <span className="font-semibold text-sky-900 dark:text-sky-200">
                        {isPt ? "Evidência de impacto" : "Impact evidence"}
                      </span>
                      {impactResult.error ? (
                        <p className="text-sky-800 dark:text-sky-300">{impactResult.error}</p>
                      ) : (
                        <div className="space-y-2 text-sky-800 dark:text-sky-300">
                          <p className="tabular-nums">
                            {impactResult.directDependents?.length || 0}{" "}
                            {isPt ? "dependentes diretos" : "direct dependents"} ·{" "}
                            {impactResult.transitiveDependents?.length || 0}{" "}
                            {isPt ? "dependentes transitivos" : "transitive dependents"}.
                          </p>
                          {Array.isArray(impactResult.transitiveDependents) && impactResult.transitiveDependents.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {impactResult.transitiveDependents.slice(0, 18).map((item: any) => (
                                <span key={item.id} className="px-2 py-1 rounded-md bg-white/70 dark:bg-zinc-900/70 border border-sky-200 dark:border-sky-900 text-[10px] font-mono">
                                  {item.label}
                                </span>
                              ))}
                            </div>
                          )}
                          {Array.isArray(impactResult.evidence) && impactResult.evidence.length > 0 && (
                            <div className="text-[10px] text-sky-700/80 dark:text-sky-300/80">
                              {isPt ? "Evidência:" : "Evidence:"} {impactResult.evidence.slice(0, 3).join(" · ")}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Signature "Why does this exist?" Action Button */}
                  <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
                    <button
                      type="button"
                      onClick={inspectImpact}
                      disabled={impactLoading}
                      className="w-full py-2.5 px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 font-medium text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-all flex items-center justify-center space-x-2 cursor-pointer disabled:opacity-50"
                    >
                      <ArrowRight className="w-4 h-4" />
                      <span>
                        {impactLoading
                          ? (isPt ? "Analisando impacto..." : "Analyzing impact...")
                          : (isPt ? "O que isso afeta?" : "What does this affect?")}
                      </span>
                    </button>
                    <button
                      id="inspect-node-why-btn"
                      type="button"
                      onClick={() => {
                        setAiContext({
                          type: selectedNode.filePath ? "file" : "node",
                          label: selectedNode.filePath || selectedNode.label,
                          path: selectedNode.filePath,
                        });
                        setSelectedNodeForWhy(selectedNode);
                      }}
                      className="w-full py-3 px-4 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-medium text-xs hover:opacity-90 transition-all shadow-xs flex items-center justify-center space-x-2 cursor-pointer active:scale-[0.98]"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>
                        {isPt
                          ? "Por que isso existe? (Inspecionar Racional)"
                          : "Why does this exist? (Inspect Rationale)"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAiContext({
                          type: selectedNode.filePath ? "file" : "node",
                          label: selectedNode.filePath || selectedNode.label,
                          path: selectedNode.filePath,
                        });
                        setIsAskAfterOpen(true);
                      }}
                      className="w-full py-2.5 px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 font-medium text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-all flex items-center justify-center space-x-2 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{isPt ? "Conversar com AFTER sobre este nó" : "Chat with AFTER about this node"}</span>
                    </button>
                    <p className="text-[11px] text-zinc-400 text-center">
                      {isPt
                        ? "Análise de IA fundamentada distinguindo intenção CONHECIDA, INFERIDA e DESCONHECIDA."
                        : "Grounded AI analysis distinguishing KNOWN, INFERRED, and UNKNOWN intent."}
                    </p>
                  </div>
                </>
              ) : (
                <div className="text-center py-12 text-zinc-400 text-xs">
                  {isPt
                    ? "Selecione qualquer nó no grafo para inspecionar seu racional."
                    : "Select any node on the graph to inspect its rationale."}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}