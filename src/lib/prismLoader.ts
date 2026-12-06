type PrismEngine = {
  languages: Record<string, any>;
  highlight: (code: string, grammar: any, language: string) => string;
};

let prismRuntime: PrismEngine | null = null;
let prismCorePromise: Promise<void> | null = null;
const loadedGrammars = new Set<string>();

const grammarLoaders: Record<string, () => Promise<unknown>> = {
  clike: () => import("prismjs/components/prism-clike"),
  javascript: () => import("prismjs/components/prism-javascript"),
  typescript: () => import("prismjs/components/prism-typescript"),
  jsx: () => import("prismjs/components/prism-jsx"),
  tsx: () => import("prismjs/components/prism-tsx"),
  css: () => import("prismjs/components/prism-css"),
  json: () => import("prismjs/components/prism-json"),
  markdown: () => import("prismjs/components/prism-markdown"),
  bash: () => import("prismjs/components/prism-bash"),
  python: () => import("prismjs/components/prism-python"),
  yaml: () => import("prismjs/components/prism-yaml"),
  sql: () => import("prismjs/components/prism-sql"),
};

function grammarDependencies(path: string): string[] {
  const extension = path.split(".").pop()?.toLowerCase() || "";
  switch (extension) {
    case "ts": return ["clike", "javascript", "typescript"];
    case "tsx": return ["clike", "javascript", "typescript", "jsx", "tsx"];
    case "js":
    case "mjs":
    case "cjs": return ["clike", "javascript"];
    case "jsx": return ["clike", "javascript", "jsx"];
    case "css":
    case "scss":
    case "sass":
    case "less": return ["css"];
    case "json": return ["json"];
    case "md":
    case "markdown": return ["markdown"];
    case "py": return ["python"];
    case "sh":
    case "bash":
    case "zsh": return ["bash"];
    case "yaml":
    case "yml": return ["yaml"];
    case "sql": return ["sql"];
    default: return [];
  }
}

/** Loads Prism and only the language grammar required by the opened file. */
export async function preparePrismForPath(path: string): Promise<void> {
  if (!prismCorePromise) {
    prismCorePromise = import("prismjs").then((module) => {
      prismRuntime = module.default as unknown as PrismEngine;
    });
  }
  await prismCorePromise;

  for (const grammar of grammarDependencies(path)) {
    if (loadedGrammars.has(grammar)) continue;
    const loader = grammarLoaders[grammar];
    if (!loader) continue;
    await loader();
    loadedGrammars.add(grammar);
  }
}

export function highlightPrismLine(line: string, language: string): string | null {
  if (!prismRuntime) return null;
  const grammar =
    prismRuntime.languages[language] ||
    (language === "typescript-react" ? prismRuntime.languages.tsx : null) ||
    (language === "javascript-react" ? prismRuntime.languages.jsx : null) ||
    prismRuntime.languages.typescript ||
    prismRuntime.languages.javascript ||
    prismRuntime.languages.clike;
  if (!grammar) return null;
  try {
    return prismRuntime.highlight(line, grammar, language) || "&nbsp;";
  } catch {
    return null;
  }
}
