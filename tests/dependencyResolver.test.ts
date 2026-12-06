import test from "node:test";
import assert from "node:assert/strict";
import { createDependencyResolver } from "../server/services/dependencyResolver.js";

test("resolves TypeScript paths aliases and extensionless directory indexes", () => {
  const resolver = createDependencyResolver({
    filePaths: [
      "src/pages/Home.tsx",
      "src/components/Button.tsx",
      "src/features/auth/index.ts",
      "src/features/auth/session.ts",
    ],
    dependencies: ["react"],
    configFiles: {
      "tsconfig.json": `{
  // JSONC comments are valid in TypeScript configuration files.
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["./src/*"]
    }
  }
}`,
    },
  });

  assert.deepEqual(resolver.resolve("src/pages/Home.tsx", "@/components/Button"), {
    kind: "file",
    path: "src/components/Button.tsx",
    via: "tsconfig-path",
  });
  assert.deepEqual(resolver.resolve("src/pages/Home.tsx", "@/features/auth"), {
    kind: "file",
    path: "src/features/auth/index.ts",
    via: "tsconfig-path",
  });
});

test("resolves extension substitution for relative imports and baseUrl imports", () => {
  const resolver = createDependencyResolver({
    filePaths: ["src/app/main.ts", "src/app/helpers.ts", "src/shared/date.ts"],
    configFiles: {
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          baseUrl: ".",
        },
      }),
    },
  });

  assert.deepEqual(resolver.resolve("src/app/main.ts", "./helpers.js"), {
    kind: "file",
    path: "src/app/helpers.ts",
    via: "relative",
  });
  assert.deepEqual(resolver.resolve("src/app/main.ts", "src/shared/date"), {
    kind: "file",
    path: "src/shared/date.ts",
    via: "base-url",
  });
});

test("resolves private package imports and package self-reference exports", () => {
  const resolver = createDependencyResolver({
    filePaths: ["src/internal/logger.ts", "src/public/index.ts", "src/public/utils/date.ts"],
    configFiles: {
      "package.json": JSON.stringify({
        name: "after-app",
        imports: {
          "#internal/*": "./src/internal/*.ts",
        },
        exports: {
          ".": "./src/public/index.ts",
          "./utils/*": "./src/public/utils/*.ts",
        },
      }),
    },
  });

  assert.deepEqual(resolver.resolve("src/main.ts", "#internal/logger"), {
    kind: "file",
    path: "src/internal/logger.ts",
    via: "package-import",
  });
  assert.deepEqual(resolver.resolve("src/main.ts", "after-app"), {
    kind: "file",
    path: "src/public/index.ts",
    via: "package-import",
  });
  assert.deepEqual(resolver.resolve("src/main.ts", "after-app/utils/date"), {
    kind: "file",
    path: "src/public/utils/date.ts",
    via: "package-import",
  });
});

test("resolves scoped external packages and ignores built-in Node modules", () => {
  const resolver = createDependencyResolver({
    filePaths: ["src/main.ts"],
    dependencies: ["react", "@scope/core"],
  });

  assert.deepEqual(resolver.resolve("src/main.ts", "react/jsx-runtime"), {
    kind: "dependency",
    name: "react",
    via: "package",
  });
  assert.deepEqual(resolver.resolve("src/main.ts", "@scope/core/internal"), {
    kind: "dependency",
    name: "@scope/core",
    via: "package",
  });
  assert.deepEqual(resolver.resolve("src/main.ts", "node:fs"), {
    kind: "builtin",
    name: "fs",
  });
  assert.deepEqual(resolver.resolve("src/main.ts", "path"), {
    kind: "builtin",
    name: "path",
  });
});

test("resolves Go module imports to repository package files", () => {
  const resolver = createDependencyResolver({
    filePaths: ["cmd/server/main.go", "internal/auth/auth.go"],
    configFiles: {
      "go.mod": "module example.com/after\n\ngo 1.22\n",
    },
  });

  assert.deepEqual(resolver.resolve("cmd/server/main.go", "example.com/after/internal/auth"), {
    kind: "file",
    path: "internal/auth/auth.go",
    via: "go-module",
  });
});

test("uses nested TypeScript configuration scopes for workspace packages", () => {
  const resolver = createDependencyResolver({
    filePaths: ["apps/web/src/main.ts", "apps/web/src/ui/Button.tsx", "packages/core/src/index.ts"],
    configFiles: {
      "tsconfig.json": JSON.stringify({
        compilerOptions: { paths: { "@core/*": ["./packages/core/src/*"] } },
      }),
      "apps/web/tsconfig.json": JSON.stringify({
        compilerOptions: { baseUrl: ".", paths: { "@web/*": ["./src/*"] } },
      }),
    },
  });

  assert.deepEqual(resolver.resolve("apps/web/src/main.ts", "@web/ui/Button"), {
    kind: "file",
    path: "apps/web/src/ui/Button.tsx",
    via: "tsconfig-path",
  });
  assert.deepEqual(resolver.resolve("apps/web/src/main.ts", "@core/index"), {
    kind: "file",
    path: "packages/core/src/index.ts",
    via: "tsconfig-path",
  });
});
