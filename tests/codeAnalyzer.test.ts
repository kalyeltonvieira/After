import test from "node:test";
import assert from "node:assert/strict";
import { analyzeSource } from "../server/services/codeAnalyzer.js";

test("AST parses TS/TSX symbols, imports, calls, and exports", () => {
  const tsCode = `
import { useState } from 'react';
import { fetchUser } from './api';

export interface UserProps {
  id: string;
}

export function UserProfile({ id }: UserProps) {
  const [data, setData] = useState(null);
  fetchUser(id);
  return null;
}
`;
  const result = analyzeSource("src/components/UserProfile.tsx", tsCode);
  assert.equal(result.parser, "typescript");
  assert.equal(result.certainty, "KNOWN");
  assert.ok(result.symbols.some((s) => s.name === "UserProfile" && s.type === "component"));
  assert.ok(result.symbols.some((s) => s.name === "UserProps" && s.type === "interface"));
  assert.ok(result.imports.some((i) => i.specifier === "react"));
  assert.ok(result.imports.some((i) => i.specifier === "./api"));
  assert.ok(result.exports.includes("UserProfile"));
});

test("Python scanner parses definitions and imports", () => {
  const pyCode = `
from os import path
import requests

class DataIngestion:
    def __init__(self):
        pass

def process_batch(items):
    return len(items)
`;
  const result = analyzeSource("ingest.py", pyCode);
  assert.equal(result.parser, "python");
  assert.equal(result.certainty, "INFERRED");
  assert.ok(result.symbols.some((s) => s.name === "DataIngestion" && s.type === "class"));
  assert.ok(result.symbols.some((s) => s.name === "process_batch" && s.type === "function"));
  assert.ok(result.imports.some((i) => i.specifier === "os"));
  assert.ok(result.imports.some((i) => i.specifier === "requests"));
  assert.ok(result.exports.includes("DataIngestion"));
  assert.ok(result.exports.includes("process_batch"));
});

test("Go scanner parses functions, structs, and imports", () => {
  const goCode = `
package main

import (
  "fmt"
  "net/http"
)

type ServerConfig struct {
  Port int
}

func StartServer(cfg ServerConfig) {
  fmt.Println(cfg.Port)
}
`;
  const result = analyzeSource("main.go", goCode);
  assert.equal(result.parser, "go");
  assert.equal(result.certainty, "INFERRED");
  assert.ok(result.symbols.some((s) => s.name === "StartServer" && s.type === "function" && s.exported));
  assert.ok(result.symbols.some((s) => s.name === "ServerConfig" && s.type === "class" && s.exported));
  assert.ok(result.imports.some((i) => i.specifier === "fmt"));
  assert.ok(result.imports.some((i) => i.specifier === "net/http"));
  assert.ok(result.exports.includes("StartServer"));
});

test("Python scanner finds methods and async multiline definitions without reading comments or strings", () => {
  const source = [
    '"""',
    'def FakeFromDocstring():',
    '    pass',
    '"""',
    '# class Hidden:',
    'class Service:',
    '    def load(',
    '        self,',
    '        item,',
    '    ):',
    '        return item',
    '    async def persist(self, item):',
    '        return item',
  ].join("\n");

  const result = analyzeSource("service.py", source);
  assert.equal(result.certainty, "INFERRED");
  assert.ok(result.symbols.some((symbol) => symbol.name === "Service" && symbol.type === "class"));
  assert.ok(result.symbols.some((symbol) => symbol.name === "load" && symbol.type === "function"));
  assert.ok(result.symbols.some((symbol) => symbol.name === "persist" && symbol.type === "function"));
  assert.ok(!result.symbols.some((symbol) => symbol.name === "FakeFromDocstring" || symbol.name === "Hidden"));
  assert.ok((result.symbols.find((symbol) => symbol.name === "load")?.endLine || 0) > 7);
  assert.ok(result.exports.includes("Service"));
  assert.ok(!result.exports.includes("load"));
});

test("Python scanner detects multiple and relative imports", () => {
  const source = [
    "import os, pathlib as path",
    "from .helpers import (",
    "    load,",
    "    save,",
    ")",
  ].join("\n");

  const result = analyzeSource("package/service.py", source);
  assert.ok(result.imports.some((item) => item.specifier === "os"));
  assert.ok(result.imports.some((item) => item.specifier === "pathlib"));
  assert.ok(result.imports.some((item) => item.specifier === ".helpers"));
});

test("Go scanner finds receiver methods and ignores comments and string literals", () => {
  const source = [
    "package main",
    "",
    "/*",
    "func HiddenFromBlockComment() {}",
    "*/",
    "import (",
    '    "fmt"',
    '    logpkg "log"',
    ")",
    'import "net/http"',
    "",
    "type Service struct {",
    "    name string",
    "}",
    "",
    "func (s *Service) Start(",
    "    port int,",
    ") {",
    '    raw := "func HiddenFromString() {}"',
    "    // func HiddenFromLineComment() {}",
    "    fmt.Println(s.name, port, raw)",
    "}",
  ].join("\n");

  const result = analyzeSource("service.go", source);
  assert.equal(result.certainty, "INFERRED");
  assert.ok(result.symbols.some((symbol) => symbol.name === "Service" && symbol.type === "class"));
  assert.ok(result.symbols.some((symbol) => symbol.name === "Start" && symbol.type === "function" && symbol.exported));
  assert.ok(!result.symbols.some((symbol) => /Hidden/.test(symbol.name)));
  assert.ok(result.imports.some((item) => item.specifier === "fmt"));
  assert.ok(result.imports.some((item) => item.specifier === "log"));
  assert.ok(result.imports.some((item) => item.specifier === "net/http"));
  assert.ok((result.symbols.find((symbol) => symbol.name === "Start")?.endLine || 0) > 15);
});


test("TypeScript analyzer records static re-exports and dynamic imports", () => {
  const source = [
    "export { useAuth } from './auth/index.js';",
    "export * from './shared/types.js';",
    "const loader = import('./lazy/feature.js');",
  ].join("\n");

  const result = analyzeSource("src/index.ts", source);
  assert.ok(result.imports.some((item) => item.specifier === "./auth/index.js" && item.kind === "export"));
  assert.ok(result.imports.some((item) => item.specifier === "./shared/types.js" && item.kind === "export"));
  assert.ok(result.imports.some((item) => item.specifier === "./lazy/feature.js" && item.kind === "import"));
});
