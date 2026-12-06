import test from "node:test";
import assert from "node:assert/strict";
import { parseManifestDependencies } from "../server/services/manifestDependencies.js";

test("parses Cargo.toml dependencies, aliases, target scopes, and workspace inheritance", () => {
  const dependencies = parseManifestDependencies({
    "Cargo.toml": [
      '[package]',
      'name = "after-service"',
      'version = "0.1.0"',
      '',
      '[workspace.dependencies]',
      'serde = { version = "1.0", features = ["derive"] }',
      '',
      '[dependencies]',
      'tokio = { version = "1.38", features = ["full"] }',
      'json_alias = { package = "serde_json", version = "1.0" }',
      'serde = { workspace = true }',
      'local_core = { path = "../core" }',
      '',
      '[dev-dependencies]',
      'pretty_assertions = "1.4"',
      '',
      '[build-dependencies]',
      'cc = "1.0"',
      '',
      '[target."cfg(windows)".dependencies]',
      'windows = "0.58"',
      '',
      '[dependencies.uuid]',
      'version = "1.8"',
      'features = ["v4"]',
    ].join("\n"),
  });

  assert.ok(dependencies.some((item) =>
    item.ecosystem === "rust" && item.dependency === "tokio" && item.version === "1.38" && item.scope === "production"
  ));
  assert.ok(dependencies.some((item) =>
    item.ecosystem === "rust" && item.dependency === "json_alias" && item.packageName === "serde_json"
  ));
  assert.ok(dependencies.some((item) =>
    item.ecosystem === "rust" && item.dependency === "serde" && item.version === "1.0"
  ));
  assert.ok(dependencies.some((item) =>
    item.ecosystem === "rust" && item.dependency === "pretty_assertions" && item.scope === "development"
  ));
  assert.ok(dependencies.some((item) =>
    item.ecosystem === "rust" && item.dependency === "cc" && item.scope === "build"
  ));
  assert.ok(dependencies.some((item) =>
    item.ecosystem === "rust" && item.dependency === "windows"
  ));
  assert.ok(dependencies.some((item) =>
    item.ecosystem === "rust" && item.dependency === "uuid" && item.version === "1.8"
  ));
  assert.ok(!dependencies.some((item) => item.dependency === "local_core"));
});

test("parses Maven project dependencies, versions, and scopes without including optional ones", () => {
  const dependencies = parseManifestDependencies({
    "service/pom.xml": `
      <project>
        <dependencies>
          <dependency>
            <groupId>org.slf4j</groupId>
            <artifactId>slf4j-api</artifactId>
            <version>2.0.13</version>
          </dependency>
          <dependency>
            <groupId>org.junit.jupiter</groupId>
            <artifactId>junit-jupiter</artifactId>
            <version>5.10.2</version>
            <scope>test</scope>
          </dependency>
          <dependency>
            <groupId>com.example</groupId>
            <artifactId>optional-helper</artifactId>
            <optional>true</optional>
          </dependency>
        </dependencies>
      </project>
    `,
  });

  assert.ok(dependencies.some((item) =>
    item.ecosystem === "java" && item.name === "org.slf4j:slf4j-api" && item.version === "2.0.13" && item.scope === "compile"
  ));
  assert.ok(dependencies.some((item) =>
    item.ecosystem === "java" && item.name === "org.junit.jupiter:junit-jupiter" && item.scope === "test"
  ));
  assert.ok(!dependencies.some((item) => item.artifactId === "optional-helper"));
});

test("parses Gradle Groovy, Kotlin DSL, map notation, and version catalog aliases", () => {
  const dependencies = parseManifestDependencies({
    "app/build.gradle": `
      dependencies {
        implementation 'org.apache.commons:commons-lang3:3.14.0'
        testImplementation("org.junit.jupiter:junit-jupiter:5.10.2")
        compileOnly group: 'javax.annotation', name: 'javax.annotation-api', version: '1.3.2'
      }
    `,
    "gradle/libs.versions.toml": `
      [versions]
      okhttp = "4.12.0"

      [libraries]
      okhttp = { module = "com.squareup.okhttp3:okhttp", version.ref = "okhttp" }
      guava = "com.google.guava:guava:33.2.1-jre"
    `,
    "core/build.gradle.kts": `
      dependencies {
        implementation("io.ktor:ktor-client-core:2.3.12")
      }
    `,
  });

  assert.ok(dependencies.some((item) =>
    item.name === "org.apache.commons:commons-lang3" && item.version === "3.14.0" && item.scope === "implementation"
  ));
  assert.ok(dependencies.some((item) =>
    item.name === "org.junit.jupiter:junit-jupiter" && item.scope === "testImplementation"
  ));
  assert.ok(dependencies.some((item) =>
    item.name === "javax.annotation:javax.annotation-api" && item.version === "1.3.2" && item.scope === "compileOnly"
  ));
  assert.ok(dependencies.some((item) =>
    item.name === "com.squareup.okhttp3:okhttp" && item.version === "4.12.0"
  ));
  assert.ok(dependencies.some((item) =>
    item.name === "com.google.guava:guava" && item.version === "33.2.1-jre"
  ));
  assert.ok(dependencies.some((item) =>
    item.name === "io.ktor:ktor-client-core" && item.version === "2.3.12"
  ));
});


test("uses Maven dependencyManagement versions without treating managed-only entries as dependencies", () => {
  const dependencies = parseManifestDependencies({
    "pom.xml": `
      <project>
        <dependencyManagement>
          <dependencies>
            <dependency>
              <groupId>org.example</groupId>
              <artifactId>shared-api</artifactId>
              <version>4.2.0</version>
            </dependency>
            <dependency>
              <groupId>org.example</groupId>
              <artifactId>managed-only</artifactId>
              <version>9.0.0</version>
            </dependency>
          </dependencies>
        </dependencyManagement>
        <dependencies>
          <dependency>
            <groupId>org.example</groupId>
            <artifactId>shared-api</artifactId>
          </dependency>
        </dependencies>
      </project>
    `,
  });

  assert.equal(dependencies.length, 1);
  assert.equal(dependencies[0].name, "org.example:shared-api");
  assert.equal(dependencies[0].version, "4.2.0");
});

test("uses Cargo.lock and Gradle dependency lockfiles as resolved package versions", () => {
  const dependencies = parseManifestDependencies({
    "Cargo.toml": '[dependencies]\nserde = "1.0"',
    "Cargo.lock": [
      '[[package]]',
      'name = "serde"',
      'version = "1.0.190"',
      'source = "registry+https://github.com/rust-lang/crates.io-index"',
    ].join("\n"),
    "app/build.gradle.kts": 'dependencies { implementation("org.example:locked-lib:1.+") }',
    "app/gradle.lockfile": "org.example:locked-lib:2.4.1=compileClasspath,runtimeClasspath",
  });

  const rust = dependencies.find((item) => item.ecosystem === "rust" && item.name === "serde");
  const java = dependencies.find((item) => item.ecosystem === "java" && item.name === "org.example:locked-lib");
  assert.deepEqual(rust?.resolvedVersions, ["1.0.190"]);
  assert.deepEqual(java?.resolvedVersions, ["2.4.1"]);
});
