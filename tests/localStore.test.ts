import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  claimWebhookDeliveryLocal,
  deleteProjectDoc,
  findProjectsByRepository,
  getProjectDoc,
  listProjectsByOwner,
  loadGraphSnapshotLocal,
  saveGraphSnapshotLocal,
  saveProjectDoc,
} from "../server/localStore.js";

test("localStore persists, queries, merges, and deletes projects and graphs", async () => {
  const originalDir = process.env.AFTER_DATA_DIR;
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "after-localstore-"));
  process.env.AFTER_DATA_DIR = tempDir;

  try {
    await saveProjectDoc("proj_1", {
      id: "proj_1",
      ownerId: "octocat",
      name: "demo",
      repository: "octocat/demo",
      branch: "main",
      events: [{ id: "commit_1", event: "Initial commit", actor: "octocat" }],
      undefinedField: undefined,
    });

    const loaded = await getProjectDoc("proj_1");
    assert.equal(loaded?.name, "demo");
    assert.equal("undefinedField" in (loaded || {}), false);

    const owned = await listProjectsByOwner("octocat");
    assert.equal(owned.length, 1);

    const byRepo = await findProjectsByRepository("octocat/demo");
    assert.equal(byRepo.length, 1);

    await saveGraphSnapshotLocal("proj_1", [{ id: "n1", label: "App.tsx" }], [{ from: "n1", to: "n2" }]);
    const graph = await loadGraphSnapshotLocal("proj_1");
    assert.equal(graph.nodes.length, 1);
    assert.equal(graph.edges.length, 1);

    const firstClaim = await claimWebhookDeliveryLocal("proj_1", "deliv-1", "push");
    const secondClaim = await claimWebhookDeliveryLocal("proj_1", "deliv-1", "push");
    assert.equal(firstClaim, true);
    assert.equal(secondClaim, false);

    const deleted = await deleteProjectDoc("proj_1");
    assert.equal(deleted, true);
    assert.equal(await getProjectDoc("proj_1"), null);
  } finally {
    if (originalDir === undefined) delete process.env.AFTER_DATA_DIR;
    else process.env.AFTER_DATA_DIR = originalDir;
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
