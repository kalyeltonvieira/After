import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  isSensitiveFilePath,
  sanitizeRepoRelativePath,
  redactSecrets,
  filterSafeFilePaths,
  sanitizeAIData,
} from "../server/services/sensitiveFileFilter.js";

test("Security: isSensitiveFilePath detects sensitive files and keys", () => {
  assert.equal(isSensitiveFilePath(".env"), true);
  assert.equal(isSensitiveFilePath(".env.local"), true);
  assert.equal(isSensitiveFilePath(".env.production"), true);
  assert.equal(isSensitiveFilePath("id_rsa"), true);
  assert.equal(isSensitiveFilePath("id_ed25519"), true);
  assert.equal(isSensitiveFilePath("server.key"), true);
  assert.equal(isSensitiveFilePath("cert.pem"), true);
  assert.equal(isSensitiveFilePath("credentials.json"), true);
  assert.equal(isSensitiveFilePath("service-account.json"), true);
  assert.equal(isSensitiveFilePath(".ssh/id_rsa"), true);

  // Safe files should not be flagged
  assert.equal(isSensitiveFilePath("src/App.tsx"), false);
  assert.equal(isSensitiveFilePath("package.json"), false);
  assert.equal(isSensitiveFilePath("README.md"), false);
  assert.equal(isSensitiveFilePath("server.ts"), false);
  assert.equal(isSensitiveFilePath(".env.example"), false);
});

test("Security: sanitizeRepoRelativePath blocks path traversal escaping repository", () => {
  assert.equal(sanitizeRepoRelativePath("../../../etc/passwd"), null);
  assert.equal(sanitizeRepoRelativePath(".."), null);
  assert.equal(sanitizeRepoRelativePath("src/../../etc/shadow"), null);
  assert.equal(sanitizeRepoRelativePath(""), null);

  // Valid relative paths
  assert.equal(sanitizeRepoRelativePath("src/App.tsx"), "src/App.tsx");
  assert.equal(sanitizeRepoRelativePath("/src/App.tsx"), "src/App.tsx");
  assert.equal(sanitizeRepoRelativePath("components/Widget.tsx"), "components/Widget.tsx");
});

test("Security: redactSecrets redacts tokens and private keys", () => {
  const secretContent = "const token = 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890';";
  const redacted = redactSecrets(secretContent);
  assert.equal(redacted.includes("ghp_"), false);
  assert.equal(redacted.includes("[REDACTED_SECRET]"), true);

  const awsContent = "const aws = 'AKIAIOSFODNN7EXAMPLE';";
  const redactedAws = redactSecrets(awsContent);
  assert.equal(redactedAws.includes("AKIAIOSFODNN7EXAMPLE"), false);
  assert.equal(redactedAws.includes("[REDACTED_SECRET]"), true);
});

test("Security: filterSafeFilePaths removes sensitive paths from list", () => {
  const list = ["README.md", ".env", "src/index.ts", "service-account.json", "id_rsa"];
  const safe = filterSafeFilePaths(list);
  assert.deepEqual(safe, ["README.md", "src/index.ts"]);
});

const repositoryRouteSource = await readFile(
  new URL("../server/routes/repository.ts", import.meta.url),
  "utf8"
);

test("Security: repository file route never reads server-local files", () => {
  assert.doesNotMatch(repositoryRouteSource, /from ["']node:fs(?:\/promises)?["']/);
  assert.doesNotMatch(repositoryRouteSource, /\bprocess\.cwd\s*\(/);
  assert.doesNotMatch(repositoryRouteSource, /\bfs\.(?:readFile|readFileSync|stat|readdir)\s*\(/);
});


test("Security: sensitive credential stores and infrastructure state files are blocked", () => {
  for (const filePath of [
    ".npmrc",
    ".pypirc",
    ".netrc",
    ".git-credentials",
    ".envrc",
    ".kube/config",
    ".docker/config.json",
    ".aws/credentials",
    "terraform.tfvars",
    "terraform.tfstate",
  ]) {
    assert.equal(isSensitiveFilePath(filePath), true, filePath);
  }

  assert.equal(isSensitiveFilePath(".env.example"), false);
});

test("Security: redactSecrets removes provider tokens, assignments, bearer tokens and full private keys", () => {
  const privateKey = [
    "-----BEGIN PRIVATE KEY-----",
    "FAKE_PRIVATE_KEY_MATERIAL_MUST_NOT_REACH_THE_MODEL",
    "-----END PRIVATE KEY-----",
  ].join("\n");
  const source = [
    "GITHUB_TOKEN=ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890",
    "github_pat_0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_1234",
    'API_KEY="api_key_value_that_must_be_removed"',
    "Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789",
    "password=supersecretpasswordvalue",
    "token=this_is_a_sensitive_token_value_12345",
    "private_key=private_key_value_not_to_be_sent",
    "DATABASE_URL=postgres://alice:verysecretpass@db.example.com/app",
    privateKey,
  ].join("\n");

  const redacted = redactSecrets(source);
  assert.equal(redacted.includes("ghp_"), false);
  assert.equal(redacted.includes("github_pat_"), false);
  assert.equal(redacted.includes("api_key_value_that_must_be_removed"), false);
  assert.equal(redacted.includes("abcdefghijklmnopqrstuvwxyz0123456789"), false);
  assert.equal(redacted.includes("supersecretpasswordvalue"), false);
  assert.equal(redacted.includes("this_is_a_sensitive_token_value_12345"), false);
  assert.equal(redacted.includes("private_key_value_not_to_be_sent"), false);
  assert.equal(redacted.includes("verysecretpass"), false);
  assert.equal(redacted.includes("FAKE_PRIVATE_KEY_MATERIAL"), false);
  assert.equal(redacted.includes("BEGIN PRIVATE KEY"), false);
});

test("Security: sanitizeAIData removes sensitive file records and scrubs nested evidence", () => {
  const sanitized = sanitizeAIData({
    files: [
      { path: ".env", content: "DATABASE_URL=postgres://private" },
      { path: "src/app.ts", content: "const token = 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890';" },
      { path: ".env.example", content: "API_URL=https://example.invalid" },
    ],
    relatedFiles: [".env", "src/app.ts", ".npmrc"],
    note: "Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789",
  });

  assert.deepEqual(
    sanitized.files.map((file: any) => file.path),
    ["src/app.ts", ".env.example"]
  );
  assert.deepEqual(sanitized.relatedFiles, ["src/app.ts"]);
  assert.equal(JSON.stringify(sanitized).includes("ghp_"), false);
  assert.equal(JSON.stringify(sanitized).includes("abcdefghijklmnopqrstuvwxyz0123456789"), false);
});

const aiRouteSource = await readFile(
  new URL("../server/routes/ai.ts", import.meta.url),
  "utf8"
);
const geminiSource = await readFile(
  new URL("../server/gemini.ts", import.meta.url),
  "utf8"
);

test("Security: AI routes validate focused paths and sanitize commit and PR patches", () => {
  assert.match(aiRouteSource, /sanitizeRepoRelativePath/);
  assert.match(aiRouteSource, /isSensitiveFilePath\(safeFocusPath\)/);
  assert.match(aiRouteSource, /sanitizeChangedFile/);
  assert.match(aiRouteSource, /redactSecrets\(file\.patch\)/);
  assert.match(aiRouteSource, /sanitizeAIData\(contextPayload\)/);
  assert.match(aiRouteSource, /sanitizeAIData\(\(context as any\)\.memoryEntries/);
});

test("Security: Gemini boundary scrubs every prompt before sending it", () => {
  assert.match(geminiSource, /const safeContents = redactSecrets\(options\.contents\)/);
  assert.match(geminiSource, /redactSecrets\(options\.systemInstruction\)/);
  assert.match(geminiSource, /contents: safeContents/);
  assert.match(geminiSource, /systemInstruction: safeSystemInstruction/);
});
