import assert from "node:assert/strict";
import test from "node:test";
import { isRecoverableIncrementalJob } from "../server/services/incrementalAnalysis.js";

const now = Date.parse("2026-12-06T18:00:00.000Z");

test("analysis queue recovers queued jobs when their retry time has arrived", () => {
  assert.equal(isRecoverableIncrementalJob({
    id: "job_1",
    projectId: "project_1",
    ownerId: "octocat",
    mode: "incremental",
    status: "queued",
    nextAttemptAt: "2026-12-06T17:59:00.000Z",
  }, now), true);
});

test("analysis queue leaves delayed retries queued until nextAttemptAt", () => {
  assert.equal(isRecoverableIncrementalJob({
    id: "job_2",
    projectId: "project_1",
    ownerId: "octocat",
    mode: "incremental",
    status: "queued",
    nextAttemptAt: "2026-12-06T18:01:00.000Z",
  }, now), false);
});

test("analysis queue recovers expired worker leases after a process crash", () => {
  assert.equal(isRecoverableIncrementalJob({
    id: "job_3",
    projectId: "project_1",
    ownerId: "octocat",
    mode: "incremental",
    status: "analyzing",
    leaseExpiresAt: "2026-12-06T17:59:00.000Z",
  }, now), true);
});

test("analysis queue does not steal a job with a live worker lease", () => {
  assert.equal(isRecoverableIncrementalJob({
    id: "job_4",
    projectId: "project_1",
    ownerId: "octocat",
    mode: "incremental",
    status: "building_graph",
    leaseExpiresAt: "2026-12-06T18:01:00.000Z",
  }, now), false);
});

test("analysis queue recovers legacy active jobs after the lease grace period", () => {
  assert.equal(isRecoverableIncrementalJob({
    id: "job_5",
    projectId: "project_1",
    ownerId: "octocat",
    mode: "incremental",
    status: "fetching",
    updatedAt: "2026-12-06T17:55:00.000Z",
  }, now), true);
});

test("analysis queue never recovers completed jobs or jobs from another mode", () => {
  assert.equal(isRecoverableIncrementalJob({
    id: "job_6",
    projectId: "project_1",
    ownerId: "octocat",
    mode: "incremental",
    status: "completed",
  }, now), false);
  assert.equal(isRecoverableIncrementalJob({
    id: "job_7",
    projectId: "project_1",
    ownerId: "octocat",
    mode: "full",
    status: "queued",
  }, now), false);
});
