import assert from "node:assert/strict";
import test from "node:test";
import { computeProjectStatistics } from "../server/routes/projects.js";

test("computeProjectStatistics does not fabricate linesOfCode from graphNodes count", async () => {
  const stats = await computeProjectStatistics({
    project: {
      id: "proj_no_loc",
      name: "No LOC Project",
      repository: "owner/repo",
      linesOfCode: 0,
    },
    timeline: [],
    insights: [],
    experiments: [],
    memoryEntries: [],
    graphNodes: Array.from({ length: 42 }, (_, idx) => ({ id: `node_${idx}`, type: "file" })),
    graphEdges: [{ from: "node_0", to: "node_1" }],
  });

  assert.equal(stats.linesOfCode, 0);
  assert.equal(stats.architectureNodes, 42);
  assert.equal(stats.architectureEdges, 1);
});

test("computeProjectStatistics preserves observed linesOfCode and filters placeholder authors", async () => {
  const stats = await computeProjectStatistics({
    project: {
      id: "proj_observed",
      name: "Observed Project",
      repository: "owner/repo",
      linesOfCode: 1840,
      fileCount: 24,
      totalCommits: 12,
    },
    timeline: [
      { id: "commit_1", event: "feat: real commit", actor: "alice", metadata: { sha: "abc123" } },
      { id: "commit_2", event: "fix: another", actor: "Unknown", metadata: { sha: "def456" } },
      { id: "commit_3", event: "chore: cleanup", actor: "Git Author", metadata: { sha: "ghi789" } },
      { id: "commit_4", event: "docs: update", actor: "bob", metadata: { sha: "jkl012" } },
    ],
    insights: [{ id: "ins_1" }],
    experiments: [{ id: "exp_1" }, { id: "exp_2" }],
    memoryEntries: [],
    graphNodes: [{ id: "n1" }],
    graphEdges: [],
  });

  assert.equal(stats.linesOfCode, 1840);
  assert.equal(stats.fileCount, 24);
  assert.equal(stats.totalCommits, 12);
  assert.equal(stats.activeContributors, 2);
  assert.deepEqual(
    stats.contributors.map((c) => c.name),
    ["alice", "bob"],
  );
  assert.equal(stats.insightsCount, 1);
  assert.equal(stats.experimentsCount, 2);
});
