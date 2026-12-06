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


test("resolves Rust module declarations and crate, self, and super paths", () => {
  const resolver = createDependencyResolver({
    filePaths: [
      "Cargo.toml",
      "src/lib.rs",
      "src/models.rs",
      "src/models/user.rs",
      "src/models/admin/mod.rs",
      "src/models/admin/permissions.rs",
    ],
    configFiles: {
      "Cargo.toml": "[package]\nname = \"after-core\"\nversion = \"0.1.0\"\n",
    },
  });

  assert.deepEqual(resolver.resolveAll("src/lib.rs", "models", "module"), [{
    kind: "file",
    path: "src/models.rs",
    via: "rust-module",
  }]);
  assert.deepEqual(resolver.resolve("src/lib.rs", "crate::models::User"), {
    kind: "file",
    path: "src/models.rs",
    via: "rust-module",
  });
  assert.deepEqual(resolver.resolve("src/models.rs", "user", "module"), {
    kind: "file",
    path: "src/models/user.rs",
    via: "rust-module",
  });
  assert.deepEqual(resolver.resolve("src/models/user.rs", "super::Model"), {
    kind: "file",
    path: "src/models.rs",
    via: "rust-module",
  });
  assert.deepEqual(resolver.resolve("src/models/admin/mod.rs", "crate::models::admin::permissions::Access"), {
    kind: "file",
    path: "src/models/admin/permissions.rs",
    via: "rust-module",
  });
});

test("resolves Java qualified and static imports across Maven-style source roots", () => {
  const resolver = createDependencyResolver({
    filePaths: [
      "app/src/main/java/com/acme/domain/User.java",
      "app/src/main/java/com/acme/domain/Address.java",
      "app/src/main/java/com/acme/service/UserService.java",
      "other/src/main/java/com/acme/domain/Account.java",
    ],
    javaPackages: {
      "app/src/main/java/com/acme/domain/User.java": "com.acme.domain",
      "app/src/main/java/com/acme/domain/Address.java": "com.acme.domain",
      "app/src/main/java/com/acme/service/UserService.java": "com.acme.service",
      "other/src/main/java/com/acme/domain/Account.java": "com.acme.domain",
    },
  });

  assert.deepEqual(resolver.resolveAll(
    "app/src/main/java/com/acme/service/UserService.java",
    "com.acme.domain.User",
    "import",
  ), [{
    kind: "file",
    path: "app/src/main/java/com/acme/domain/User.java",
    via: "java-import",
  }]);

  assert.deepEqual(resolver.resolveAll(
    "app/src/main/java/com/acme/service/UserService.java",
    "com.acme.domain.User.create",
    "static-import",
  ), [{
    kind: "file",
    path: "app/src/main/java/com/acme/domain/User.java",
    via: "java-import",
  }]);

  const packageFiles = resolver.resolveAll(
    "app/src/main/java/com/acme/domain/User.java",
    "com.acme.domain",
    "package",
  );
  assert.deepEqual(packageFiles.map((item) => item.kind === "file" ? item.path : ""), [
    "app/src/main/java/com/acme/domain/Address.java",
    "other/src/main/java/com/acme/domain/Account.java",
  ]);
});

test("resolves Java wildcard imports to the matching package files", () => {
  const resolver = createDependencyResolver({
    filePaths: [
      "src/main/java/org/example/api/Controller.java",
      "src/main/java/org/example/api/Request.java",
      "src/main/java/org/example/api/Response.java",
      "src/main/java/org/example/service/Service.java",
    ],
    javaPackages: {
      "src/main/java/org/example/api/Controller.java": "org.example.api",
      "src/main/java/org/example/api/Request.java": "org.example.api",
      "src/main/java/org/example/api/Response.java": "org.example.api",
      "src/main/java/org/example/service/Service.java": "org.example.service",
    },
  });

  assert.deepEqual(
    resolver.resolveAll("src/main/java/org/example/service/Service.java", "org.example.api.*", "import")
      .map((item) => item.kind === "file" ? item.path : ""),
    [
      "src/main/java/org/example/api/Controller.java",
      "src/main/java/org/example/api/Request.java",
      "src/main/java/org/example/api/Response.java",
    ],
  );
});


test("resolves Java static wildcard imports to their declaring class", () => {
  const resolver = createDependencyResolver({
    filePaths: [
      "src/main/java/com/acme/domain/User.java",
      "src/main/java/com/acme/service/UserService.java",
    ],
  });

  assert.deepEqual(resolver.resolveAll(
    "src/main/java/com/acme/service/UserService.java",
    "com.acme.domain.User.*",
    "static-import",
  ), [{
    kind: "file",
    path: "src/main/java/com/acme/domain/User.java",
    via: "java-import",
  }]);
});


test("resolves Rust imports to Cargo dependencies, including package aliases", () => {
  const resolver = createDependencyResolver({
    filePaths: ["src/lib.rs"],
    externalDependencies: [
      {
        id: "dep_rust_tokio",
        ecosystem: "rust",
        name: "tokio",
        dependency: "tokio",
        packageName: "tokio",
        version: "1.38",
        scope: "production",
        manifestPath: "Cargo.toml",
        packagePrefixes: ["tokio"],
        sourceKind: "cargo",
      },
      {
        id: "dep_rust_serde_json",
        ecosystem: "rust",
        name: "serde_json",
        dependency: "json_alias",
        packageName: "serde_json",
        version: "1.0",
        scope: "production",
        manifestPath: "Cargo.toml",
        packagePrefixes: ["json_alias", "serde_json"],
        sourceKind: "cargo",
      },
    ],
  });

  assert.deepEqual(resolver.resolveAll("src/lib.rs", "tokio::runtime::Runtime", "import"), [{
    kind: "dependency",
    name: "dep_rust_tokio",
    via: "manifest",
  }]);
  assert.deepEqual(resolver.resolveAll("src/lib.rs", "serde_json::Value", "import"), [{
    kind: "dependency",
    name: "dep_rust_serde_json",
    via: "manifest",
  }]);
});

test("resolves Java imports to Maven and Gradle dependencies by package prefix", () => {
  const resolver = createDependencyResolver({
    filePaths: ["src/main/java/com/acme/App.java"],
    externalDependencies: [
      {
        id: "dep_java_org_slf4j_slf4j_api",
        ecosystem: "java",
        name: "org.slf4j:slf4j-api",
        dependency: "org.slf4j:slf4j-api",
        groupId: "org.slf4j",
        artifactId: "slf4j-api",
        version: "2.0.13",
        scope: "compile",
        manifestPath: "pom.xml",
        packagePrefixes: ["org.slf4j", "slf4j.api"],
        sourceKind: "maven",
      },
    ],
  });

  assert.deepEqual(resolver.resolveAll(
    "src/main/java/com/acme/App.java",
    "org.slf4j.LoggerFactory",
    "import",
  ), [{
    kind: "dependency",
    name: "dep_java_org_slf4j_slf4j_api",
    via: "manifest",
  }]);
});


test("keeps Cargo package aliases resolvable by the alias used in Rust imports", () => {
  const resolver = createDependencyResolver({
    filePaths: ["src/lib.rs"],
    externalDependencies: [{
      id: "dep_rust_serde_alias",
      ecosystem: "rust",
      name: "serde-json",
      dependency: "json_alias",
      packageName: "serde_json",
      version: "1.0",
      scope: "production",
      manifestPath: "Cargo.toml",
      packagePrefixes: ["json_alias", "serde_json"],
      sourceKind: "cargo",
    }],
  });

  assert.deepEqual(resolver.resolveAll("src/lib.rs", "json_alias::Value", "import"), [{
    kind: "dependency",
    name: "dep_rust_serde_alias",
    via: "manifest",
  }]);
});
