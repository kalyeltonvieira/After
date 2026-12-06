import crypto from "node:crypto";

export type ManifestEcosystem = "rust" | "java";

export interface ManifestDependency {
  id: string;
  ecosystem: ManifestEcosystem;
  name: string;
  dependency: string;
  version: string | null;
  scope: string;
  manifestPath: string;
  packageName?: string;
  groupId?: string;
  artifactId?: string;
  packagePrefixes: string[];
  resolvedVersions?: string[];
  sourceKind: "cargo" | "maven" | "gradle";
}

type MutableCargoDependency = {
  version?: string;
  package?: string;
  path?: string;
  git?: string;
  workspace?: boolean;
  module?: string;
  "version.ref"?: string;
};

function stripTomlComment(line: string): string {
  let quote = "";
  let escaped = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "#") return line.slice(0, index);
  }
  return line;
}

function splitTomlAssignments(value: string): string[] {
  const result: string[] = [];
  let quote = "";
  let escaped = false;
  let depth = 0;
  let start = 0;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "{" || char === "[") depth += 1;
    else if (char === "}" || char === "]") depth -= 1;
    else if (char === "," && depth === 0) {
      result.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (value.slice(start).trim()) result.push(value.slice(start).trim());
  return result;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseTomlValue(value: string): string | MutableCargoDependency | boolean | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    const result: MutableCargoDependency = {};
    for (const part of splitTomlAssignments(trimmed.slice(1, -1))) {
      const equals = part.indexOf("=");
      if (equals < 0) continue;
      const key = part.slice(0, equals).trim();
      const raw = part.slice(equals + 1).trim();
      if (key === "workspace") result.workspace = raw === "true";
      else if (["version", "package", "path", "git", "module", "version.ref"].includes(key)) (result as any)[key] = unquote(raw);
    }
    return result;
  }
  if (trimmed === "true" || trimmed === "false") return trimmed === "true";
  return unquote(trimmed);
}

function parseCargoToml(text: string, manifestPath: string) {
  const sections = new Map<string, Map<string, string>>();
  let section = "";
  let pending = "";
  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const clean = stripTomlComment(rawLine).trim();
    if (!clean) continue;
    if (clean.startsWith("[") && clean.endsWith("]")) {
      section = clean.replace(/^\[+|\]+$/g, "").trim();
      pending = "";
      if (!sections.has(section)) sections.set(section, new Map());
      continue;
    }

    pending += (pending ? " " : "") + clean;
    const opens = (pending.match(/[{[]/g) || []).length;
    const closes = (pending.match(/[}\]]/g) || []).length;
    if (opens > closes) continue;

    const equals = pending.indexOf("=");
    if (equals > 0 && section) {
      const key = unquote(pending.slice(0, equals).trim());
      sections.get(section)!.set(key, pending.slice(equals + 1).trim());
    }
    pending = "";
  }

  const workspace = new Map<string, MutableCargoDependency>();
  for (const [sectionName, entries] of sections) {
    if (sectionName !== "workspace.dependencies") continue;
    for (const [name, value] of entries) {
      const parsed = parseTomlValue(value);
      workspace.set(name, typeof parsed === "string" ? { version: parsed } : typeof parsed === "object" && parsed ? parsed : {});
    }
  }

  const dependencies: Array<{ alias: string; packageName: string; version: string | null; scope: string; path: string; sourceKind: "cargo" }> = [];
  for (const [sectionName, entries] of sections) {
    const match = sectionName.match(/(?:^|\.)(dependencies|dev-dependencies|build-dependencies)$/);
    const tableMatch = sectionName.match(/^(?:target\..+\.)?(dependencies|dev-dependencies|build-dependencies)\.([^.]*)$/);
    if (!match && !tableMatch) continue;
    const sectionScope = (match?.[1] || tableMatch?.[1] || "dependencies");
    const scope = sectionScope === "dev-dependencies" ? "development" : sectionScope === "build-dependencies" ? "build" : "production";

    if (tableMatch) {
      const alias = tableMatch[2];
      const parsed: MutableCargoDependency = {};
      for (const [key, value] of entries) {
        if (["version", "package", "path", "git", "workspace"].includes(key)) {
          const resolved = parseTomlValue(value);
          (parsed as any)[key] = resolved;
        }
      }
      const merged = { ...(parsed.workspace ? workspace.get(alias) || {} : {}), ...parsed };
      if (!merged.path) {
        dependencies.push({
          alias,
          packageName: String(merged.package || alias),
          version: merged.version || (merged.git ? "git" : null),
          scope,
          path: manifestPath,
          sourceKind: "cargo",
        });
      }
      continue;
    }

    for (const [alias, value] of entries) {
      const parsed = parseTomlValue(value);
      const details: MutableCargoDependency = typeof parsed === "string"
        ? { version: parsed }
        : typeof parsed === "object" && parsed ? parsed : {};
      const inherited = details.workspace ? workspace.get(alias) : undefined;
      const merged = { ...(inherited || {}), ...details };
      if (merged.path) continue;
      const packageName = String(merged.package || alias).trim();
      if (!packageName) continue;
      dependencies.push({
        alias,
        packageName,
        version: merged.version || (merged.git ? "git" : null),
        scope,
        path: manifestPath,
        sourceKind: "cargo",
      });
    }

  }

  return dependencies;
}

function xmlTag(block: string, name: string): string | null {
  const match = block.match(new RegExp("<" + name + "\\s*>([\\s\\S]*?)</" + name + "\\s*>", "i"));
  return match ? match[1].trim() : null;
}

function parsePom(text: string, manifestPath: string) {
  const dependencies: Array<{ groupId: string; artifactId: string; version: string | null; scope: string; path: string; sourceKind: "maven" }> = [];
  const managedVersions = new Map<string, string>();
  const managementBlocks = text.match(/<dependencyManagement\b[^>]*>[\s\S]*?<\/dependencyManagement>/gi) || [];
  for (const management of managementBlocks) {
    const managedDependencies = management.match(/<dependency(?:\s[^>]*)?>[\s\S]*?<\/dependency>/gi) || [];
    for (const block of managedDependencies) {
      const groupId = xmlTag(block, "groupId");
      const artifactId = xmlTag(block, "artifactId");
      const version = xmlTag(block, "version");
      if (groupId && artifactId && version) managedVersions.set(groupId + ":" + artifactId, version);
    }
  }

  const projectText = text
    .replace(/<dependencyManagement\b[^>]*>[\s\S]*?<\/dependencyManagement>/gi, "")
    .replace(/<pluginManagement\b[^>]*>[\s\S]*?<\/pluginManagement>/gi, "")
    .replace(/<plugins\b[^>]*>[\s\S]*?<\/plugins>/gi, "");
  const blocks = projectText.match(/<dependency(?:\s[^>]*)?>[\s\S]*?<\/dependency>/gi) || [];
  for (const block of blocks) {
    const groupId = xmlTag(block, "groupId");
    const artifactId = xmlTag(block, "artifactId");
    if (!groupId || !artifactId) continue;
    const scope = xmlTag(block, "scope") || "compile";
    if (xmlTag(block, "optional") === "true") continue;
    dependencies.push({
      groupId,
      artifactId,
      version: xmlTag(block, "version") || managedVersions.get(groupId + ":" + artifactId) || null,
      scope,
      path: manifestPath,
      sourceKind: "maven",
    });
  }
  return dependencies;
}

const GRADLE_CONFIGURATIONS = [
  "api", "implementation", "compileOnly", "runtimeOnly", "compile",
  "testImplementation", "testCompileOnly", "testRuntimeOnly", "androidTestImplementation",
  "annotationProcessor", "kapt", "ksp", "classpath", "enforcedPlatform", "platform",
  "debugImplementation", "releaseImplementation", "compileOnlyApi", "testFixturesImplementation", "testFixturesApi",
];

function parseGradle(text: string, manifestPath: string) {
  const dependencies: Array<{ groupId: string; artifactId: string; version: string | null; scope: string; path: string; sourceKind: "gradle" }> = [];
  const configurations = GRADLE_CONFIGURATIONS.join("|");
  const kotlinOrGroovyCall = new RegExp(
    "\\b(" + configurations + ")\\s*\\(\\s*(['\"])([^'\"]+)\\2\\s*\\)",
    "g",
  );
  const groovyStringCall = new RegExp(
    "\\b(" + configurations + ")\\s+(['\"])([^'\"]+)\\2",
    "g",
  );
  const addCoordinate = (coordinate: string, scope: string) => {
    const parts = coordinate.split(":");
    if (parts.length < 2 || !parts[0] || !parts[1]) return;
    dependencies.push({
      groupId: parts[0],
      artifactId: parts[1],
      version: parts[2] || null,
      scope,
      path: manifestPath,
      sourceKind: "gradle",
    });
  };

  for (const match of text.matchAll(kotlinOrGroovyCall)) addCoordinate(match[3], match[1]);
  for (const match of text.matchAll(groovyStringCall)) addCoordinate(match[3], match[1]);

  const mapPattern = new RegExp(
    "\\b(" + configurations + ")\\s*\\(?\\s*group\\s*:\\s*(['\"])([^'\"]+)\\2\\s*,\\s*name\\s*:\\s*(['\"])([^'\"]+)\\4(?:\\s*,\\s*version\\s*:\\s*(['\"])([^'\"]+)\\6)?",
    "g",
  );
  for (const match of text.matchAll(mapPattern)) {
    dependencies.push({
      groupId: match[3],
      artifactId: match[5],
      version: match[7] || null,
      scope: match[1],
      path: manifestPath,
      sourceKind: "gradle",
    });
  }
  return dependencies;
}

function parseVersionCatalog(text: string, manifestPath: string) {
  const versions = new Map<string, string>();
  const dependencies: Array<{ groupId: string; artifactId: string; version: string | null; scope: string; path: string; sourceKind: "gradle" }> = [];
  let section = "";
  for (const rawLine of text.split(/\r?\n/)) {
    const clean = stripTomlComment(rawLine).trim();
    if (!clean) continue;
    if (clean.startsWith("[") && clean.endsWith("]")) {
      section = clean.replace(/^\[+|\]+$/g, "").trim();
      continue;
    }
    if (section !== "versions" && section !== "libraries") continue;
    const equals = clean.indexOf("=");
    if (equals < 0) continue;
    const alias = clean.slice(0, equals).trim();
    const parsed = parseTomlValue(clean.slice(equals + 1));
    if (section === "versions") {
      if (typeof parsed === "string") versions.set(alias, parsed);
      continue;
    }

    let groupId = "";
    let artifactId = "";
    let version: string | null = null;
    if (typeof parsed === "string") {
      const parts = parsed.split(":");
      groupId = parts[0] || "";
      artifactId = parts[1] || "";
      version = parts[2] || null;
    } else if (parsed && typeof parsed === "object") {
      const module = (parsed as any).module;
      const parts = typeof module === "string" ? module.split(":") : [];
      groupId = parts[0] || "";
      artifactId = parts[1] || "";
      version = typeof (parsed as any).version === "string"
        ? (parsed as any).version
        : typeof (parsed as any)["version.ref"] === "string"
          ? versions.get((parsed as any)["version.ref"]) || null
          : null;
    }
    if (groupId && artifactId) dependencies.push({
      groupId,
      artifactId,
      version,
      scope: "version-catalog",
      path: manifestPath,
      sourceKind: "gradle",
    });
  }
  return dependencies;
}


function parseCargoLockVersions(text: string): Map<string, string[]> {
  const versions = new Map<string, Set<string>>();
  let current: { name?: string; version?: string; source?: string } | null = null;
  const flush = () => {
    if (!current?.name || !current.version || !current.source) return;
    if (!/^(registry\+|git\+)/.test(current.source)) return;
    const entries = versions.get(current.name) || new Set<string>();
    entries.add(current.version);
    versions.set(current.name, entries);
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = stripTomlComment(rawLine).trim();
    if (line === "[[package]]") {
      flush();
      current = {};
      continue;
    }
    if (!current) continue;
    const match = line.match(/^(name|version|source)\s*=\s*["']([^"']+)["']$/);
    if (match) current[match[1] as "name" | "version" | "source"] = match[2];
  }
  flush();
  return new Map([...versions].map(([name, entries]) => [name, [...entries].sort()]));
}

function parseGradleLockVersions(text: string): Map<string, string[]> {
  const versions = new Map<string, Set<string>>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([^:]+):([^:]+):([^=]+)=/);
    if (!match) continue;
    const key = match[1].trim() + ":" + match[2].trim();
    const version = match[3].trim();
    if (!version) continue;
    const entries = versions.get(key) || new Set<string>();
    entries.add(version);
    versions.set(key, entries);
  }
  return new Map([...versions].map(([name, entries]) => [name, [...entries].sort()]));
}

function nearestLockFile<T>(
  manifestPath: string,
  lockFiles: Array<[string, Map<string, T>]>,
): Map<string, T> | undefined {
  const manifestDirectory = manifestPath.includes("/")
    ? manifestPath.slice(0, manifestPath.lastIndexOf("/"))
    : "";
  const candidates = lockFiles.filter(([lockPath]) => {
    const lockDirectory = lockPath.includes("/") ? lockPath.slice(0, lockPath.lastIndexOf("/")) : "";
    return lockDirectory === "" || manifestDirectory === lockDirectory || manifestDirectory.startsWith(lockDirectory + "/");
  }).sort((a, b) => {
    const aDirectory = a[0].includes("/") ? a[0].slice(0, a[0].lastIndexOf("/")) : "";
    const bDirectory = b[0].includes("/") ? b[0].slice(0, b[0].lastIndexOf("/")) : "";
    return bDirectory.length - aDirectory.length;
  });
  if (candidates.length > 0) return candidates[0][1];
  return lockFiles.length === 1 ? lockFiles[0][1] : undefined;
}

function dependencyNodeId(ecosystem: ManifestEcosystem, key: string): string {
  const slug = key.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48);
  const digest = crypto.createHash("sha256").update(ecosystem + ":" + key).digest("hex").slice(0, 12);
  return "dep_" + ecosystem + "_" + slug + "_" + digest;
}

function packagePrefixes(groupId: string, artifactId: string): string[] {
  const prefixes = new Set<string>();
  if (groupId && /^[A-Za-z_$][A-Za-z0-9_$.]*$/.test(groupId)) prefixes.add(groupId);
  // Artifact IDs are only a fallback signal; the relationship remains explicitly marked as inferred.
  const artifactPrefix = artifactId.replace(/[-_]/g, ".");
  if (artifactPrefix.length >= 4) prefixes.add(artifactPrefix);
  return [...prefixes].sort((a, b) => b.length - a.length);
}

export function parseManifestDependencies(
  configFiles: Map<string, string> | Record<string, string>,
): ManifestDependency[] {
  const entries = configFiles instanceof Map ? configFiles : new Map(Object.entries(configFiles));
  const result: ManifestDependency[] = [];
  const cargoLockFiles = [...entries]
    .filter(([path]) => path.split("/").pop()?.toLowerCase() === "cargo.lock")
    .map(([path, text]) => [path, parseCargoLockVersions(text)] as [string, Map<string, string[]>]);
  const gradleLockFiles = [...entries]
    .filter(([path]) => path.split("/").pop()?.toLowerCase() === "gradle.lockfile")
    .map(([path, text]) => [path, parseGradleLockVersions(text)] as [string, Map<string, string[]>]);

  for (const [rawPath, text] of entries) {
    const manifestPath = rawPath.replace(/\\/g, "/").replace(/^\.\//, "");
    const basename = manifestPath.split("/").pop()?.toLowerCase() || "";
    if (basename === "cargo.toml") {
      for (const dependency of parseCargoToml(text, manifestPath)) {
        const key = dependency.alias + ":" + dependency.packageName;
        result.push({
          id: dependencyNodeId("rust", key),
          ecosystem: "rust",
          name: dependency.packageName,
          dependency: dependency.alias,
          packageName: dependency.packageName.replace(/-/g, "_"),
          version: dependency.version,
          scope: dependency.scope,
          manifestPath,
          packagePrefixes: [dependency.alias.replace(/-/g, "_"), dependency.packageName.replace(/-/g, "_")],
          resolvedVersions: nearestLockFile(manifestPath, cargoLockFiles)?.get(dependency.packageName) || (dependency.version?.trim().startsWith("=") ? [dependency.version.trim().slice(1).trim()] : []),
          sourceKind: "cargo",
        });
      }
    } else if (basename === "pom.xml") {
      for (const dependency of parsePom(text, manifestPath)) {
        const key = dependency.groupId + ":" + dependency.artifactId;
        result.push({
          id: dependencyNodeId("java", key),
          ecosystem: "java",
          name: key,
          dependency: key,
          version: dependency.version,
          scope: dependency.scope,
          manifestPath,
          groupId: dependency.groupId,
          artifactId: dependency.artifactId,
          packagePrefixes: packagePrefixes(dependency.groupId, dependency.artifactId),
          sourceKind: "maven",
        });
      }
    } else if (/^build\.gradle(?:\.kts)?$/i.test(basename)) {
      for (const dependency of parseGradle(text, manifestPath)) {
        const key = dependency.groupId + ":" + dependency.artifactId;
        result.push({
          id: dependencyNodeId("java", key),
          ecosystem: "java",
          name: key,
          dependency: key,
          version: dependency.version,
          scope: dependency.scope,
          manifestPath,
          groupId: dependency.groupId,
          artifactId: dependency.artifactId,
          packagePrefixes: packagePrefixes(dependency.groupId, dependency.artifactId),
          resolvedVersions: nearestLockFile(manifestPath, gradleLockFiles)?.get(key) || [],
          sourceKind: "gradle",
        });
      }
    } else if (/^libs\.versions\.toml$/i.test(basename)) {
      for (const dependency of parseVersionCatalog(text, manifestPath)) {
        const key = dependency.groupId + ":" + dependency.artifactId;
        result.push({
          id: dependencyNodeId("java", key),
          ecosystem: "java",
          name: key,
          dependency: key,
          version: dependency.version,
          scope: dependency.scope,
          manifestPath,
          groupId: dependency.groupId,
          artifactId: dependency.artifactId,
          packagePrefixes: packagePrefixes(dependency.groupId, dependency.artifactId),
          resolvedVersions: nearestLockFile(manifestPath, gradleLockFiles)?.get(key) || [],
          sourceKind: "gradle",
        });
      }
    }
  }

  const deduped = new Map<string, ManifestDependency>();
  for (const dependency of result) {
    const existing = deduped.get(dependency.id);
    if (!existing || (!existing.version && dependency.version)) deduped.set(dependency.id, dependency);
  }
  return [...deduped.values()].sort((a, b) => a.id.localeCompare(b.id));
}
