import assert from "node:assert/strict";
import test from "node:test";
import { isExcludedRepositoryPath, mapGitHubDirectoryEntries } from "../server/services/repositoryTree.js";

test("directory listing maps only immediate GitHub files and folders", () => {
  const entries = mapGitHubDirectoryEntries([
    { name: "src", path: "src", type: "dir", sha: "tree1", url: "https://api.github.test/src" },
    { name: "README.md", path: "README.md", type: "file", sha: "blob1", size: 120, url: "https://api.github.test/readme" },
    { name: "image.png", path: "image.png", type: "file", sha: "blob2", size: 40 },
    { name: "link", path: "link", type: "symlink", sha: "link1" },
  ]);

  assert.deepEqual(entries.map((item) => [item.path, item.type]), [
    ["src", "tree"],
    ["image.png", "blob"],
    ["README.md", "blob"],
  ]);
  assert.equal(entries.find((item) => item.path === "README.md")?.size, 120);
});

test("nested directory responses retain repository-relative paths", () => {
  const entries = mapGitHubDirectoryEntries([
    { name: "Button.tsx", type: "file", sha: "blob" },
    { name: "icons", type: "dir", sha: "tree" },
  ], "src/components");

  assert.deepEqual(entries.map((item) => item.path), [
    "src/components/icons",
    "src/components/Button.tsx",
  ]);
});

test("generated and dependency directories are excluded at every depth", () => {
  assert.equal(isExcludedRepositoryPath("node_modules/react/index.js"), true);
  assert.equal(isExcludedRepositoryPath("src/.git/config"), true);
  assert.equal(isExcludedRepositoryPath("src/components/Button.tsx"), false);

  const entries = mapGitHubDirectoryEntries([
    { path: "node_modules", type: "dir" },
    { path: "src", type: "dir" },
    { path: "src/dist/bundle.js", type: "file" },
  ]);
  assert.deepEqual(entries.map((item) => item.path), ["src"]);
});
