import test from "node:test";
import assert from "node:assert/strict";
import { parseGitHubRepo } from "../server/services/githubService.js";
import {
  changedFilesFromPush,
  normalizeBranchRef,
  removedFilesFromPush,
} from "../server/services/observation.js";
import {
  isDependencySecurityManifestPath,
  shouldRunAutomaticDependencySecurityScan,
  shouldSkipAutomaticDependencySecurityScan,
} from "../server/services/securityVulnerabilityAutomation.js";

test("parses GitHub repository URLs and normalizes branch refs", () => {
  assert.deepEqual(parseGitHubRepo("https://github.com/acme/project.git"), { owner: "acme", repo: "project" });
  assert.equal(normalizeBranchRef("refs/heads/main"), "main");
});

test("collects dependency lockfile changes across all commits in a push", () => {
  const files = changedFilesFromPush({
    commits: [
      { added: ["Cargo.lock"], modified: ["src/main.rs"], removed: [] },
      { added: [], modified: ["module/gradle.lockfile"], removed: ["legacy/Cargo.toml"] },
    ],
    head_commit: { added: [], modified: ["README.md"], removed: [] },
  });
  assert.deepEqual(files.sort(), [
    "Cargo.lock",
    "README.md",
    "legacy/Cargo.toml",
    "module/gradle.lockfile",
    "src/main.rs",
  ]);
  assert.deepEqual(removedFilesFromPush({
    commits: [{ removed: ["legacy/Cargo.toml"] }],
    head_commit: { removed: [] },
  }), ["legacy/Cargo.toml"]);
});

test("matches only supported dependency manifests and lockfiles", () => {
  for (const path of [
    "Cargo.lock",
    "crates/core/Cargo.toml",
    "services/api/gradle.lockfile",
    "android/app/build.gradle.kts",
    "android/app/build.gradle",
    "pom.xml",
    "gradle/libs.versions.toml",
  ]) assert.equal(isDependencySecurityManifestPath(path), true, path);

  for (const path of ["README.md", "src/main.rs", "package-lock.json", ".env", "build.gradle.bak"]) {
    assert.equal(isDependencySecurityManifestPath(path), false, path);
  }
});

test("runs automatic scans for changed or removed manifests only", () => {
  assert.equal(shouldRunAutomaticDependencySecurityScan(["src/main.rs"]), false);
  assert.equal(shouldRunAutomaticDependencySecurityScan(["src/main.rs"], ["Cargo.lock"]), true);
  assert.equal(shouldRunAutomaticDependencySecurityScan(["module/gradle.lockfile"]), true);
});

test("deduplicates only successful scans for the same commit and dependency graph", () => {
  const previous = {
    status: "success",
    lastSuccessfulCommitSha: "abc123",
    lastDependencyFingerprint: "fingerprint-a",
  };
  assert.equal(shouldSkipAutomaticDependencySecurityScan(previous, "abc123", "fingerprint-a"), true);
  assert.equal(shouldSkipAutomaticDependencySecurityScan(previous, "def456", "fingerprint-a"), false);
  assert.equal(shouldSkipAutomaticDependencySecurityScan(previous, "abc123", "fingerprint-b"), false);
  assert.equal(shouldSkipAutomaticDependencySecurityScan({ ...previous, status: "failed" }, "abc123", "fingerprint-a"), false);
});
