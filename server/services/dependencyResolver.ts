import path from "node:path";
import { isBuiltin } from "node:module";
import * as ts from "typescript";
import type { ManifestDependency } from "./manifestDependencies.js";

export type DependencyResolution =
  | { kind: "file"; path: string; via: "relative" | "tsconfig-path" | "base-url" | "package-import" | "go-module" | "rust-module" | "java-package" | "java-import" }
  | { kind: "dependency"; name: string; via: "package" | "manifest" }
  | { kind: "builtin"; name: string };

type Alias = { pattern: string; targets: string[] };
type ConfigScope = {
  directory: string;
  baseUrl: string;
  aliases: Alias[];
  packageImports: Alias[];
  packageName?: string;
  packageExports: Alias[];
  goModule?: string;
};
type ResolverInput = {
  filePaths: Iterable<string>;
  dependencies?: Iterable<string>;
  configFiles?: Map<string, string> | Record<string, string>;
  javaPackages?: Map<string, string> | Record<string, string>;
  externalDependencies?: ManifestDependency[];
};

const SOURCE_EXTENSIONS = [
  ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs",
  ".vue", ".py", ".go", ".rs", ".java", ".json",
];
const INDEX_FILES = [
  "index.ts", "index.tsx", "index.js", "index.jsx", "index.mjs",
  "index.cjs", "index.vue", "__init__.py", "mod.rs", "lib.rs",
];

function normalizePath(value: string): string {
  const normalized = path.posix.normalize(String(value || "").replace(/\\/g, "/"));
  return normalized === "." ? "" : normalized.replace(/^\.\/+/, "").replace(/^\/+/, "");
}

function isWithinDirectory(filePath: string, directory: string): boolean {
  return !directory || filePath === directory || filePath.startsWith(directory + "/");
}

function matchPattern(pattern: string, value: string): string | null {
  const star = pattern.indexOf("*");
  if (star < 0) return pattern === value ? "" : null;
  if (pattern.indexOf("*", star + 1) >= 0) return null;
  const prefix = pattern.slice(0, star);
  const suffix = pattern.slice(star + 1);
  if (!value.startsWith(prefix) || !value.endsWith(suffix) || value.length < prefix.length + suffix.length) return null;
  return value.slice(prefix.length, value.length - suffix.length);
}

function resolveTargetValues(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(resolveTargetValues);
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const priority = ["types", "import", "default", "require", "node", "browser"];
    const ordered = [
      ...priority.filter((key) => key in record).map((key) => record[key]),
      ...Object.keys(record).filter((key) => !priority.includes(key)).map((key) => record[key]),
    ];
    return ordered.flatMap(resolveTargetValues);
  }
  return [];
}

function parseJsonc(filePath: string, text: string): any | null {
  try {
    const parsed = ts.parseConfigFileTextToJson(filePath, text);
    return parsed.error ? null : parsed.config;
  } catch {
    return null;
  }
}

function makeAliasEntries(value: unknown): Alias[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>)
    .map(([pattern, target]) => ({ pattern, targets: resolveTargetValues(target) }))
    .filter((entry) => entry.targets.length > 0);
}

function parseConfigScopes(configFiles: Map<string, string>): ConfigScope[] {
  const scopes: ConfigScope[] = [];
  const files = [...configFiles.entries()].map(([filePath, text]) => [normalizePath(filePath), text] as const);

  for (const [filePath, text] of files) {
    const directory = path.posix.dirname(filePath) === "." ? "" : path.posix.dirname(filePath);
    const basename = path.posix.basename(filePath).toLowerCase();

    if (/^(tsconfig|jsconfig).*\.json$/.test(basename)) {
      const config = parseJsonc(filePath, text);
      if (!config || typeof config !== "object") continue;
      const options = config.compilerOptions || {};
      const baseUrl = typeof options.baseUrl === "string"
        ? normalizePath(path.posix.join(directory, options.baseUrl))
        : directory;
      scopes.push({
        directory,
        baseUrl,
        aliases: makeAliasEntries(options.paths),
        packageImports: [],
        packageExports: [],
      });
    }

    if (basename === "package.json") {
      const config = parseJsonc(filePath, text);
      if (!config || typeof config !== "object") continue;
      scopes.push({
        directory,
        baseUrl: directory,
        aliases: [],
        packageImports: makeAliasEntries(config.imports),
        packageName: typeof config.name === "string" ? config.name : undefined,
        packageExports: makeAliasEntries(config.exports),
      });
    }

    if (basename === "go.mod") {
      const moduleMatch = text.match(/^\s*module\s+([^\s]+)\s*$/m);
      if (moduleMatch) {
        scopes.push({
          directory,
          baseUrl: directory,
          aliases: [],
          packageImports: [],
          packageExports: [],
          goModule: moduleMatch[1],
        });
      }
    }

    if (/^(vite|vitest|webpack|rollup)\.config\.[cm]?[jt]sx?$/.test(basename)) {
      const aliases: Alias[] = [];
      const stringAliasPattern = /(["'])([^"'\\s]+)\1\s*:\s*(["'])(\.{1,2}\/[^"']+)\3/g;
      for (const match of text.matchAll(stringAliasPattern)) {
        aliases.push({ pattern: match[2], targets: [match[4]] });
      }
      const pathResolvePattern = /(["'])([^"'\\s]+)\1\s*:\s*path\.resolve\([^,]+,\s*(["'])([^"']*)\3\s*\)/g;
      for (const match of text.matchAll(pathResolvePattern)) {
        aliases.push({ pattern: match[2], targets: [match[4] || "."] });
      }
      if (aliases.length) {
        scopes.push({ directory, baseUrl: directory, aliases, packageImports: [], packageExports: [] });
      }
    }
  }

  return scopes.sort((a, b) => b.directory.length - a.directory.length);
}

function packageRoot(specifier: string): string {
  if (!specifier || specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("#")) return "";
  const parts = specifier.split("/");
  if (specifier.startsWith("@")) return parts.length >= 2 ? parts.slice(0, 2).join("/") : "";
  return parts[0] || "";
}

export function createDependencyResolver(input: ResolverInput) {
  const fileSet = new Set([...input.filePaths].map(normalizePath).filter(Boolean));
  const sortedFiles = [...fileSet].sort();
  const dependencySet = new Set([...(input.dependencies || [])].map(String));
  const configEntries = input.configFiles instanceof Map
    ? input.configFiles
    : new Map(Object.entries(input.configFiles || {}));
  const scopes = parseConfigScopes(configEntries);
  const externalDependencies = input.externalDependencies || [];
  const javaPackageEntries = input.javaPackages instanceof Map
    ? input.javaPackages
    : new Map(Object.entries(input.javaPackages || {}));
  const javaFilesByPackage = new Map<string, string[]>();
  for (const [filePath, packageName] of javaPackageEntries) {
    const normalizedPath = normalizePath(filePath);
    if (!fileSet.has(normalizedPath) || !String(packageName || "").trim()) continue;
    const key = String(packageName).trim();
    const files = javaFilesByPackage.get(key) || [];
    files.push(normalizedPath);
    javaFilesByPackage.set(key, files);
  }
  for (const files of javaFilesByPackage.values()) files.sort();

  const cargoDirectories = [...configEntries.keys()]
    .map(normalizePath)
    .filter((filePath) => path.posix.basename(filePath).toLowerCase() === "cargo.toml")
    .map((filePath) => path.posix.dirname(filePath) === "." ? "" : path.posix.dirname(filePath))
    .sort((a, b) => b.length - a.length);
  const builtins = new Set(["assert", "buffer", "child_process", "crypto", "events", "fs", "http", "https", "module", "os", "path", "process", "querystring", "stream", "timers", "url", "util", "worker_threads", "zlib"]);

  function scopesFor(filePath: string): ConfigScope[] {
    const normalized = normalizePath(filePath);
    return scopes.filter((scope) => isWithinDirectory(normalized, scope.directory));
  }

  function findFile(basePath: string): string | null {
    const normalized = normalizePath(basePath);
    if (!normalized) return null;
    const candidates: string[] = [];
    const add = (candidate: string) => {
      const value = normalizePath(candidate);
      if (value && !candidates.includes(value)) candidates.push(value);
    };

    const extension = path.posix.extname(normalized).toLowerCase();
    if (extension) {
      add(normalized);
      const substitutions: Record<string, string[]> = {
        ".js": [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"],
        ".jsx": [".tsx", ".jsx", ".js", ".ts"],
        ".mjs": [".mts", ".mjs", ".js"],
        ".cjs": [".cts", ".cjs", ".js"],
      };
      for (const replacement of substitutions[extension] || []) {
        add(normalized.slice(0, -extension.length) + replacement);
      }
    } else {
      add(normalized);
      for (const ext of SOURCE_EXTENSIONS) add(normalized + ext);
      for (const indexFile of INDEX_FILES) add(path.posix.join(normalized, indexFile));
    }

    for (const candidate of candidates) {
      if (fileSet.has(candidate)) return candidate;
    }

    const packageFiles = sortedFiles.filter((file) => {
      const parent = path.posix.dirname(file);
      return parent === normalized && (file.endsWith(".go") || file.endsWith(".py")) && !file.endsWith("_test.go");
    });
    return packageFiles[0] || null;
  }


  function rustModuleDirectory(filePath: string): string {
    const directory = path.posix.dirname(filePath);
    const basename = path.posix.basename(filePath);
    if (/^(mod|lib|main)\.rs$/i.test(basename)) return directory === "." ? "" : directory;
    return normalizePath(path.posix.join(directory, basename.replace(/\.rs$/i, "")));
  }

  function findRustModule(baseDirectory: string, parts: string[]): string | null {
    if (!parts.length) return null;
    let directory = normalizePath(baseDirectory);
    for (const part of parts.slice(0, -1)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(part)) return null;
      directory = normalizePath(path.posix.join(directory, part));
    }
    const leaf = parts[parts.length - 1];
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(leaf)) return null;
    for (const candidate of [
      path.posix.join(directory, leaf + ".rs"),
      path.posix.join(directory, leaf, "mod.rs"),
    ]) {
      const normalized = normalizePath(candidate);
      if (fileSet.has(normalized)) return normalized;
    }
    return null;
  }

  function rustCrateRootFile(filePath: string): string | null {
    const normalized = normalizePath(filePath);
    const cargoDirectory = cargoDirectories.find((directory) => isWithinDirectory(normalized, directory));
    const rootsFor = (directory: string): string[] => {
      const result = [
        path.posix.join(directory, "src", "lib.rs"),
        path.posix.join(directory, "src", "main.rs"),
        path.posix.join(directory, "lib.rs"),
        path.posix.join(directory, "main.rs"),
      ].map(normalizePath);
      const binPrefix = path.posix.join(directory, "src", "bin") + "/";
      if (normalized.startsWith(binPrefix)) {
        const remainder = normalized.slice(binPrefix.length).split("/");
        const binRoot = remainder.length > 1
          ? path.posix.join(binPrefix, remainder[0] + ".rs")
          : path.posix.join(binPrefix, remainder[0]);
        result.unshift(normalizePath(binRoot));
      }
      return result;
    };

    if (cargoDirectory !== undefined) {
      const root = rootsFor(cargoDirectory).find((candidate) => fileSet.has(candidate));
      if (root) return root;
    }

    let directory = path.posix.dirname(normalized);
    while (directory && directory !== ".") {
      for (const candidate of [
        path.posix.join(directory, "lib.rs"),
        path.posix.join(directory, "main.rs"),
      ]) {
        const normalizedCandidate = normalizePath(candidate);
        if (fileSet.has(normalizedCandidate)) return normalizedCandidate;
      }
      const parent = path.posix.dirname(directory);
      if (parent === directory) break;
      directory = parent;
    }

    const sourceDirectory = normalized.split("/").includes("src")
      ? normalized.slice(0, normalized.indexOf("src") + 3).replace(/\/$/, "")
      : "";
    if (sourceDirectory) {
      for (const candidate of [
        path.posix.join(sourceDirectory, "lib.rs"),
        path.posix.join(sourceDirectory, "main.rs"),
      ]) {
        const normalizedCandidate = normalizePath(candidate);
        if (fileSet.has(normalizedCandidate)) return normalizedCandidate;
      }
    }
    return null;
  }

  function rustModuleOwnerFile(moduleDirectory: string, crateRoot: string | null): string | null {
    const normalized = normalizePath(moduleDirectory);
    if (crateRoot && path.posix.dirname(crateRoot) === normalized) return crateRoot;
    const basename = path.posix.basename(normalized);
    const parent = path.posix.dirname(normalized);
    for (const candidate of [
      path.posix.join(parent, basename + ".rs"),
      path.posix.join(parent, basename, "mod.rs"),
    ]) {
      const resolved = normalizePath(candidate);
      if (fileSet.has(resolved)) return resolved;
    }
    return null;
  }

  function resolveRustImport(fromPath: string, specifier: string, kind?: string): DependencyResolution | null {
    const from = normalizePath(fromPath);
    if (!from.toLowerCase().endsWith(".rs")) return null;
    const raw = String(specifier || "").trim();
    if (!raw) return null;

    if (kind === "module") {
      const target = findRustModule(rustModuleDirectory(from), [raw]);
      return target ? { kind: "file", path: target, via: "rust-module" } : null;
    }

    let value = raw.replace(/^::/, "");
    const groupStart = value.indexOf("::{");
    if (groupStart >= 0) value = value.slice(0, groupStart);
    value = value.replace(/::\*$/, "").replace(/^\{|\}$/g, "").trim();
    if (!value || value === "crate" || value === "self" || value === "super") {
      const root = rustCrateRootFile(from);
      const target = value === "self" ? from : root;
      return target ? { kind: "file", path: target, via: "rust-module" } : null;
    }

    const parts = value.split("::").filter(Boolean);
    if (!parts.length) return null;
    const crateRoot = rustCrateRootFile(from);
    const rootDirectory = crateRoot ? path.posix.dirname(crateRoot) : "";
    let baseDirectory = rootDirectory;
    let superCount = 0;
    let usesSelf = false;

    const usesCrate = parts[0] === "crate";
    if (usesCrate) {
      parts.shift();
    } else if (parts[0] === "self") {
      parts.shift();
      usesSelf = true;
      baseDirectory = rustModuleDirectory(from);
    } else {
      while (parts[0] === "super") {
        parts.shift();
        superCount += 1;
      }
      if (superCount) {
        baseDirectory = rustModuleDirectory(from);
        for (let count = 0; count < superCount; count += 1) {
          baseDirectory = path.posix.dirname(baseDirectory);
        }
      }
    }

    if (!parts.length) {
      const target = usesSelf ? from : superCount ? rustModuleOwnerFile(baseDirectory, crateRoot) : crateRoot;
      return target ? { kind: "file", path: target, via: "rust-module" } : null;
    }

    for (let length = parts.length; length > 0; length -= 1) {
      const target = findRustModule(baseDirectory, parts.slice(0, length));
      if (target) return { kind: "file", path: target, via: "rust-module" };
    }

    if (parts.length === 1 && (usesCrate || usesSelf || superCount > 0)) {
      const target = usesSelf
        ? from
        : superCount
          ? rustModuleOwnerFile(baseDirectory, crateRoot)
          : crateRoot;
      if (target) return { kind: "file", path: target, via: "rust-module" };
    }
    return null;
  }

  function javaFilesInPackage(packageName: string, fromPath: string): string[] {
    const normalizedPackage = packageName.replace(/\.\*$/, "").replace(/\.$/, "");
    const indexed = javaFilesByPackage.get(normalizedPackage);
    if (indexed) return indexed.filter((filePath) => filePath !== normalizePath(fromPath)).slice(0, 25);

    const packageDirectory = normalizedPackage.replace(/\./g, "/");
    return sortedFiles
      .filter((filePath) =>
        filePath.toLowerCase().endsWith(".java") &&
        (path.posix.dirname(filePath) === packageDirectory ||
          path.posix.dirname(filePath).endsWith("/" + packageDirectory))
      )
      .filter((filePath) => filePath !== normalizePath(fromPath))
      .slice(0, 25);
  }

  function resolveJavaImport(fromPath: string, specifier: string, kind?: string): DependencyResolution[] {
    const from = normalizePath(fromPath);
    if (!from.toLowerCase().endsWith(".java")) return [];
    const value = String(specifier || "").trim();
    if (!value) return [];

    if (kind === "package" || (kind !== "static-import" && value.endsWith(".*"))) {
      return javaFilesInPackage(value, from).map((filePath) => ({
        kind: "file" as const,
        path: filePath,
        via: "java-package" as const,
      }));
    }

    const parts = value.split(".").filter(Boolean);
    if (kind === "static-import" && parts.length > 1) parts.pop();
    for (let length = parts.length; length > 0; length -= 1) {
      const suffix = parts.slice(0, length).join("/") + ".java";
      const matches = sortedFiles.filter((filePath) =>
        filePath.toLowerCase().endsWith("/" + suffix.toLowerCase()) ||
        filePath.toLowerCase() === suffix.toLowerCase()
      );
      if (matches.length) {
        return matches
          .filter((filePath) => filePath !== from)
          .slice(0, 10)
          .map((filePath) => ({
            kind: "file" as const,
            path: filePath,
            via: "java-import" as const,
          }));
      }
    }
    return [];
  }

  function resolveMappedTargets(scope: ConfigScope, specifier: string, mappings: Alias[], via: "tsconfig-path" | "package-import"): DependencyResolution | null {
    const ordered = [...mappings].sort((a, b) => b.pattern.length - a.pattern.length);
    for (const mapping of ordered) {
      const capture = matchPattern(mapping.pattern, specifier);
      if (capture === null) continue;
      for (const target of mapping.targets) {
        const substituted = target.includes("*") ? target.replace("*", capture) : target;
        const candidate = findFile(path.posix.join(scope.baseUrl, substituted));
        if (candidate) return { kind: "file", path: candidate, via };
      }
    }
    return null;
  }

  function resolveGeneric(fromPath: string, specifier: string): DependencyResolution | null {
    const from = normalizePath(fromPath);
    const value = String(specifier || "").trim();
    if (!value) return null;

    if (value.startsWith("node:")) return { kind: "builtin", name: value.slice(5) };
    if (isBuiltin(value) || builtins.has(value)) return { kind: "builtin", name: value };

    const applicableScopes = scopesFor(from);
    const importerDirectory = path.posix.dirname(from);

    if (value.startsWith(".")) {
      const resolved = findFile(path.posix.join(importerDirectory, value));
      return resolved ? { kind: "file", path: resolved, via: "relative" } : null;
    }

    for (const scope of applicableScopes) {
      const mapped = resolveMappedTargets(scope, value, scope.aliases, "tsconfig-path");
      if (mapped) return mapped;

      if (value.startsWith("#")) {
        const mappedPackageImport = resolveMappedTargets(scope, value, scope.packageImports, "package-import");
        if (mappedPackageImport) return mappedPackageImport;
      }

      if (scope.packageName && (value === scope.packageName || value.startsWith(scope.packageName + "/"))) {
        const subpath = value === scope.packageName ? "." : "./" + value.slice(scope.packageName.length).replace(/^\/+/, "");
        const mappedSelfImport = resolveMappedTargets(scope, subpath, scope.packageExports, "package-import");
        if (mappedSelfImport) return mappedSelfImport;
      }

      const based = findFile(path.posix.join(scope.baseUrl, value));
      if (based) return { kind: "file", path: based, via: "base-url" };

      if (scope.goModule && (value === scope.goModule || value.startsWith(scope.goModule + "/"))) {
        const suffix = value === scope.goModule ? "." : value.slice(scope.goModule.length + 1);
        const moduleDirectory = normalizePath(path.posix.join(scope.directory, suffix));
        const target = findFile(moduleDirectory);
        if (target) return { kind: "file", path: target, via: "go-module" };
      }
    }

    if (/\.py$/i.test(from)) {
      const pythonLocal = findFile(value.replace(/\./g, "/"));
      if (pythonLocal) return { kind: "file", path: pythonLocal, via: "base-url" };
    }

    const root = packageRoot(value);
    if (root && dependencySet.has(root)) return { kind: "dependency", name: root, via: "package" };
    return null;
  }

  function resolveManifestDependency(fromPath: string, specifier: string, kind?: string): DependencyResolution[] {
    const from = normalizePath(fromPath);
    const value = String(specifier || "").trim();
    if (!value) return [];

    if (from.toLowerCase().endsWith(".rs")) {
      if (kind === "module") return [];
      const crate = value.replace(/^::/, "").split("::")[0].replace(/-/g, "_");
      return externalDependencies
        .filter((dependency) =>
          dependency.ecosystem === "rust" &&
          (dependency.packageName === crate || dependency.dependency.replace(/-/g, "_") === crate)
        )
        .map((dependency) => ({ kind: "dependency" as const, name: dependency.id, via: "manifest" as const }));
    }

    if (from.toLowerCase().endsWith(".java")) {
      if (kind === "package") return [];
      const importPath = kind === "static-import" && value.endsWith(".*")
        ? value.slice(0, -2)
        : value;
      return externalDependencies
        .filter((dependency) =>
          dependency.ecosystem === "java" &&
          dependency.packagePrefixes.some((prefix) =>
            importPath === prefix || importPath.startsWith(prefix + ".")
          )
        )
        .map((dependency) => ({ kind: "dependency" as const, name: dependency.id, via: "manifest" as const }));
    }
    return [];
  }

  function resolveAll(fromPath: string, specifier: string, kind?: string): DependencyResolution[] {
    const from = normalizePath(fromPath);
    if (from.toLowerCase().endsWith(".rs")) {
      const rust = resolveRustImport(from, specifier, kind);
      if (rust) return [rust];
      if (kind === "module") return [];
    }
    if (from.toLowerCase().endsWith(".java")) {
      const java = resolveJavaImport(from, specifier, kind);
      if (java.length) return java;
      if (kind === "package") return [];
    }
    const manifest = resolveManifestDependency(from, specifier, kind);
    if (manifest.length) return manifest;
    if (from.toLowerCase().endsWith(".java") && kind === "import" && String(specifier || "").endsWith(".*")) return [];
    const generic = resolveGeneric(fromPath, specifier);
    return generic ? [generic] : [];
  }

  function resolve(fromPath: string, specifier: string, kind?: string): DependencyResolution | null {
    return resolveAll(fromPath, specifier, kind)[0] || null;
  }

  return { resolve, resolveAll, filePaths: sortedFiles };
}
