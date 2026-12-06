import crypto from "node:crypto";

function normalizeRepositoryPath(path: string): string {
  return String(path || "")
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .normalize("NFC");
}

function identityHash(parts: string[]): string {
  return crypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
}

/**
 * Stable graph identity for a repository file.
 * Hashing the complete path avoids collisions from replacing punctuation with underscores.
 */
export function fileGraphNodeId(path: string): string {
  return `file_v2_${identityHash(["file", normalizeRepositoryPath(path)])}`;
}

/**
 * Stable graph identity for a symbol within a file.
 * Symbol kind is part of the key so same-name functions, classes and variables do not collide.
 */
export function symbolGraphNodeId(path: string, name: string, kind: string): string {
  return `symbol_v2_${identityHash([
    "symbol",
    normalizeRepositoryPath(path),
    String(kind || "unknown").normalize("NFC"),
    String(name || "").normalize("NFC"),
  ])}`;
}
