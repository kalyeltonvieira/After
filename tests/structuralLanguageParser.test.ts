import test from "node:test";
import assert from "node:assert/strict";
import { analyzeSource } from "../server/services/codeAnalyzer.js";

test("Rust analyzer detects modules, traits, structs, enums, aliases, and methods", () => {
  const source = [
    "use std::{collections::HashMap, fmt::Debug};",
    "pub mod storage {",
    "  pub trait Repository {",
    "    fn load(&self, id: u64) -> Option<String>;",
    "  }",
    "  pub struct Store {",
    "    entries: HashMap<String, String>,",
    "  }",
    "  impl Store {",
    "    pub async fn find(&self, key: &str) -> Option<String> {",
    '      let fake = r#"fn HiddenFromRawString() {}"#;',
    "      /* fn HiddenFromComment() {} */",
    "      self.entries.get(key).cloned()",
    "    }",
    "  }",
    "  pub enum State { Ready, Failed }",
    "  pub type StoreId = u64;",
    "}",
  ].join("\n");

  const result = analyzeSource("src/storage.rs", source);
  assert.equal(result.parser, "rust");
  assert.equal(result.certainty, "INFERRED");
  assert.ok(result.symbols.some((item) => item.name === "storage" && item.type === "type" && item.exported));
  assert.ok(result.symbols.some((item) => item.name === "Repository" && item.type === "interface" && item.exported));
  assert.ok(result.symbols.some((item) => item.name === "Store" && item.type === "class" && item.exported));
  assert.ok(result.symbols.some((item) => item.name === "find" && item.type === "function" && item.exported));
  assert.ok(result.symbols.some((item) => item.name === "State" && item.type === "type" && item.exported));
  assert.ok(result.symbols.some((item) => item.name === "StoreId" && item.type === "type" && item.exported));
  assert.ok(result.imports.some((item) => item.specifier === "std::collections::HashMap"));
  assert.ok(result.imports.some((item) => item.specifier === "std::fmt::Debug"));
  assert.ok(!result.symbols.some((item) => /Hidden/.test(item.name)));
  assert.ok((result.symbols.find((item) => item.name === "find")?.endLine || 0) >= 14);
});

test("Rust analyzer handles visibility modifiers, nested comments, and lifetime syntax", () => {
  const source = [
    "struct PrivateItem;",
    "pub(crate) struct VisibleInsideCrate;",
    "impl PrivateItem {",
    "    pub fn borrow<'a>(&'a self) -> &'a str {",
    "        /* outer /* nested */ comment */",
    '        "fn FakeFromString() {}"',
    "    }",
    "}",
  ].join("\n");

  const result = analyzeSource("src/lib.rs", source);
  assert.ok(result.symbols.some((item) => item.name === "PrivateItem" && !item.exported));
  assert.ok(result.symbols.some((item) => item.name === "VisibleInsideCrate" && item.exported));
  assert.ok(result.symbols.some((item) => item.name === "borrow" && item.exported));
  assert.ok(!result.symbols.some((item) => item.name === "FakeFromString"));
});

test("Java analyzer detects classes, interfaces, methods, constructors, and static imports", () => {
  const source = [
    "package example.service;",
    "import java.util.List;",
    "import static java.util.Collections.emptyList;",
    "public interface Repository {",
    "  List<String> load(String key);",
    "}",
    "public class Service implements Repository {",
    "  public Service() {}",
    "  @Override",
    "  public List<String> load(String key) {",
    '    String fake = "class Hidden {} void hidden() {}";',
    "    helper();",
    "    System.out.println(key);",
    "    return emptyList();",
    "  }",
    "  private void helper() {}",
    "}",
  ].join("\n");

  const result = analyzeSource("src/Service.java", source);
  assert.equal(result.parser, "java");
  assert.equal(result.certainty, "INFERRED");
  assert.ok(result.symbols.some((item) => item.name === "Repository" && item.type === "interface" && item.exported));
  assert.ok(result.symbols.some((item) => item.name === "Service" && item.type === "class" && item.exported));
  assert.ok(result.symbols.some((item) => item.name === "Service" && item.type === "function"));
  assert.ok(result.symbols.some((item) => item.name === "load" && item.type === "function" && item.exported));
  assert.ok(result.symbols.some((item) => item.name === "helper" && item.type === "function" && !item.exported));
  assert.ok(result.imports.some((item) => item.specifier === "java.util.List"));
  assert.ok(result.imports.some((item) => item.specifier === "java.util.Collections.emptyList"));
  assert.ok(!result.symbols.some((item) => /Hidden|hidden/.test(item.name)));
  assert.ok(result.symbols.some((item) => item.name === "load" && item.endLine >= 15));
});

test("Java analyzer ignores methods and classes inside comments and text blocks", () => {
  const source = [
    "public class ParserExample {",
    "  /* public class CommentedOut { void fake() {} } */",
    '  String text = """',
    "      public class TextBlockFake {",
    "        void pretend() {}",
    "      }",
    '      """;',
    "  public void realMethod() {}",
    "}",
  ].join("\n");

  const result = analyzeSource("ParserExample.java", source);
  assert.ok(result.symbols.some((item) => item.name === "ParserExample" && item.type === "class"));
  assert.ok(result.symbols.some((item) => item.name === "realMethod" && item.type === "function"));
  assert.ok(!result.symbols.some((item) => /CommentedOut|fake|TextBlockFake|pretend/.test(item.name)));
});


test("Rust analyzer records external module declarations as graph imports", () => {
  const result = analyzeSource("src/lib.rs", [
    "mod models;",
    "pub use crate::models::User;",
    "mod routes;",
  ].join("\n"));

  assert.ok(result.imports.some((item) => item.specifier === "models" && item.kind === "module"));
  assert.ok(result.imports.some((item) => item.specifier === "routes" && item.kind === "module"));
  assert.ok(result.imports.some((item) => item.specifier === "crate::models::User" && item.kind === "import"));
});

test("Java analyzer exposes package membership and distinguishes static imports", () => {
  const result = analyzeSource("src/main/java/com/acme/UserService.java", [
    "package com.acme.service;",
    "import com.acme.domain.User;",
    "import static com.acme.domain.User.create;",
    "public class UserService {}",
  ].join("\n"));

  assert.equal(result.packageName, "com.acme.service");
  assert.ok(result.imports.some((item) => item.specifier === "com.acme.service" && item.kind === "package"));
  assert.ok(result.imports.some((item) => item.specifier === "com.acme.domain.User" && item.kind === "import"));
  assert.ok(result.imports.some((item) => item.specifier === "com.acme.domain.User.create" && item.kind === "static-import"));
});


test("Rust analyzer expands nested grouped imports into individual module paths", () => {
  const result = analyzeSource("src/lib.rs", [
    "use crate::{models::{User, UserId}, services::UserService};",
  ].join("\n"));

  assert.ok(result.imports.some((item) => item.specifier === "crate::models::User"));
  assert.ok(result.imports.some((item) => item.specifier === "crate::models::UserId"));
  assert.ok(result.imports.some((item) => item.specifier === "crate::services::UserService"));
});
