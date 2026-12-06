/**
 * AFTER Sensitive File Filter and Path Security Guard
 * Prevents sensitive files (.env, private keys, certificates, credentials)
 * from being read, sent to LLM prompts, or exposed via APIs.
 * Also provides path traversal defense.
 */

import pathModule from "node:path";

// Exact names or prefixes/extensions of sensitive files that must NEVER be accessed or sent to AI
const SENSITIVE_EXACT_NAMES = new Set([
  ".env",
  ".env.local",
  ".env.development",
  ".env.production",
  ".env.staging",
  ".env.test",
  "id_rsa",
  "id_ed25519",
  "id_ecdsa",
  "id_dsa",
  "credentials.json",
  "service-account.json",
  "serviceaccount.json",
  "client_secret.json",
  "firebase-adminsdk.json",
  "jwt.key",
  "privkey.pem",
  ".npmrc",
  ".pypirc",
  ".netrc",
  ".git-credentials",
  ".dockercfg",
  ".htpasswd",
  ".envrc",
  "terraform.tfvars",
]);

const SENSITIVE_EXTENSIONS = new Set([
  ".pem",
  ".key",
  ".pkcs12",
  ".pfx",
  ".p12",
  ".keystore",
  ".jks",
  ".der",
  ".crt",
  ".asc",
  ".gpg",
  ".mobileprovision",
  ".tfstate",
]);

const SENSITIVE_PATTERNS = [
  /^\.env(\..+)?$/i,
  /^id_[a-z0-9_-]+$/i,
  /service[-_]?account.*\.json$/i,
  /client[-_]?secret.*\.json$/i,
  /.*\.key$/i,
  /.*\.pem$/i,
  /.*credentials.*\.json$/i,
  /.*secret.*\.json$/i,
  /^\.npmrc$/i,
  /^\.pypirc$/i,
  /^\.netrc$/i,
  /^\.git-credentials$/i,
  /^\.dockercfg$/i,
  /^terraform\.tfvars(?:\..+)?$/i,
  /.*\.tfstate(?:\.backup)?$/i,
  /.*\.secret(?:\.[^/]*)?$/i,
  /.*credentials.*\.(?:json|ya?ml|toml)$/i,
];

// Patterns inside content that resemble secrets/tokens
const CONTENT_SECRET_PATTERNS = [
  /gh[pousr]_[A-Za-z0-9_]{20,}/gi,
  /github_pat_[A-Za-z0-9_]{20,}/gi,
  /xox[baprs]-[A-Za-z0-9-]{10,}/gi,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /sk-[a-zA-Z0-9]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/g,
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/g,
  /((?:api[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|client[_-]?secret|secret|credential|token|password|passwd|pwd|authorization|private[_-]?key|signing[_-]?key|database[_-]?url|dsn)\s*[:=]\s*)(["']?)[^\s"',;]{8,}/gi,
  /(Bearer\s+)[A-Za-z0-9._~+/-]{16,}/gi,
  /(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s/]+(@)/gi,
];

/**
 * Checks if a given file path is classified as sensitive.
 */
export function isSensitiveFilePath(rawPath: string): boolean {
  if (!rawPath || typeof rawPath !== "string") return true;
  const normalized = rawPath.replace(/\\/g, "/").trim();
  const basename = pathModule.basename(normalized).toLowerCase();
  const ext = pathModule.extname(normalized).toLowerCase();

  // Explicit safe examples/templates
  if (basename === ".env.example" || basename === ".env.template" || basename === ".env.sample") {
    return false;
  }

  if (SENSITIVE_EXACT_NAMES.has(basename)) return true;
  if (SENSITIVE_EXTENSIONS.has(ext)) return true;

  for (const pattern of SENSITIVE_PATTERNS) {
    if (pattern.test(basename)) return true;
  }

  // Common sensitive directories
  const segments = normalized.split("/").map((s) => s.toLowerCase());
  if (segments.some((s) => s === ".ssh" || s === ".aws" || s === ".gnupg" || s === ".kube" || s === ".docker" || s === ".azure")) {
    return true;
  }

  return false;
}

/**
 * Validates that a requested path does not traverse outside the repository workspace.
 * Strips leading slashes, normalizes paths, and rejects any paths escaping the workspace via `..`.
 */
export function sanitizeRepoRelativePath(rawPath: string): string | null {
  if (!rawPath || typeof rawPath !== "string") return null;
  const trimmed = rawPath.trim().replace(/\\/g, "/");
  if (!trimmed) return null;

  // Strip leading slashes to evaluate as repo-relative
  const withoutLeadingSlash = trimmed.replace(/^\/+/, "");
  if (!withoutLeadingSlash) return null;

  const normalized = pathModule.posix.normalize(withoutLeadingSlash);

  // If after normalization it starts with '..' or resolves to absolute, reject
  if (normalized.startsWith("..") || normalized === "." || pathModule.posix.isAbsolute(normalized)) {
    return null;
  }

  return normalized;
}

/**
 * Redacts secrets from source code or text before it is passed to LLM prompts.
 */
export function redactSecrets(content: string): string {
  if (!content || typeof content !== "string") return "";
  let redacted = content;
  for (const pattern of CONTENT_SECRET_PATTERNS) {
    redacted = redacted.replace(pattern, "[REDACTED_SECRET]");
  }
  return redacted;
}

/**
 * Sanitizes structured repository evidence before it is serialized into an AI prompt.
 * Any object that identifies a sensitive file is excluded entirely; all remaining
 * strings are scrubbed for credentials and private-key material.
 */
export function sanitizeAIData<T>(value: T): T {
  if (typeof value === "string") return redactSecrets(value) as T;
  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeAIData(item))
      .filter((item) => item !== undefined) as T;
  }
  if (value === null || typeof value !== "object") return value;

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;

  const record = value as Record<string, unknown>;
  const filePathKeys = ["path", "filePath", "file_path", "filename", "file_name"];
  for (const key of filePathKeys) {
    const candidate = record[key];
    if (typeof candidate === "string" && isSensitiveFilePath(candidate)) {
      return undefined as T;
    }
  }

  const sanitized: Record<string, unknown> = {};
  const pathListKeys = new Set(["relatedFiles", "affectedFiles", "changedFiles", "filePaths", "paths"]);
  for (const [key, item] of Object.entries(record)) {
    if (item === undefined) continue;
    if (pathListKeys.has(key) && Array.isArray(item)) {
      sanitized[key] = item
        .filter((entry) => typeof entry !== "string" || !isSensitiveFilePath(entry))
        .map((entry) => sanitizeAIData(entry))
        .filter((entry) => entry !== undefined);
      continue;
    }
    const next = sanitizeAIData(item);
    if (next !== undefined) sanitized[key] = next;
  }
  return sanitized as T;
}

/**
 * Filters a list of file paths, removing all sensitive and blocked files.
 */
export function filterSafeFilePaths(paths: string[]): string[] {
  if (!Array.isArray(paths)) return [];
  return paths.filter((p) => typeof p === "string" && !isSensitiveFilePath(p));
}
