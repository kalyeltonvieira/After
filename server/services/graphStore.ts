import { loadGraphSnapshotLocal, saveGraphSnapshotLocal } from "../localStore.js";

// A failed graph write must fail the analysis job. Silently swallowing storage
// errors made the worker report "completed" while the durable graph was stale.
export async function persistGraphSnapshot(projectId: string, nodes: any[], edges: any[], analysisVersion = "graph-v2") {
  await saveGraphSnapshotLocal(projectId, nodes, edges, analysisVersion);
}

export async function loadPersistedGraph(projectId: string) {
  try {
    return await loadGraphSnapshotLocal(projectId);
  } catch {
    return { nodes: [], edges: [] };
  }
}
