import assert from "node:assert/strict";
import test from "node:test";
import {
  buildNodeAdjacency,
  getViewportEdges,
  getViewportNodeIds,
} from "../src/lib/graphRendering.js";

test("viewport culling keeps visible nodes and overscan but skips distant nodes", () => {
  const nodes = [{ id: "visible" }, { id: "overscan" }, { id: "far" }];
  const positions = new Map([
    ["visible", { x: 50, y: 50 }],
    ["overscan", { x: 900, y: 50 }],
    ["far", { x: 4000, y: 4000 }],
  ]);

  const visible = getViewportNodeIds(
    nodes,
    positions,
    { width: 800, height: 600 },
    { x: 0, y: 0 },
    1,
    150,
  );

  assert.equal(visible.has("visible"), true);
  assert.equal(visible.has("overscan"), true);
  assert.equal(visible.has("far"), false);
});

test("viewport culling accounts for pan and zoom", () => {
  const nodes = [{ id: "in-view" }, { id: "off-screen" }];
  const positions = new Map([
    ["in-view", { x: 600, y: 500 }],
    ["off-screen", { x: 50, y: 50 }],
  ]);

  const visible = getViewportNodeIds(
    nodes,
    positions,
    { width: 800, height: 600 },
    { x: -300, y: -250 },
    0.5,
    0,
  );

  assert.equal(visible.has("in-view"), true);
  assert.equal(visible.has("off-screen"), false);
});

test("adjacency index is undirected, unique, and ignores malformed edges", () => {
  const adjacency = buildNodeAdjacency([
    { from: "a", to: "b" },
    { from: "a", to: "b" },
    { from: "b", to: "c" },
    { from: "", to: "ignored" },
  ]);

  assert.deepEqual([...adjacency.get("a") || []], ["b"]);
  assert.deepEqual([...adjacency.get("b") || []].sort(), ["a", "c"]);
  assert.deepEqual([...adjacency.get("c") || []], ["b"]);
  assert.equal(adjacency.has("ignored"), false);
});

test("viewport edge filtering keeps only links with both endpoints rendered", () => {
  const edges = [
    { from: "a", to: "b" },
    { from: "a", to: "c" },
    { from: "outside", to: "b" },
  ];
  const filtered = getViewportEdges(edges, new Set(["a", "b", "c"]));
  assert.deepEqual(filtered, edges.slice(0, 2));
});
