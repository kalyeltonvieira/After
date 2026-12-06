import type { GitHubTreeItem } from "./githubService.js";

const EXCLUDED_DIRECTORY_SEGMENTS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".cache",
  "venv",
  "__pycache__",
]);

export function isExcludedRepositoryPath(path: string): boolean {
  return path.split("/").some((segment) => EXCLUDED_DIRECTORY_SEGMENTS.has(segment));
}

/**
 * Maps one GitHub Contents API directory response to tree entries.
 * Only immediate children are returned so the client can expand directories
 * on demand instead of downloading and rendering an entire repository tree.
 */
export function mapGitHubDirectoryEntries(items: unknown, parentPath = ""): GitHubTreeItem[] {
  if (!Array.isArray(items)) return [];

  const result: GitHubTreeItem[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const name = typeof item.name === "string" ? item.name : "";
    const path = typeof item.path === "string"
      ? item.path
      : [parentPath, name].filter(Boolean).join("/");
    const type = item.type === "dir" ? "tree" : item.type === "file" ? "blob" : null;
    if (!path || !type || isExcludedRepositoryPath(path)) continue;

    result.push({
      path,
      mode: type === "tree" ? "040000" : "100644",
      type,
      sha: typeof item.sha === "string" ? item.sha : "",
      ...(typeof item.size === "number" ? { size: item.size } : {}),
      url: typeof item.url === "string" ? item.url : "",
    });
  }

  return result.sort((a, b) => {
    if (a.type !== b.type) return a.type === "tree" ? -1 : 1;
    return a.path.localeCompare(b.path);
  });
}
