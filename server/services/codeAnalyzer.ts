import * as ts from "typescript";

export type Certainty = "KNOWN" | "INFERRED" | "UNKNOWN";

export interface CodeSymbol {
  name: string;
  type: "function" | "class" | "component" | "interface" | "type" | "variable";
  line: number;
  endLine: number;
  exported: boolean;
}

export interface CodeImport {
  specifier: string;
  line: number;
  kind: "import" | "require" | "export";
}

export interface CodeCall {
  callee: string;
  line: number;
}

export interface CodeAnalysis {
  path: string;
  language: string;
  parser: "typescript" | "python" | "go" | "heuristic";
  symbols: CodeSymbol[];
  imports: CodeImport[];
  exports: string[];
  calls?: CodeCall[];
  certainty: Certainty;
  evidence: string[];
}

const detectLanguage = (p: string) => {
  const ext = p.toLowerCase().split(".").pop();
  switch (ext) {
    case "tsx":
      return "TypeScript React";
    case "ts":
      return "TypeScript";
    case "jsx":
      return "JavaScript React";
    case "js":
      return "JavaScript";
    case "py":
      return "Python";
    case "go":
      return "Go";
    case "rs":
      return "Rust";
    case "java":
      return "Java";
    case "json":
      return "JSON";
    default:
      return ext || "unknown";
  }
};

const lineOf = (s: string, p: number) => s.slice(0, p).split("\n").length;

const dedupe = <T>(arr: T[]): T[] => {
  const seen = new Set<string>();
  return arr.filter((x) => {
    const k = JSON.stringify(x);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

function tsAnalyze(path: string, source: string): CodeAnalysis {
  const kind = /\.tsx$/i.test(path)
    ? ts.ScriptKind.TSX
    : /\.jsx$/i.test(path)
    ? ts.ScriptKind.JSX
    : /\.ts$/i.test(path)
    ? ts.ScriptKind.TS
    : ts.ScriptKind.JS;

  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind);
  const symbols: CodeSymbol[] = [];
  const imports: CodeImport[] = [];
  const calls: CodeCall[] = [];
  const exports = new Set<string>();

  const isExp = (n: ts.Node) =>
    Boolean((n as any).modifiers?.some((m: any) => m.kind === ts.SyntaxKind.ExportKeyword));

  const visit = (n: ts.Node) => {
    const line = lineOf(source, n.getStart(file));
    const endLine = lineOf(source, n.getEnd());

    if (ts.isFunctionDeclaration(n) && n.name) {
      const isComponent = /^[A-Z]/.test(n.name.text);
      symbols.push({
        name: n.name.text,
        type: isComponent ? "component" : "function",
        line,
        endLine,
        exported: isExp(n),
      });
    } else if (ts.isClassDeclaration(n) && n.name) {
      symbols.push({
        name: n.name.text,
        type: "class",
        line,
        endLine,
        exported: isExp(n),
      });
    } else if (ts.isInterfaceDeclaration(n)) {
      symbols.push({
        name: n.name.text,
        type: "interface",
        line,
        endLine,
        exported: isExp(n),
      });
    } else if (ts.isTypeAliasDeclaration(n)) {
      symbols.push({
        name: n.name.text,
        type: "type",
        line,
        endLine,
        exported: isExp(n),
      });
    } else if (ts.isVariableStatement(n)) {
      for (const d of n.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) {
          const isFn =
            d.initializer &&
            (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer));
          const isComponent = isFn && /^[A-Z]/.test(d.name.text);
          symbols.push({
            name: d.name.text,
            type: isComponent ? "component" : isFn ? "function" : "variable",
            line,
            endLine,
            exported: isExp(n),
          });
        }
      }
    } else if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      imports.push({ specifier: n.moduleSpecifier.text, line, kind: "import" });
    } else if (
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === "require" &&
      n.arguments[0] &&
      ts.isStringLiteral(n.arguments[0])
    ) {
      imports.push({ specifier: n.arguments[0].text, line, kind: "require" });
    } else if (ts.isCallExpression(n)) {
      if (ts.isIdentifier(n.expression)) {
        calls.push({ callee: n.expression.text, line });
      } else if (ts.isPropertyAccessExpression(n.expression)) {
        calls.push({ callee: `${n.expression.expression.getText(file)}.${n.expression.name.text}`, line });
      }
    } else if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
      imports.push({ specifier: n.moduleSpecifier.text, line, kind: "export" });
    }

    ts.forEachChild(n, visit);
  };

  visit(file);

  for (const s of file.statements) {
    if (ts.isExportAssignment(s)) exports.add("default");
    if (ts.isExportDeclaration(s) && s.exportClause && ts.isNamedExports(s.exportClause)) {
      s.exportClause.elements.forEach((e) => exports.add(e.name.text));
    }
    const name = (s as any).name?.text;
    if (isExp(s) && name) exports.add(name);
  }

  const diagnostics = ((file as any).parseDiagnostics || []) as any[];
  return {
    path,
    language: detectLanguage(path),
    parser: "typescript",
    symbols: dedupe(symbols),
    imports: dedupe(imports),
    exports: [...exports],
    calls: dedupe(calls).slice(0, 50),
    certainty: diagnostics.length === 0 ? "KNOWN" : "INFERRED",
    evidence: [
      `TypeScript compiler AST parsed ${path}`,
      `${diagnostics.length} parser diagnostics`,
      `${symbols.length} code symbols detected`,
      `${imports.length} imports resolved`,
    ],
  };
}

function maskPythonCode(source: string): string {
  const output = source.split("");
  let quote: string | null = null;
  let triple = false;
  let escaped = false;
  let inComment = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];

    if (inComment) {
      if (char === "\n") inComment = false;
      else output[i] = " ";
      continue;
    }

    if (quote) {
      if (char === "\n" && !triple) {
        quote = null;
        escaped = false;
        continue;
      }
      output[i] = " ";
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        continue;
      }
      if (triple && source.startsWith(quote.repeat(3), i)) {
        output[i] = " ";
        output[i + 1] = " ";
        output[i + 2] = " ";
        i += 2;
        quote = null;
        triple = false;
      } else if (!triple && char === quote) {
        quote = null;
      }
      continue;
    }

    if (char === "#") {
      output[i] = " ";
      inComment = true;
      continue;
    }

    if (char === "'" || char === "\"") {
      quote = char;
      triple = source.startsWith(char.repeat(3), i);
      output[i] = " ";
      if (triple) {
        output[i + 1] = " ";
        output[i + 2] = " ";
        i += 2;
      }
    }
  }

  return output.join("");
}

function indentationWidth(line: string): number {
  let width = 0;
  for (const char of line) {
    if (char === " ") width += 1;
    else if (char === "\t") width += 8 - (width % 8);
    else break;
  }
  return width;
}

function pythonBlockEndLine(lines: string[], startIndex: number, indentation: number): number {
  let endLine = startIndex + 1;
  for (let index = startIndex + 1; index < lines.length; index += 1) {
    if (!lines[index].trim()) continue;
    if (indentationWidth(lines[index]) <= indentation) break;
    endLine = index + 1;
  }
  return endLine;
}

function pythonAnalyze(path: string, source: string): CodeAnalysis {
  const symbols: CodeSymbol[] = [];
  const imports: CodeImport[] = [];
  const exports: string[] = [];
  const maskedLines = maskPythonCode(source).split(/\r?\n/);

  maskedLines.forEach((lineText, idx) => {
    const lineNum = idx + 1;
    const indentation = indentationWidth(lineText);
    const defMatch = lineText.match(/^([ \t]*)(?:async[ \t]+)?def[ \t]+([A-Za-z_]\w*)[ \t]*\(/);
    if (defMatch) {
      const name = defMatch[2];
      const exported = indentation === 0 && !name.startsWith("_");
      symbols.push({
        name,
        type: "function",
        line: lineNum,
        endLine: pythonBlockEndLine(maskedLines, idx, indentation),
        exported,
      });
      if (exported) exports.push(name);
    }

    const classMatch = lineText.match(/^([ \t]*)class[ \t]+([A-Za-z_]\w*)\b/);
    if (classMatch) {
      const name = classMatch[2];
      const exported = indentation === 0 && !name.startsWith("_");
      symbols.push({
        name,
        type: "class",
        line: lineNum,
        endLine: pythonBlockEndLine(maskedLines, idx, indentation),
        exported,
      });
      if (exported) exports.push(name);
    }

    const fromImport = lineText.match(/^\s*from\s+([.A-Za-z_][A-Za-z0-9_.]*)\s+import\b/);
    if (fromImport) {
      imports.push({ specifier: fromImport[1], line: lineNum, kind: "import" });
      return;
    }

    const directImport = lineText.match(/^\s*import\s+(.+)$/);
    if (directImport) {
      for (const item of directImport[1].split(",")) {
        const moduleMatch = item.trim().match(/^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)/);
        if (moduleMatch) imports.push({ specifier: moduleMatch[1], line: lineNum, kind: "import" });
      }
    }
  });

  return {
    path,
    language: "Python",
    parser: "python",
    symbols: dedupe(symbols),
    imports: dedupe(imports),
    exports: dedupe(exports),
    certainty: "INFERRED",
    evidence: [
      "Python lexical structure scan used (not a full Python AST parse)",
      symbols.length + " function and class definitions detected, including methods",
      imports.length + " module imports detected",
    ],
  };
}

function goAnalyze(path: string, source: string): CodeAnalysis {
  const symbols: CodeSymbol[] = [];
  const imports: CodeImport[] = [];
  const exports: string[] = [];
  const lines = source.split("\n");

  lines.forEach((lineText, idx) => {
    const lineNum = idx + 1;
    // func (r *Receiver) Method() or func Function()
    const funcMatch = lineText.match(/^func\s+(?:\([^)]+\)\s*)?([A-Za-z_]\w*)\s*\(/);
    if (funcMatch) {
      const name = funcMatch[1];
      const isExported = /^[A-Z]/.test(name);
      symbols.push({
        name,
        type: "function",
        line: lineNum,
        endLine: lineNum,
        exported: isExported,
      });
      if (isExported) exports.push(name);
    }

    // type StructName struct / interface
    const typeMatch = lineText.match(/^type\s+([A-Za-z_]\w*)\s+(struct|interface)/);
    if (typeMatch) {
      const name = typeMatch[1];
      const isExported = /^[A-Z]/.test(name);
      symbols.push({
        name,
        type: typeMatch[2] === "struct" ? "class" : "interface",
        line: lineNum,
        endLine: lineNum,
        exported: isExported,
      });
      if (isExported) exports.push(name);
    }

    // import "path"
    const importMatch = lineText.match(/^\s*(?:import\s+)?"([^"]+)"/);
    if (importMatch && (lineText.includes("import") || idx < 30)) {
      imports.push({ specifier: importMatch[1], line: lineNum, kind: "import" });
    }
  });

  return {
    path,
    language: "Go",
    parser: "go",
    symbols: dedupe(symbols),
    imports: dedupe(imports),
    exports: dedupe(exports),
    certainty: "KNOWN",
    evidence: [
      `Go structural AST analyzer parsed ${path}`,
      `${symbols.length} functions and structs detected`,
      `${imports.length} package imports found`,
    ],
  };
}

function maskGoCode(source: string): string {
  const output = source.split("");
  let state: "code" | "line-comment" | "block-comment" | "double" | "rune" | "raw" = "code";
  let escaped = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];

    if (state === "line-comment") {
      if (char === "\n") state = "code";
      else output[i] = " ";
      continue;
    }
    if (state === "block-comment") {
      if (char === "*" && next === "/") {
        output[i] = " ";
        output[i + 1] = " ";
        i += 1;
        state = "code";
      } else if (char !== "\n") {
        output[i] = " ";
      }
      continue;
    }
    if (state === "double" || state === "rune") {
      output[i] = char === "\n" ? "\n" : " ";
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        continue;
      }
      if ((state === "double" && char === "\"") || (state === "rune" && char === "'")) {
        state = "code";
      }
      continue;
    }
    if (state === "raw") {
      if (char.charCodeAt(0) === 96) state = "code";
      else if (char !== "\n") output[i] = " ";
      continue;
    }

    if (char === "/" && next === "/") {
      output[i] = " ";
      output[i + 1] = " ";
      i += 1;
      state = "line-comment";
    } else if (char === "/" && next === "*") {
      output[i] = " ";
      output[i + 1] = " ";
      i += 1;
      state = "block-comment";
    } else if (char === "\"") {
      output[i] = " ";
      state = "double";
      escaped = false;
    } else if (char === "'") {
      output[i] = " ";
      state = "rune";
      escaped = false;
    } else if (char.charCodeAt(0) === 96) {
      output[i] = " ";
      state = "raw";
    }
  }

  return output.join("");
}

function goBlockEndLine(maskedSource: string, startLine: number): number {
  const lines = maskedSource.split(/\r?\n/);
  let depth = 0;
  let opened = false;

  for (let index = startLine - 1; index < lines.length; index += 1) {
    for (const char of lines[index]) {
      if (char === "{") {
        depth += 1;
        opened = true;
      } else if (char === "}" && opened) {
        depth -= 1;
        if (depth === 0) return index + 1;
      }
    }
  }

  return startLine;
}

function goAnalyze(path: string, source: string): CodeAnalysis {
  const symbols: CodeSymbol[] = [];
  const imports: CodeImport[] = [];
  const exports: string[] = [];
  const maskedSource = maskGoCode(source);
  const maskedLines = maskedSource.split(/\r?\n/);
  const sourceLines = source.split(/\r?\n/);

  maskedLines.forEach((lineText, idx) => {
    const lineNum = idx + 1;
    const funcMatch = lineText.match(/^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/);
    if (funcMatch) {
      const name = funcMatch[1];
      const isExported = /^[A-Z]/.test(name);
      symbols.push({
        name,
        type: "function",
        line: lineNum,
        endLine: goBlockEndLine(maskedSource, lineNum),
        exported: isExported,
      });
      if (isExported) exports.push(name);
    }

    const typeMatch = lineText.match(/^\s*type\s+([A-Za-z_]\w*)\s+(?:=\s*)?(struct|interface)\b/);
    if (typeMatch) {
      const name = typeMatch[1];
      const isExported = /^[A-Z]/.test(name);
      symbols.push({
        name,
        type: typeMatch[2] === "struct" ? "class" : "interface",
        line: lineNum,
        endLine: goBlockEndLine(maskedSource, lineNum),
        exported: isExported,
      });
      if (isExported) exports.push(name);
    }
  });

  let inImportBlock = false;
  sourceLines.forEach((rawLine, idx) => {
    const lineText = rawLine.replace(/\/\/.*$/, "");
    if (!inImportBlock) {
      if (/^\s*import\s*\(/.test(lineText)) {
        inImportBlock = true;
        return;
      }
      const singleImport = lineText.match(/^\s*import\s+(?:(?:[A-Za-z_]\w*|\.|_)\s+)?(")([^"]+)\1/);
      if (singleImport) {
        imports.push({ specifier: singleImport[2], line: idx + 1, kind: "import" });
      }
      return;
    }

    if (/^\s*\)/.test(lineText)) {
      inImportBlock = false;
      return;
    }
    const groupedImport = lineText.match(/^\s*(?:(?:[A-Za-z_]\w*|\.|_)\s+)?(")([^"]+)\1/);
    if (groupedImport) {
      imports.push({ specifier: groupedImport[2], line: idx + 1, kind: "import" });
    }
  });

  return {
    path,
    language: "Go",
    parser: "go",
    symbols: dedupe(symbols),
    imports: dedupe(imports),
    exports: dedupe(exports),
    certainty: "INFERRED",
    evidence: [
      "Go lexical structure scan used (not a full Go AST parse)",
      symbols.length + " function, method, struct, and interface declarations detected",
      imports.length + " package imports detected",
    ],
  };
}

function heuristic(path: string, source: string): CodeAnalysis {
  const symbols: CodeSymbol[] = [];
  const imports: CodeImport[] = [];

  for (const p of [
    { r: /\bdef\s+([A-Za-z_]\w*)\s*\(/g, t: "function" as const },
    { r: /\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/g, t: "function" as const },
    { r: /\bfn\s+([A-Za-z_]\w*)\s*\(/g, t: "function" as const },
    { r: /\bclass\s+([A-Za-z_]\w*)/g, t: "class" as const },
  ]) {
    for (const m of source.matchAll(p.r)) {
      symbols.push({
        name: m[1],
        type: p.t,
        line: lineOf(source, m.index || 0),
        endLine: lineOf(source, m.index || 0),
        exported: false,
      });
    }
  }

  for (const p of [
    /\b(?:from|import)\s+["']([^"']+)["']/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  ]) {
    for (const m of source.matchAll(p)) {
      imports.push({ specifier: m[1], line: lineOf(source, m.index || 0), kind: "import" });
    }
  }

  return {
    path,
    language: detectLanguage(path),
    parser: "heuristic",
    symbols: dedupe(symbols),
    imports: dedupe(imports),
    exports: [],
    certainty: "INFERRED",
    evidence: [`Heuristic structural parser used for ${path}`],
  };
}

export function analyzeSource(path: string, source: string): CodeAnalysis {
  if (/\.(tsx?|jsx?)$/i.test(path)) {
    return tsAnalyze(path, source);
  }
  if (/\.py$/i.test(path)) {
    return pythonAnalyze(path, source);
  }
  if (/\.go$/i.test(path)) {
    return goAnalyze(path, source);
  }
  return heuristic(path, source);
}
