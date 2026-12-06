export type GraphPoint = { x: number; y: number };
export type GraphViewport = { width: number; height: number };

/**
 * Returns only nodes whose card bounds intersect the current viewport.
 * Positions stay in graph coordinates; pan and zoom are applied here so large
 * SVG trees do not need to mount thousands of off-screen elements.
 */
export function getViewportNodeIds<T extends { id: string }>(
  nodes: readonly T[],
  positions: ReadonlyMap<string, GraphPoint>,
  viewport: GraphViewport,
  pan: GraphPoint,
  zoom: number,
  overscanPx = 220,
): Set<string> {
  const scale = Math.max(0.01, zoom);
  const overscan = overscanPx / scale;
  const left = -pan.x / scale - overscan - 90;
  const right = (viewport.width - pan.x) / scale + overscan + 90;
  const top = -pan.y / scale - overscan - 45;
  const bottom = (viewport.height - pan.y) / scale + overscan + 70;
  const visible = new Set<string>();

  for (const node of nodes) {
    const point = positions.get(node.id);
    if (!point) continue;
    if (point.x >= left && point.x <= right && point.y >= top && point.y <= bottom) {
      visible.add(node.id);
    }
  }
  return visible;
}

/** Builds one adjacency index instead of scanning every edge for every node. */
export function buildNodeAdjacency<T extends { from: string; to: string }>(
  edges: readonly T[],
): Map<string, Set<string>> {
  const adjacency = new Map<string, Set<string>>();
  const add = (from: string, to: string) => {
    let neighbors = adjacency.get(from);
    if (!neighbors) {
      neighbors = new Set<string>();
      adjacency.set(from, neighbors);
    }
    neighbors.add(to);
  };

  for (const edge of edges) {
    if (!edge.from || !edge.to) continue;
    add(edge.from, edge.to);
    add(edge.to, edge.from);
  }
  return adjacency;
}

/** Keeps only edges with both endpoints in the virtualized node window. */
export function getViewportEdges<T extends { from: string; to: string }>(
  edges: readonly T[],
  visibleNodeIds: ReadonlySet<string>,
): T[] {
  return edges.filter((edge) => visibleNodeIds.has(edge.from) && visibleNodeIds.has(edge.to));
}
