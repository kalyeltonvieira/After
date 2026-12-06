import { loadGraphSnapshotLocal, saveGraphSnapshotLocal } from "../localStore.js";

export async function persistGraphSnapshot(projectId: string, nodes: any[], edges: any[], analysisVersion = "graph-v2") {
  try {
    await saveGraphSnapshotLocal(projectId, nodes, edges, analysisVersion);
  } catch {
    // Non-blocking fallback
  }
}

export async function loadPersistedGraph(projectId: string) {
  try {
    return await loadGraphSnapshotLocal(projectId);
  } catch {
    return { nodes: [], edges: [] };
  }
}
