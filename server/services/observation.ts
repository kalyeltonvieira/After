export type WatchTargetType = "repository" | "branch" | "file" | "component" | "dependency" | "node";

export const WATCH_TARGET_TYPES: WatchTargetType[] = [
  "repository",
  "branch",
  "file",
  "component",
  "dependency",
  "node",
];

export function normalizeBranchRef(value: string): string {
  return String(value || "").replace(/^refs\/heads\//, "").replace(/^refs\/tags\//, "");
}

function pushCommits(payload: any): any[] {
  const commits = Array.isArray(payload?.commits) ? payload.commits.slice(-2048) : [];
  return [...commits, ...(payload?.head_commit ? [payload.head_commit] : [])];
}

function collectPushPaths(payload: any, field: "added" | "modified" | "removed"): string[] {
  const paths = new Set<string>();
  for (const commit of pushCommits(payload)) {
    const values = Array.isArray(commit?.[field]) ? commit[field] : [];
    for (const value of values) {
      if (typeof value !== "string") continue;
      const normalized = value.trim();
      if (!normalized || normalized.length > 1024 || normalized.includes("\0")) continue;
      paths.add(normalized);
      if (paths.size >= 5000) return [...paths];
    }
  }
  return [...paths];
}

export function changedFilesFromPush(payload: any): string[] {
  return [...new Set([
    ...collectPushPaths(payload, "modified"),
    ...collectPushPaths(payload, "added"),
    ...collectPushPaths(payload, "removed"),
  ])].slice(0, 5000);
}

export function removedFilesFromPush(payload: any): string[] {
  return collectPushPaths(payload, "removed");
}

function branchCandidates(eventName: string, payload: any): string[] {
  if (eventName === "push") {
    const ref = normalizeBranchRef(payload?.ref || "");
    return ref ? [ref] : [];
  }

  if (eventName === "pull_request") {
    return [
      payload?.pull_request?.base?.ref,
      payload?.pull_request?.head?.ref,
    ].filter((value: any): value is string => typeof value === "string" && Boolean(value.trim()));
  }

  return [];
}

function nodeMatchesTarget(node: any, _target: string, changedFiles: string[]): boolean {
  if (!node?.filePath) return false;
  return changedFiles.includes(String(node.filePath));
}

export function watchTargetMatches(
  target: { type?: string; target?: string },
  eventName: string,
  payload: any,
  repository: string,
  project: any,
  changedFiles: string[],
): boolean {
  const type = String(target?.type || "");
  const value = String(target?.target || "").trim();

  if (type === "repository") {
    return !value || value === repository;
  }

  if (type === "branch") {
    return branchCandidates(eventName, payload).includes(value);
  }

  if (type === "file") {
    return changedFiles.includes(value);
  }

  const nodes = Array.isArray(project?.graphNodes) ? project.graphNodes : [];

  if (type === "component") {
    const node = nodes.find((item: any) =>
      ["page", "component", "function", "api", "class", "service", "file"].includes(String(item?.type)) &&
      (String(item?.id) === value || String(item?.label).toLowerCase() === value.toLowerCase())
    );
    return nodeMatchesTarget(node, value, changedFiles);
  }

  if (type === "dependency") {
    const node = nodes.find((item: any) =>
      String(item?.type) === "dependency" &&
      (String(item?.dependency || "").toLowerCase() === value.toLowerCase() ||
       String(item?.id) === value ||
       String(item?.label).toLowerCase() === value.toLowerCase())
    );
    if (!node) return false;

    return changedFiles.some((path) =>
      /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|requirements\.txt|pyproject\.toml|go\.mod|cargo\.toml)$/.test(path)
    ) || changedFiles.includes(String(node.filePath || ""));
  }

  if (type === "node") {
    const node = nodes.find((item: any) => String(item?.id) === value || String(item?.label).toLowerCase() === value.toLowerCase());
    return nodeMatchesTarget(node, value, changedFiles);
  }

  return false;
}

export function matchingWatchTargets(
  watchTargets: any[],
  eventName: string,
  payload: any,
  repository: string,
  project: any,
  changedFiles: string[],
) {
  return watchTargets.filter((watch) =>
    watchTargetMatches(watch, eventName, payload, repository, project, changedFiles)
  );
}