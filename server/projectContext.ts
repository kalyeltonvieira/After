import { findProjectByIdOrRepo } from "./localStore.js";
import { loadPersistedGraph } from "./services/graphStore.js";

export async function loadProjectContext(
  projectId: string,
  uid: string
): Promise<{
  project: Record<string, any> & { id: string };
  timeline: any[];
  insights: any[];
  experiments: any[];
  memoryEntries: any[];
  graphNodes: any[];
  graphEdges: any[];
} | null> {
  const project = await findProjectByIdOrRepo(projectId);

  if (!project) {
    console.warn(`loadProjectContext: Project ${projectId} not found.`);
    return null;
  }

  if (project.ownerId && project.ownerId !== uid) {
    console.warn(`loadProjectContext: Project ownership mismatch. Owner: ${project.ownerId}, Current: ${uid}`);
    return null;
  }

  const resolvedId = String(project.id || projectId);
  const timeline: any[] = Array.isArray(project.events) ? project.events : [];
  const insights: any[] = Array.isArray(project.insights) ? project.insights : [];
  const experiments: any[] = Array.isArray(project.experiments) ? project.experiments : [];
  const memoryEntries: any[] = Array.isArray(project.memoryEntries) ? project.memoryEntries : [];
  let graphNodes: any[] = Array.isArray(project.graphNodes) ? project.graphNodes : [];
  let graphEdges: any[] = Array.isArray(project.graphEdges) ? project.graphEdges : [];

  if (graphNodes.length === 0) {
    try {
      const persisted = await loadPersistedGraph(resolvedId);
      if (persisted.nodes?.length) {
        graphNodes = persisted.nodes;
        graphEdges = persisted.edges;
      }
    } catch {
      // Non-blocking fallback
    }
  }

  return {
    project: { ...project, id: resolvedId },
    timeline,
    insights,
    experiments,
    memoryEntries,
    graphNodes,
    graphEdges,
  };
}