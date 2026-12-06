import { authenticatedHeaders } from "../lib/api";
import { buildCommitMemoryEntries, sanitizeProjectData } from "../lib/projectMemory";
import React, { createContext, useContext, useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import {
  Project,
  ProjectEvent,
  ProjectInsight,
  ProjectExperiment,
  GraphNode,
  GraphEdge,
  SoftwareMemoryEntry,
  AnalysisJob,
} from "../types";

interface ProjectContextType {
  projects: Project[];
  currentProject: Project | null;
  setCurrentProject: (project: Project | null) => void;
  events: ProjectEvent[];
  insights: ProjectInsight[];
  experiments: ProjectExperiment[];
  graphNodes: GraphNode[];
  graphEdges: GraphEdge[];
  memoryEntries: SoftwareMemoryEntry[];
  analysisJobs: AnalysisJob[];
  loadingProjects: boolean;
  createProject: (data: {
    name: string;
    description: string;
    repository: string;
    branch: string;
    framework: string;
    language: string;
  }) => Promise<Project>;
  connectRepository: (data: {
    repository: string;
    branch?: string;
  }) => Promise<Project>;
  updateCurrentProject: (data: Partial<Project>) => Promise<void>;
  deleteCurrentProject: () => Promise<void>;
  addEvent: (eventData: Omit<ProjectEvent, "id" | "projectId">) => Promise<void>;
  addInsight: (insightData: Omit<ProjectInsight, "id" | "projectId" | "createdAt">) => Promise<void>;
  addExperiment: (experimentData: Omit<ProjectExperiment, "id" | "projectId" | "createdAt" | "status">) => Promise<void>;
  updateExperimentStatus: (id: string, status: ProjectExperiment["status"]) => Promise<void>;
  selectedNodeForWhy: GraphNode | null;
  setSelectedNodeForWhy: (node: GraphNode | null) => void;
  isAskAfterOpen: boolean;
  setIsAskAfterOpen: (open: boolean) => void;
  aiContext: {
    type: "repository" | "file" | "node";
    label: string;
    path?: string;
    content?: string;
  } | null;
  setAiContext: (context: {
    type: "repository" | "file" | "node";
    label: string;
    path?: string;
    content?: string;
  } | null) => void;
  refreshAnalysis: () => Promise<void>;
  isAnalyzing: boolean;
  scanStage: ScanStage;
}

export type ScanStage =
  | "idle"
  | "repository"
  | "architecture"
  | "dependencies"
  | "history"
  | "insights"
  | "completed";

const ProjectContext = createContext<ProjectContextType | undefined>(undefined);

export function ProjectProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [currentProject, setCurrentProject] = useState<Project | null>(null);
  const [events, setEvents] = useState<ProjectEvent[]>([]);
  const [insights, setInsights] = useState<ProjectInsight[]>([]);
  const [experiments, setExperiments] = useState<ProjectExperiment[]>([]);
  const [graphNodes, setGraphNodes] = useState<GraphNode[]>([]);
  const [graphEdges, setGraphEdges] = useState<GraphEdge[]>([]);
  const [memoryEntries, setMemoryEntries] = useState<SoftwareMemoryEntry[]>([]);
  const [analysisJobs, setAnalysisJobs] = useState<AnalysisJob[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [selectedNodeForWhy, setSelectedNodeForWhy] = useState<GraphNode | null>(null);
  const [isAskAfterOpen, setIsAskAfterOpen] = useState(false);
  const [aiContext, setAiContext] = useState<ProjectContextType["aiContext"]>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [scanStage, setScanStage] = useState<ScanStage>("idle");

  // 1. Load User's Projects from authenticated backend API
  useEffect(() => {
    if (!user?.uid) {
      setProjects([]);
      setCurrentProject(null);
      setEvents([]);
      setInsights([]);
      setExperiments([]);
      setGraphNodes([]);
      setGraphEdges([]);
      setMemoryEntries([]);
      setAnalysisJobs([]);
      setAiContext(null);
      setLoadingProjects(false);
      return;
    }

    let cancelled = false;
    const cacheKey = `after.cached_projects.${user.uid}`;

    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setProjects(parsed);
          setCurrentProject((prev) => prev || parsed[0]);
        }
      }
    } catch {}

    const loadProjects = async () => {
      try {
        const res = await fetch("/api/projects", {
          credentials: "include",
          headers: await authenticatedHeaders(),
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          console.warn("Could not load projects from /api/projects:", errBody?.error || res.status);
          return;
        }
        const data = await res.json();
        const list: Project[] = Array.isArray(data.projects) ? data.projects : [];
        list.sort(
          (a, b) =>
            new Date(b.updatedAt || b.createdAt).getTime() -
            new Date(a.updatedAt || a.createdAt).getTime()
        );

        if (cancelled) return;

        try {
          localStorage.setItem(cacheKey, JSON.stringify(list));
        } catch {}

        setProjects(list);
        setCurrentProject((prev) => {
          if (!prev && list.length > 0) return list[0];
          if (prev) {
            const updated = list.find((p) => p.id === prev.id);
            return updated || (list.length > 0 ? list[0] : null);
          }
          return null;
        });
      } catch (err: any) {
        console.warn("Failed to fetch /api/projects:", err?.message || err);
      } finally {
        if (!cancelled) setLoadingProjects(false);
      }
    };

    void loadProjects();

    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  // 2. Hydrate analysis state from the project record itself.
  useEffect(() => {
    if (!user || !currentProject || currentProject.ownerId !== user.uid) {
      setEvents([]);
      setInsights([]);
      setExperiments([]);
      setMemoryEntries([]);
      setGraphNodes([]);
      setGraphEdges([]);
      return;
    }

    setEvents(currentProject.events || []);
    setInsights(currentProject.insights || []);
    setExperiments(currentProject.experiments || []);
    setMemoryEntries(currentProject.memoryEntries || []);
    setGraphNodes(currentProject.graphNodes || []);
    setGraphEdges(currentProject.graphEdges || []);
  }, [user, currentProject]);

  // 2.5. Poll persistent analysis jobs so UI reflects real backend state.
  useEffect(() => {
    if (!user || !currentProject || currentProject.ownerId !== user.uid) {
      setAnalysisJobs([]);
      return;
    }
    let cancelled = false;
    const loadJobs = async () => {
      try {
        const response = await fetch(`/api/projects/analysis-jobs/latest?projectId=${encodeURIComponent(currentProject.id)}`, {
          credentials: "include",
          headers: await authenticatedHeaders(),
        });
        const body = await response.json().catch(() => ({}));
        if (!cancelled && response.ok && Array.isArray(body.jobs)) setAnalysisJobs(body.jobs as AnalysisJob[]);
      } catch {
        if (!cancelled) setAnalysisJobs([]);
      }
    };
    void loadJobs();
    const timer = window.setInterval(() => void loadJobs(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user, currentProject?.id, currentProject?.ownerId]);

  // Reset contextual drawers/modals when active project switches
  useEffect(() => {
    setSelectedNodeForWhy(null);
    setAiContext(null);
  }, [currentProject?.id]);

  // 3. Assemble graph nodes and edges strictly from real project definition & experiments
  useEffect(() => {
    if (!currentProject) {
      setGraphNodes([]);
      setGraphEdges([]);
      setMemoryEntries([]);
      setAiContext(null);
      return;
    }

    const rawNodes: GraphNode[] = [...(currentProject.graphNodes || [])];
    const rawEdges: GraphEdge[] = [...(currentProject.graphEdges || [])];

    // Deduplicate nodes by unique id
    const nodeMap = new Map<string, GraphNode>();
    for (const node of rawNodes) {
      if (node && node.id) {
        nodeMap.set(node.id, node);
      }
    }

    // Append dynamic experiment nodes if any exist
    experiments.forEach((exp) => {
      const expNodeId = `exp_${exp.id}`;
      if (!nodeMap.has(expNodeId)) {
        nodeMap.set(expNodeId, {
          id: expNodeId,
          label: exp.title,
          type: "experiment",
          category: "growth",
          status: exp.status === "running" ? "running" : "monitored",
          changesCount: 1,
          description: `Hypothesis: ${exp.hypothesis}`,
          lastModified: exp.createdAt,
        });
      }
    });

    // Deduplicate edges by from_to_label
    const edgeMap = new Map<string, GraphEdge>();
    for (const edge of rawEdges) {
      if (edge && edge.from && edge.to) {
        const edgeKey = `${edge.from}_${edge.to}_${edge.label || "link"}`;
        edgeMap.set(edgeKey, edge);
      }
    }

    setGraphNodes(Array.from(nodeMap.values()));
    setGraphEdges(Array.from(edgeMap.values()));
  }, [currentProject, experiments]);

  // Connect a Real Repository Flow
  const connectRepository = async ({
    repository,
    branch,
  }: {
    repository: string;
    branch?: string;
  }): Promise<Project> => {
    if (!user) throw new Error("Must be signed in to connect a repository");

    const normalizedRepository = repository.trim();
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(normalizedRepository)) {
      throw new Error("Invalid repository. Use the format owner/repository.");
    }

    setIsAnalyzing(true);
    const projectId = `proj_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    try {

      const res = await fetch("/api/projects/analyze-repository", {
        method: "POST",
        credentials: "include",
        headers: await authenticatedHeaders({}, true),
        body: JSON.stringify({
          repository: normalizedRepository,
          ...(branch?.trim() ? { branch: branch.trim() } : {}),
          projectId,
        }),
      });

      const responseText = await res.text();
      let data: any;
      try {
        data = responseText ? JSON.parse(responseText) : {};
      } catch {
        throw new Error(
          `Repository analysis returned an invalid response (${res.status}). Verify GitHub authorization and repository permissions.`
        );
      }
      if (!res.ok) {
        throw new Error(data?.error || `Failed to analyze repository (${res.status})`);
      }

      if (!data?.project || typeof data.project !== "object") {
        throw new Error("Repository analysis did not return valid project metadata.");
      }
      const repositoryName = String(data.project.repository || normalizedRepository).trim();
      const projectName = String(data.project.name || normalizedRepository.split("/").pop() || "").trim();
      const defaultBranch = String(data.project.defaultBranch || branch || "main").trim();
      const selectedBranch = String(data.project.branch || branch || defaultBranch).trim();
      if (!projectName || !repositoryName || !selectedBranch) {
        throw new Error("Repository analysis omitted required project identity or branch information.");
      }

      const rawEvents = Array.isArray(data.events) ? data.events : [];
      const nextEvents: ProjectEvent[] = rawEvents
        .filter((ev: any) => ev && typeof ev === "object" && typeof ev.id === "string" && typeof ev.event === "string")
        .map((ev: any) => ({
          ...ev,
          projectId,
          actor: typeof ev.actor === "string" ? ev.actor : "Unknown",
          timestamp: typeof ev.timestamp === "string" ? ev.timestamp : now,
          affectedComponents: Array.isArray(ev.affectedComponents) ? ev.affectedComponents.filter((v: unknown) => typeof v === "string") : [],
          reason: typeof ev.reason === "string" ? ev.reason : ev.event,
        }));

      const rawInsights = Array.isArray(data.insights) ? data.insights : [];
      const nextInsights: ProjectInsight[] = rawInsights
        .filter((ins: any) => ins && typeof ins === "object" && typeof ins.id === "string" && typeof ins.title === "string")
        .map((ins: any) => ({
          ...ins,
          projectId,
          description: typeof ins.description === "string" ? ins.description : "",
          evidence: typeof ins.evidence === "string" ? ins.evidence : "",
          affectedComponents: Array.isArray(ins.affectedComponents) ? ins.affectedComponents : [],
          createdAt: typeof ins.createdAt === "string" ? ins.createdAt : now,
        }));

      const nextMemoryEntries: SoftwareMemoryEntry[] = (Array.isArray(data.memoryEntries) ? data.memoryEntries : [])
        .filter((entry: any) => entry && typeof entry === "object")
        .map((entry: any, index: number) => {
          const source = entry.source && typeof entry.source === "object" ? entry.source : undefined;
          return {
            ...entry,
            id: typeof entry.id === "string" && entry.id ? entry.id : `memory_${index}`,
            projectId,
            type: ["commit", "pull_request", "issue", "release", "decision", "dependency", "insight"].includes(entry.type)
              ? entry.type
              : "insight",
            title: typeof entry.title === "string" ? entry.title : "Untitled observation",
            summary: typeof entry.summary === "string" ? entry.summary : "",
            status: entry.status === "INFERRED" || entry.status === "UNKNOWN" ? entry.status : "KNOWN",
            evidence: Array.isArray(entry.evidence) ? entry.evidence.filter((v: unknown) => typeof v === "string") : [],
            ...(source ? {
              source: {
                ...(typeof source.kind === "string" ? { kind: source.kind } : {}),
                ...(typeof source.id === "string" && source.id ? { id: source.id } : {}),
                ...(typeof source.url === "string" && source.url ? { url: source.url } : {}),
              },
            } : {}),
            createdAt: typeof entry.createdAt === "string" ? entry.createdAt : now,
            observedAt: typeof entry.observedAt === "string" ? entry.observedAt : now,
          } as SoftwareMemoryEntry;
        });

      // Only real commit events with a concrete SHA may create commit memories.
      nextMemoryEntries.push(
        ...buildCommitMemoryEntries(nextEvents, projectId, nextMemoryEntries, now)
      );

      for (const ins of nextInsights) {
        if (!ins.id || !ins.title) continue;
        const memoryId = `insight_${ins.id}`;
        if (nextMemoryEntries.some((entry) => entry.id === memoryId)) continue;
        nextMemoryEntries.push({
          id: memoryId,
          projectId,
          type: "insight",
          title: ins.title,
          summary: ins.description,
          status: "KNOWN",
          evidence: [ins.evidence, ...(ins.affectedFiles || [])].filter((value): value is string => typeof value === "string" && Boolean(value)),
          source: { kind: "after_analysis", id: ins.id },
          relatedFiles: ins.affectedFiles || [],
          relatedNodes: ins.affectedComponents || [],
          createdAt: ins.createdAt || now,
          observedAt: now,
        });
      }

      const dependencyNodes = (Array.isArray(data.graphNodes) ? data.graphNodes : [])
        .filter((node: any) => node && node.type === "dependency" && typeof node.id === "string" && typeof node.label === "string");
      for (const dependency of dependencyNodes) {
        const memoryId = `dependency_${dependency.id.replace(/[^A-Za-z0-9_-]/g, "")}`;
        if (nextMemoryEntries.some((entry) => entry.id === memoryId)) continue;
        nextMemoryEntries.push({
          id: memoryId,
          projectId,
          type: "dependency",
          title: dependency.label,
          summary: typeof dependency.description === "string"
            ? dependency.description
            : `Dependency declared in ${dependency.filePath || "repository metadata"}.`,
          status: "KNOWN",
          evidence: [typeof dependency.filePath === "string" ? dependency.filePath : "Repository dependency metadata"],
          source: {
            kind: "repository_dependency",
            id: typeof dependency.dependency === "string" ? dependency.dependency : dependency.id,
          },
          relatedFiles: typeof dependency.filePath === "string" ? [dependency.filePath] : [],
          relatedNodes: [dependency.id],
          createdAt: now,
          observedAt: now,
        });
      }

      const graphNodes = Array.isArray(data.graphNodes) ? data.graphNodes : [];
      const graphEdges = Array.isArray(data.graphEdges) ? data.graphEdges : [];
      const newProject: Project = {
        id: projectId,
        ownerId: user.uid,
        name: projectName,
        description: typeof data.project.description === "string" ? data.project.description : "",
        repository: repositoryName,
        branch: selectedBranch,
        defaultBranch,
        framework: typeof data.project.framework === "string" ? data.project.framework : "Unknown",
        language: typeof data.project.language === "string" ? data.project.language : "Unknown",
        ...(Number.isFinite(data.project.stars) ? { stars: Number(data.project.stars) } : {}),
        ...(Number.isFinite(data.project.openIssues) ? { openIssues: Number(data.project.openIssues) } : {}),
        ...(Number.isFinite(data.project.linesOfCode) ? { linesOfCode: Number(data.project.linesOfCode) } : {}),
        ...(Number.isFinite(data.project.totalCommits) ? { totalCommits: Number(data.project.totalCommits) } : {}),
        ...(Number.isFinite(data.project.activeContributors) ? { activeContributors: Number(data.project.activeContributors) } : {}),
        ...(Number.isFinite(data.project.fileCount) ? { fileCount: Number(data.project.fileCount) } : {}),
        ...(data.project.languages && typeof data.project.languages === "object" ? { languages: data.project.languages } : {}),
        githubConnected: true,
        telemetryConnected: false,
        webhookConfigured: Boolean(data.project.webhookConfigured),
        watchTargets: [],
        notifications: [],
        analysisJobs: [],
        graphNodes,
        graphEdges,
        events: nextEvents,
        insights: nextInsights,
        experiments: [],
        memoryEntries: nextMemoryEntries,
        analysisStatus: "completed",
        createdAt: now,
        updatedAt: now,
      };

      // Sync enriched memoryEntries to server project record
      try {
        await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
          method: "PATCH",
          credentials: "include",
          headers: await authenticatedHeaders(),
          body: JSON.stringify(sanitizeProjectData({
            memoryEntries: nextMemoryEntries,
            events: nextEvents,
            insights: nextInsights,
          })),
        });
      } catch {}

      // Persist in localStorage so project survives reload
      try {
        const cachedStr = localStorage.getItem(`after.cached_projects.${user.uid}`);
        const cached = cachedStr ? JSON.parse(cachedStr) : [];
        const existingIdx = cached.findIndex((p: Project) => p.id === newProject.id);
        if (existingIdx >= 0) {
          cached[existingIdx] = newProject;
        } else {
          cached.unshift(newProject);
        }
        localStorage.setItem(`after.cached_projects.${user.uid}`, JSON.stringify(cached));
      } catch {}

      setProjects((prev) => [newProject, ...prev.filter((p) => p.id !== newProject.id)]);
      setEvents(nextEvents);
      setInsights(nextInsights);
      setExperiments([]);
      setMemoryEntries(nextMemoryEntries);
      setCurrentProject(newProject);
      setLoadingProjects(false);
      return newProject;
    } catch (err: any) {
      console.error("Connect repository error:", err);
      throw err;
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Create clean project manually (or connect if repo provided)
  const createProject = async ({
    name,
    description,
    repository,
    branch,
    framework,
    language,
  }: {
    name: string;
    description: string;
    repository: string;
    branch: string;
    framework: string;
    language: string;
  }): Promise<Project> => {
    if (!user) throw new Error("Must be signed in to create a project");

    // A repository identifier is an explicit request for a real connection.
    // Never silently downgrade a failed analysis into a fake/empty connected project.
    if (repository && repository.includes("/")) {
      return await connectRepository({ repository, branch });
    }

    const projectId = `proj_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    const newProject: Project = {
      id: projectId,
      ownerId: user.uid,
      name: name.trim(),
      description: description.trim(),
      repository: repository.trim() || "unconnected",
      branch: branch.trim() || "unselected",
      framework: framework.trim() || "Standard",
      language: language.trim() || "TypeScript",
      createdAt: now,
      updatedAt: now,
      githubConnected: false,
      telemetryConnected: false,
      graphNodes: [],
      graphEdges: [],
    };

    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        credentials: "include",
        headers: await authenticatedHeaders(),
        body: JSON.stringify(sanitizeProjectData(newProject)),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.error || `Failed to create project (${res.status})`);
      }

      try {
        const cachedStr = localStorage.getItem(`after.cached_projects.${user.uid}`);
        const cached = cachedStr ? JSON.parse(cachedStr) : [];
        cached.unshift(newProject);
        localStorage.setItem(`after.cached_projects.${user.uid}`, JSON.stringify(cached));
      } catch {}

      setProjects((prev) => [newProject, ...prev.filter((p) => p.id !== newProject.id)]);
      setCurrentProject(newProject);
      return newProject;
    } catch (error) {
      console.error("Failed to create project:", error);
      throw error;
    }
  };

  // Update current project
  const updateCurrentProject = async (data: Partial<Project>) => {
    if (!user || !currentProject) return;
    const projectId = currentProject.id;
    const now = new Date().toISOString();
    const updated = { ...data, updatedAt: now };

    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
      method: "PATCH",
      credentials: "include",
      headers: await authenticatedHeaders(),
      body: JSON.stringify(sanitizeProjectData(updated)),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody?.error || `Failed to update project (${res.status})`);
    }

    setCurrentProject((prev) => (prev && prev.id === projectId ? { ...prev, ...updated } : prev));
    setProjects((prev) => prev.map((p) => (p.id === projectId ? { ...p, ...updated } : p)));

    try {
      const cachedStr = localStorage.getItem(`after.cached_projects.${user.uid}`);
      if (cachedStr) {
        const cached = JSON.parse(cachedStr);
        const idx = cached.findIndex((p: Project) => p.id === projectId);
        if (idx >= 0) {
          cached[idx] = { ...cached[idx], ...updated };
          localStorage.setItem(`after.cached_projects.${user.uid}`, JSON.stringify(cached));
        }
      }
    } catch {}
  };

  // Delete current project
  const deleteCurrentProject = async () => {
    if (!user || !currentProject) return;
    const projectId = currentProject.id;

    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
      method: "DELETE",
      credentials: "include",
      headers: await authenticatedHeaders(),
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody?.error || `Failed to delete project (${res.status})`);
    }

    setCurrentProject(null);
    setProjects((prev) => prev.filter((p) => p.id !== projectId));

    try {
      const cachedStr = localStorage.getItem(`after.cached_projects.${user.uid}`);
      if (cachedStr) {
        const cached = JSON.parse(cachedStr).filter((p: Project) => p.id !== projectId);
        localStorage.setItem(`after.cached_projects.${user.uid}`, JSON.stringify(cached));
      }
    } catch {}
  };

  // Add event
  const addEvent = async (eventData: Omit<ProjectEvent, "id" | "projectId">) => {
    if (!currentProject || !user) return;
    const evId = `ev_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const fullEvent: ProjectEvent = {
      ...eventData,
      id: evId,
      projectId: currentProject.id,
      ownerId: user.uid,
    } as any;
    const nextEvents = [fullEvent, ...(currentProject.events || [])];
    await updateCurrentProject({ events: nextEvents });
    setEvents(nextEvents);
  };

  // Add insight
  const addInsight = async (
    insightData: Omit<ProjectInsight, "id" | "projectId" | "createdAt">
  ) => {
    if (!currentProject || !user) return;
    const insId = `ins_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const fullInsight: ProjectInsight = {
      ...insightData,
      id: insId,
      projectId: currentProject.id,
      createdAt: new Date().toISOString(),
      ownerId: user.uid,
    } as any;
    const nextInsights = [fullInsight, ...(currentProject.insights || [])];
    await updateCurrentProject({ insights: nextInsights });
    setInsights(nextInsights);
  };

  // Add experiment
  const addExperiment = async (
    experimentData: Omit<ProjectExperiment, "id" | "projectId" | "createdAt" | "status">
  ) => {
    if (!currentProject || !user) return;
    const expId = `exp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const fullExp: ProjectExperiment = {
      ...experimentData,
      id: expId,
      projectId: currentProject.id,
      status: "draft",
      createdAt: new Date().toISOString(),
      ownerId: user.uid,
    } as any;
    const nextExperiments = [fullExp, ...(currentProject.experiments || [])];
    await updateCurrentProject({ experiments: nextExperiments });
    setExperiments(nextExperiments);
  };

  // Update experiment status
  const updateExperimentStatus = async (id: string, status: ProjectExperiment["status"]) => {
    if (!currentProject || !user) return;
    const nextExperiments = (currentProject.experiments || []).map((experiment) =>
      experiment.id === id ? { ...experiment, status, updatedAt: new Date().toISOString() } : experiment
    );
    await updateCurrentProject({ experiments: nextExperiments });
    setExperiments(nextExperiments);
  };

  // Re-run repository analysis & forensic AI scan atomically
  const refreshAnalysis = async () => {
    if (!currentProject || !user) return;
    setIsAnalyzing(true);
    setScanStage("repository");
    const now = new Date().toISOString();

    try {
      const batchUpdate: Partial<Project> = {};
      const collectedInsights: ProjectInsight[] = [];

      if (currentProject.repository && currentProject.repository.includes("/")) {
        const res = await fetch("/api/projects/analyze-repository", {
          method: "POST",
          credentials: "include",
          headers: await authenticatedHeaders({}, true),
          body: JSON.stringify({
            projectId: currentProject.id,
            repository: currentProject.repository,
            branch: currentProject.branch,
          }),
        });

        const text = await res.text();
        let data: any;
        try {
          data = text ? JSON.parse(text) : {};
        } catch {
          throw new Error(
            `Repository analysis returned non-JSON response (${res.status}).`
          );
        }

        if (!res.ok) {
          throw new Error(
            data?.error || `Repository analysis failed (${res.status}).`
          );
        }
        setScanStage("architecture");

        if (Array.isArray(data.graphNodes) && data.graphNodes.length > 0) {
          batchUpdate.graphNodes = data.graphNodes;
          batchUpdate.graphEdges = Array.isArray(data.graphEdges) ? data.graphEdges : [];
        }
        if (data.project && typeof data.project === "object") {
          batchUpdate.framework = data.project.framework;
          batchUpdate.language = data.project.language;
          batchUpdate.stars = data.project.stars;
          batchUpdate.openIssues = data.project.openIssues;
          if (Number.isFinite(data.project.linesOfCode)) batchUpdate.linesOfCode = Number(data.project.linesOfCode);
          if (Number.isFinite(data.project.totalCommits)) batchUpdate.totalCommits = Number(data.project.totalCommits);
          if (Number.isFinite(data.project.activeContributors)) batchUpdate.activeContributors = Number(data.project.activeContributors);
          if (Number.isFinite(data.project.fileCount)) batchUpdate.fileCount = Number(data.project.fileCount);
          if (data.project.languages && typeof data.project.languages === "object") {
            batchUpdate.languages = data.project.languages;
          }
        }

        const repoEvents: ProjectEvent[] = (Array.isArray(data.events) ? data.events : [])
          .filter((ev: any) => ev && typeof ev === "object" && typeof ev.id === "string" && typeof ev.event === "string")
          .map((ev: any) => ({
            ...ev,
            projectId: currentProject.id,
            actor: typeof ev.actor === "string" ? ev.actor : "Unknown",
            timestamp: typeof ev.timestamp === "string" ? ev.timestamp : now,
            affectedComponents: Array.isArray(ev.affectedComponents) ? ev.affectedComponents.filter((v: unknown) => typeof v === "string") : [],
            reason: typeof ev.reason === "string" ? ev.reason : ev.event,
          }));
        if (repoEvents.length > 0) {
          batchUpdate.events = repoEvents;
        }

        const repoMemories: SoftwareMemoryEntry[] = (Array.isArray(data.memoryEntries) ? data.memoryEntries : [])
          .filter((entry: any) => entry && typeof entry === "object")
          .map((entry: any, idx: number) => ({
            ...entry,
            id: typeof entry.id === "string" && entry.id ? entry.id : `memory_${idx}`,
            projectId: currentProject.id,
            type: ["commit", "pull_request", "issue", "release", "decision", "dependency", "insight"].includes(entry.type)
              ? entry.type
              : "insight",
            title: typeof entry.title === "string" ? entry.title : "Untitled observation",
            summary: typeof entry.summary === "string" ? entry.summary : "",
            status: entry.status === "INFERRED" || entry.status === "UNKNOWN" ? entry.status : "KNOWN",
            evidence: Array.isArray(entry.evidence) ? entry.evidence.filter((v: unknown) => typeof v === "string") : [],
            createdAt: typeof entry.createdAt === "string" ? entry.createdAt : now,
            observedAt: typeof entry.observedAt === "string" ? entry.observedAt : now,
          }));

        if (repoEvents.length > 0) {
          repoMemories.push(...buildCommitMemoryEntries(repoEvents, currentProject.id, repoMemories, now));
        }
        if (repoMemories.length > 0) {
          batchUpdate.memoryEntries = repoMemories;
        }

        for (const ins of Array.isArray(data.insights) ? data.insights : []) {
          if (ins && typeof ins.title === "string") {
            collectedInsights.push({
              ...ins,
              id: typeof ins.id === "string" && ins.id ? ins.id : `ins_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              projectId: currentProject.id,
              createdAt: typeof ins.createdAt === "string" ? ins.createdAt : now,
              ownerId: user.uid,
            });
          }
        }
      }

      setScanStage("insights");
      const aiRes = await fetch("/api/gemini/analyze-insights", {
        method: "POST",
        credentials: "include",
        headers: await authenticatedHeaders(),
        body: JSON.stringify({
          projectId: currentProject.id,
        }),
      });

      if (!aiRes.ok) {
        const errorBody = await aiRes.json().catch(() => ({}));
        throw new Error(
          errorBody.error || `Insight analysis failed (${aiRes.status}).`
        );
      }

      const aiData = await aiRes.json();
      for (const ins of Array.isArray(aiData.insights) ? aiData.insights : []) {
        if (ins && typeof ins.title === "string") {
          collectedInsights.push({
            ...ins,
            id: typeof ins.id === "string" && ins.id ? ins.id : `ins_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            projectId: currentProject.id,
            createdAt: typeof ins.createdAt === "string" ? ins.createdAt : now,
            ownerId: user.uid,
          });
        }
      }

      // Deduplicate newly gathered insights with existing insights by normalized title / id
      const existingInsights = Array.isArray(currentProject.insights) ? currentProject.insights : [];
      const seenKeys = new Set<string>();
      const mergedInsights: ProjectInsight[] = [];

      for (const ins of [...collectedInsights, ...existingInsights]) {
        const titleKey = String(ins.title || "").trim().toLowerCase();
        const key = titleKey || String(ins.id || "");
        if (!key || seenKeys.has(key)) continue;
        seenKeys.add(key);
        mergedInsights.push(ins);
      }
      batchUpdate.insights = mergedInsights;
      batchUpdate.analysisStatus = "completed";

      await updateCurrentProject(batchUpdate);

      if (batchUpdate.graphNodes) setGraphNodes(batchUpdate.graphNodes);
      if (batchUpdate.graphEdges) setGraphEdges(batchUpdate.graphEdges);
      if (batchUpdate.events) setEvents(batchUpdate.events);
      if (batchUpdate.memoryEntries) setMemoryEntries(batchUpdate.memoryEntries);
      if (batchUpdate.insights) setInsights(batchUpdate.insights);

      setScanStage("completed");
      setTimeout(() => setScanStage("idle"), 1000);
    } catch (error) {
      console.error("Failed to refresh analysis:", error);
      setScanStage("idle");
      throw error;
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <ProjectContext.Provider
      value={{
        projects,
        currentProject,
        setCurrentProject,
        events,
        insights,
        experiments,
        graphNodes,
        graphEdges,
        memoryEntries,
        analysisJobs,
        loadingProjects,
        createProject,
        connectRepository,
        updateCurrentProject,
        deleteCurrentProject,
        addEvent,
        addInsight,
        addExperiment,
        updateExperimentStatus,
        selectedNodeForWhy,
        setSelectedNodeForWhy,
        isAskAfterOpen,
        setIsAskAfterOpen,
        aiContext,
        setAiContext,
        refreshAnalysis,
        isAnalyzing,
        scanStage,
      }}
    >
      {children}
    </ProjectContext.Provider>
  );
}

export function useProject() {
  const context = useContext(ProjectContext);
  if (!context) {
    throw new Error("useProject must be used within ProjectProvider");
  }
  return context;
}
