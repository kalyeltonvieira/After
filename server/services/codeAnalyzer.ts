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
  kind: "import" | "require" | "export" | "module" | "package" | "static-import";
}

export interface CodeCall {
  callee: string;
  line: number;
}

export interface CodeAnalysis {
  path: string;
  language: string;
  parser: "typescript" | "python" | "go" | "rust" | "java" | "heuristic";
  symbols: CodeSymbol[];
  imports: CodeImport[];
  exports: string[];
  calls?: CodeCall[];
  certainty: Certainty;
  evidence: string[];
  packageName?: string;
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
    } else if (
      ts.isCallExpression(n) &&
      n.expression.kind === ts.SyntaxKind.ImportKeyword &&
      n.arguments[0] &&
      ts.isStringLiteralLike(n.arguments[0])
    ) {
      imports.push({ specifier: n.arguments[0].text, line, kind: "import" });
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
      if (char === "\n") {
        if (!triple) quote = null;
        escaped = false;
        output[i] = "\n";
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


interface StructuralToken {
  value: string;
  start: number;
  end: number;
  kind: "identifier" | "punctuation";
}

function tokenizeStructuralSource(source: string, language: "rust" | "java"): StructuralToken[] {
  const tokens: StructuralToken[] = [];
  const isIdentifierStart = (value: string) => /^(?:[$_]|\p{ID_Start})$/u.test(value);
  const isIdentifierContinue = (value: string) => /^(?:[$_]|\p{ID_Continue})$/u.test(value);

  const skipQuoted = (start: number, quote: string, triple = false): number => {
    let index = start + (triple ? 3 : 1);
    while (index < source.length) {
      if (source[index] === "\\") {
        index += 2;
        continue;
      }
      if (triple && source.startsWith(quote.repeat(3), index)) return index + 3;
      if (!triple && source[index] === quote) return index + 1;
      index += 1;
    }
    return source.length;
  };

  for (let index = 0; index < source.length;) {
    const char = source[index];
    const next = source[index + 1];

    if (/\s/.test(char)) {
      index += 1;
      continue;
    }

    if (char === "/" && next === "/") {
      const newline = source.indexOf("\n", index + 2);
      index = newline === -1 ? source.length : newline + 1;
      continue;
    }

    if (char === "/" && next === "*") {
      let depth = 1;
      index += 2;
      while (index < source.length && depth > 0) {
        if (source.startsWith("/*", index)) {
          depth += 1;
          index += 2;
        } else if (source.startsWith("*/", index)) {
          depth -= 1;
          index += 2;
        } else {
          index += 1;
        }
      }
      continue;
    }

    if (language === "java" && source.startsWith('"""', index)) {
      index = skipQuoted(index, '"', true);
      continue;
    }

    if (language === "rust") {
      const rawPrefix = source.slice(index).match(/^(?:br|r)(#{0,255})"/);
      if (rawPrefix) {
        const closing = '"' + rawPrefix[1];
        const closeAt = source.indexOf(closing, index + rawPrefix[0].length);
        index = closeAt === -1 ? source.length : closeAt + closing.length;
        continue;
      }
      if (source.startsWith('b"', index)) {
        index = skipQuoted(index + 1, '"');
        continue;
      }
      if (source.startsWith("b'", index)) {
        index = skipQuoted(index + 1, "'");
        continue;
      }
    }

    if (char === '"') {
      index = skipQuoted(index, '"');
      continue;
    }

    if (char === "'") {
      if (language === "java") {
        index = skipQuoted(index, "'");
        continue;
      }
      // Rust lifetimes such as 'a and 'static are not character literals.
      const charLiteralEnd = source[index + 1] === "\\"
        ? source.indexOf("'", index + 2)
        : source[index + 2] === "'"
          ? index + 2
          : -1;
      if (charLiteralEnd !== -1) {
        index = charLiteralEnd + 1;
        continue;
      }
      tokens.push({ value: "'", start: index, end: index + 1, kind: "punctuation" });
      index += 1;
      continue;
    }

    const codePoint = String.fromCodePoint(source.codePointAt(index)!);
    if (isIdentifierStart(codePoint)) {
      const start = index;
      index += codePoint.length;
      while (index < source.length) {
        const nextCodePoint = String.fromCodePoint(source.codePointAt(index)!);
        if (!isIdentifierContinue(nextCodePoint)) break;
        index += nextCodePoint.length;
      }
      tokens.push({ value: source.slice(start, index), start, end: index, kind: "identifier" });
      continue;
    }

    if (/[0-9]/.test(char)) {
      index += 1;
      while (index < source.length && /[A-Za-z0-9_.]/.test(source[index])) index += 1;
      continue;
    }

    const operator = ["::", "->", "=>", "...", "..=", "..", "&&", "||", "==", "!=", "<=", ">=", "++", "--"].find(
      (candidate) => source.startsWith(candidate, index),
    );
    const value = operator || char;
    tokens.push({ value, start: index, end: index + value.length, kind: "punctuation" });
    index += value.length;
  }

  return tokens;
}

function structuralPairs(tokens: StructuralToken[]): { pairs: Map<number, number>; unmatched: number } {
  const pairs = new Map<number, number>();
  const stack: Array<{ index: number; expected: string }> = [];
  const closing = new Map([["}", "{"], [")", "("], ["]", "["]]);
  let unmatched = 0;

  tokens.forEach((token, index) => {
    if (token.value === "{" || token.value === "(" || token.value === "[") {
      stack.push({
        index,
        expected: token.value === "{" ? "}" : token.value === "(" ? ")" : "]",
      });
      return;
    }

    const expected = closing.get(token.value);
    if (!expected) return;
    const open = stack.pop();
    if (!open || open.expected !== token.value) {
      unmatched += 1;
      if (open) stack.push(open);
      return;
    }
    pairs.set(open.index, index);
    pairs.set(index, open.index);
  });

  unmatched += stack.length;
  return { pairs, unmatched };
}

function structuralLineLookup(source: string): (offset: number) => number {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === "\n") starts.push(index + 1);
  }
  return (offset: number) => {
    let low = 0;
    let high = starts.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (starts[middle] <= offset) low = middle + 1;
      else high = middle;
    }
    return low;
  };
}

function hasStructuralModifier(
  tokens: StructuralToken[],
  declarationIndex: number,
  modifier: string,
  maxDistance = 32,
): boolean {
  for (let index = declarationIndex - 1, steps = 0; index >= 0 && steps < maxDistance; index -= 1, steps += 1) {
    const value = tokens[index].value;
    if (value === ";" || value === "{" || value === "}") break;
    if (value === modifier) return true;
  }
  return false;
}

function findStructuralItemEnd(
  tokens: StructuralToken[],
  pairs: Map<number, number>,
  startIndex: number,
): number {
  for (let index = startIndex; index < tokens.length; index += 1) {
    if (tokens[index].value === "{") {
      return pairs.get(index) ?? index;
    }
    if (tokens[index].value === ";") return index;
  }
  return Math.max(startIndex, tokens.length - 1);
}

function findStructuralBodyStart(tokens: StructuralToken[], startIndex: number): number | null {
  for (let index = startIndex; index < tokens.length; index += 1) {
    if (tokens[index].value === "{") return index;
    if (tokens[index].value === ";") return null;
  }
  return null;
}

function rustAnalyze(path: string, source: string): CodeAnalysis {
  const tokens = tokenizeStructuralSource(source, "rust");
  const { pairs, unmatched } = structuralPairs(tokens);
  const lineAt = structuralLineLookup(source);
  const symbols: CodeSymbol[] = [];
  const imports: CodeImport[] = [];
  const exports: string[] = [];
  const seen = new Set<string>();
  const symbolTypes: Record<string, CodeSymbol["type"]> = {
    fn: "function",
    struct: "class",
    union: "class",
    enum: "type",
    trait: "interface",
    type: "type",
    const: "variable",
    static: "variable",
    mod: "type",
  };

  const addImport = (specifier: string, start: number) => {
    const normalized = specifier.trim();
    if (!normalized) return;
    const item = { specifier: normalized, line: lineAt(start), kind: "import" as const };
    const key = JSON.stringify(item);
    if (!seen.has(key)) {
      seen.add(key);
      imports.push(item);
    }
  };

  const expandUseTree = (start: number, end: number, prefix = ""): string[] => {
    const expanded: string[] = [];
    let entryStart = start;
    let cursor = start;
    const appendEntry = (entryEnd: number) => {
      if (entryStart >= entryEnd) return;
      let groupStart = -1;
      for (let index = entryStart; index < entryEnd; index += 1) {
        if (tokens[index].value === "{" && pairs.has(index)) {
          groupStart = index;
          break;
        }
      }
      if (groupStart >= 0) {
        const close = pairs.get(groupStart)!;
        const groupPrefix = tokens.slice(entryStart, groupStart).map((part) => part.value).join("");
        expanded.push(...expandUseTree(groupStart + 1, close, prefix + groupPrefix));
        return;
      }

      let leafEnd = entryEnd;
      for (let index = entryStart; index < entryEnd; index += 1) {
        if (tokens[index].value === "as") {
          leafEnd = index;
          break;
        }
      }
      const leaf = tokens.slice(entryStart, leafEnd).map((part) => part.value).join("");
      if (!leaf) return;
      const normalizedPrefix = prefix.endsWith("::") ? prefix.slice(0, -2) : prefix;
      expanded.push(leaf === "self" && prefix ? normalizedPrefix : prefix + leaf);
    };

    while (cursor <= end) {
      if (cursor === end || tokens[cursor].value === ",") {
        appendEntry(cursor);
        entryStart = cursor + 1;
        cursor += 1;
        continue;
      }
      if (tokens[cursor].value === "{" && pairs.has(cursor)) {
        cursor = pairs.get(cursor)! + 1;
        continue;
      }
      cursor += 1;
    }
    return expanded;
  };

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];

    if (token.value === "mod" && tokens[index + 1]?.kind === "identifier" && tokens[index + 2]?.value === ";") {
      imports.push({ specifier: tokens[index + 1].value, line: lineAt(token.start), kind: "module" });
    }

    if (token.value === "use") {
      let end = index + 1;
      while (end < tokens.length && tokens[end].value !== ";") end += 1;
      if (end < tokens.length) {
        for (const specifier of expandUseTree(index + 1, end)) addImport(specifier, token.start);
        index = end;
        continue;
      }
    }

    if (token.value === "extern" && tokens[index + 1]?.value === "crate") {
      const name = tokens[index + 2];
      if (name?.kind === "identifier") addImport(name.value, token.start);
      continue;
    }

    const symbolType = symbolTypes[token.value];
    const name = tokens[index + 1];
    if (!symbolType || !name || name.kind !== "identifier") continue;
    if (token.value === "mod" && tokens[index - 1]?.value === "." ) continue;

    const endIndex = token.value === "fn"
      ? findStructuralItemEnd(tokens, pairs, index + 2)
      : findStructuralItemEnd(tokens, pairs, index + 2);
    const exported = hasStructuralModifier(tokens, index, "pub");
    const item: CodeSymbol = {
      name: name.value,
      type: symbolType,
      line: lineAt(token.start),
      endLine: lineAt(tokens[endIndex]?.end ?? name.end),
      exported,
    };
    const key = JSON.stringify(item);
    if (!seen.has(key)) {
      seen.add(key);
      symbols.push(item);
    }
    if (exported) exports.push(name.value);
  }

  return {
    path,
    language: "Rust",
    parser: "rust",
    symbols: dedupe(symbols),
    imports: dedupe(imports),
    exports: dedupe(exports),
    certainty: "INFERRED",
    evidence: [
      "Rust token and declaration structure parser used (not rustc compiler AST)",
      symbols.length + " functions, structs, enums, traits, aliases, modules, and constants detected",
      imports.length + " use/extern crate declarations detected",
      unmatched + " unmatched bracket delimiters detected",
    ],
  };
}

function javaAnalyze(path: string, source: string): CodeAnalysis {
  const tokens = tokenizeStructuralSource(source, "java");
  const { pairs, unmatched } = structuralPairs(tokens);
  const lineAt = structuralLineLookup(source);
  const symbols: CodeSymbol[] = [];
  const imports: CodeImport[] = [];
  const exports: string[] = [];
  const seen = new Set<string>();
  const classRanges: Array<{ name: string; start: number; end: number }> = [];
  let packageName: string | undefined;

  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index].value !== "package") continue;
    let end = index + 1;
    while (end < tokens.length && tokens[end].value !== ";") end += 1;
    if (end < tokens.length) {
      packageName = tokens.slice(index + 1, end).map((part) => part.value).join("");
      if (packageName) imports.push({ specifier: packageName, line: lineAt(tokens[index].start), kind: "package" });
      index = end;
    }
  }

  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index].value !== "import") continue;
    let start = index + 1;
    const isStatic = tokens[start]?.value === "static";
    if (isStatic) start += 1;
    let end = start;
    while (end < tokens.length && tokens[end].value !== ";") end += 1;
    if (end < tokens.length) {
      const specifier = tokens.slice(start, end).map((part) => part.value).join("");
      if (specifier) imports.push({ specifier, line: lineAt(tokens[index].start), kind: isStatic ? "static-import" : "import" });
      index = end;
    }
  }

  const typeKinds: Record<string, CodeSymbol["type"]> = {
    class: "class",
    interface: "interface",
    enum: "type",
    record: "class",
  };

  for (let index = 0; index < tokens.length; index += 1) {
    const keyword = tokens[index].value;
    const symbolType = typeKinds[keyword];
    const name = tokens[index + 1];
    if (!symbolType || !name || name.kind !== "identifier") continue;
    if (tokens[index - 1]?.value === ".") continue;

    const bodyStart = findStructuralBodyStart(tokens, index + 2);
    const endIndex = bodyStart !== null
      ? (pairs.get(bodyStart) ?? bodyStart)
      : findStructuralItemEnd(tokens, pairs, index + 2);
    const exported = hasStructuralModifier(tokens, index, "public");
    symbols.push({
      name: name.value,
      type: symbolType,
      line: lineAt(tokens[index].start),
      endLine: lineAt(tokens[endIndex]?.end ?? name.end),
      exported,
    });
    if (exported) exports.push(name.value);

    if (bodyStart !== null) {
      classRanges.push({ name: name.value, start: bodyStart, end: pairs.get(bodyStart) ?? bodyStart });
    }
  }

  const callOnlyKeywords = new Set([
    "if", "for", "while", "switch", "catch", "synchronized", "try", "return", "throw",
    "new", "super", "this", "assert", "do", "yield", "case",
  ]);
  for (let open = 1; open < tokens.length; open += 1) {
    if (tokens[open].value !== "(") continue;
    const nameIndex = open - 1;
    const name = tokens[nameIndex];
    if (!name || name.kind !== "identifier" || callOnlyKeywords.has(name.value)) continue;

    const owner = classRanges.find((range) => range.start < open && open < range.end);
    if (!owner) continue;

    const close = pairs.get(open);
    if (close === undefined) continue;
    const previous = tokens[nameIndex - 1]?.value;
    if ([".", "::", "->", "=", "(", ",", ":", "?", "return", "throw", "new", "case"].includes(previous || "")) {
      continue;
    }

    const constructor = name.value === owner.name;
    const hasReturnType = Boolean(
      previous &&
      (tokens[nameIndex - 1].kind === "identifier" || previous === ">" || previous === "]"),
    );
    const hasVisibility = ["public", "private", "protected"].some((modifier) =>
      hasStructuralModifier(tokens, nameIndex, modifier, 20),
    );
    if (!constructor && !hasReturnType && !hasVisibility) continue;
    if (previous === "{" || previous === "}" || previous === ";") {
      if (!constructor) continue;
    }

    const endIndex = findStructuralItemEnd(tokens, pairs, close + 1);
    const exported = hasStructuralModifier(tokens, nameIndex, "public", 20);
    const item: CodeSymbol = {
      name: name.value,
      type: "function",
      line: lineAt(name.start),
      endLine: lineAt(tokens[endIndex]?.end ?? tokens[close].end),
      exported,
    };
    const key = JSON.stringify(item);
    if (!seen.has(key)) {
      seen.add(key);
      symbols.push(item);
    }
    if (exported) exports.push(name.value);
  }

  return {
    path,
    language: "Java",
    parser: "java",
    symbols: dedupe(symbols),
    imports: dedupe(imports),
    exports: dedupe(exports),
    certainty: "INFERRED",
    packageName,
    evidence: [
      "Java token and class/member structure parser used (not a full javac compiler AST)",
      symbols.length + " classes, interfaces, records, enums, constructors, and methods detected",
      imports.length + " import declarations detected",
      unmatched + " unmatched bracket delimiters detected",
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
  if (/\.rs$/i.test(path)) {
    return rustAnalyze(path, source);
  }
  if (/\.java$/i.test(path)) {
    return javaAnalyze(path, source);
  }
  return heuristic(path, source);
}
