import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  GitBranch, FileCode2, GitCommit, GitPullRequest, CircleDot, Package, Users,
  Search, Plus, Eye, ExternalLink, RefreshCw, Sparkles, X, Tag, Activity,
  Copy, Check, GitCompare, MessageSquare, Save, ChevronRight, Clock3, Folder,
  AlertTriangle, RotateCcw, ChevronDown, Loader2,
} from "lucide-react";
import Prism from "prismjs";
import "prismjs/components/prism-clike";
import "prismjs/components/prism-javascript";
import "prismjs/components/prism-typescript";
import "prismjs/components/prism-jsx";
import "prismjs/components/prism-tsx";
import "prismjs/components/prism-css";
import "prismjs/components/prism-json";
import "prismjs/components/prism-markdown";
import "prismjs/components/prism-bash";
import "prismjs/components/prism-python";
import "prismjs/components/prism-yaml";
import "prismjs/components/prism-sql";
import { useProject } from "../context/ProjectContext";
import { useAuth } from "../lib/auth";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import { authenticatedHeaders } from "../lib/api";
import { EmptyState } from "../components/EmptyState";
import { LanguageColorDot, getLanguageColorByExtension } from "../utils/languageColors";
import { AFTER_EASE } from "../components/MotionPrimitives";

type Tab = "code" | "branches" | "commits" | "pulls" | "issues" | "releases" | "tags" | "contributors" | "activity";

function formatDate(value: string, isPt = false) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat(isPt ? "pt-BR" : "en-US", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(d);
}

function formatTimeAgo(value?: string, isPt = false) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const diffSecs = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSecs < 60) return isPt ? "agora" : "just now";
  if (diffSecs < 3600) return isPt ? `há ${Math.floor(diffSecs / 60)}m` : `${Math.floor(diffSecs / 60)}m ago`;
  if (diffSecs < 86400) return isPt ? `há ${Math.floor(diffSecs / 3600)}h` : `${Math.floor(diffSecs / 3600)}h ago`;
  if (diffSecs < 2592000) return isPt ? `há ${Math.floor(diffSecs / 86400)}d` : `${Math.floor(diffSecs / 86400)}d ago`;
  if (diffSecs < 31536000) return isPt ? `há ${Math.floor(diffSecs / 2592000)}m` : `${Math.floor(diffSecs / 2592000)}mo ago`;
  return isPt ? `há ${Math.floor(diffSecs / 31536000)}a` : `${Math.floor(diffSecs / 31536000)}y ago`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

const prismLineCache = new Map<string, string>();

function highlightLine(line: string, language: string): string {
  if (!line || !line.trim()) return line ? escapeHtml(line) : "&nbsp;";
  const cacheKey = `${language}\\0${line}`;
  const cached = prismLineCache.get(cacheKey);
  if (cached !== undefined) return cached;
  // Avoid blocking the main thread on generated/minified one-line files.
  if (line.length > 20_000) return escapeHtml(line);
  const lang = language.toLowerCase();
  const grammar =
    Prism.languages[lang] ||
    (lang === "typescript-react" ? Prism.languages.tsx : null) ||
    (lang === "javascript-react" ? Prism.languages.jsx : null) ||
    Prism.languages.typescript ||
    Prism.languages.javascript ||
    Prism.languages.clike;

  if (!grammar) {
    return escapeHtml(line);
  }

  try {
    const highlighted = Prism.highlight(line, grammar, lang) || "&nbsp;";
    if (prismLineCache.size >= 12_000) prismLineCache.delete(prismLineCache.keys().next().value as string);
    prismLineCache.set(cacheKey, highlighted);
    return highlighted;
  } catch {
    return escapeHtml(line);
  }
}

function languageFromPath(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() || "";
  switch (ext) {
    case "ts":
      return "typescript";
    case "tsx":
      return "tsx";
    case "js":
    case "mjs":
    case "cjs":
      return "javascript";
    case "jsx":
      return "jsx";
    case "css":
    case "scss":
    case "sass":
    case "less":
      return "css";
    case "json":
      return "json";
    case "md":
    case "markdown":
      return "markdown";
    case "py":
      return "python";
    case "sh":
    case "bash":
    case "zsh":
      return "bash";
    case "yaml":
    case "yml":
      return "yaml";
    case "sql":
      return "sql";
    case "html":
    case "htm":
    case "xml":
    case "svg":
      return "markup";
    default:
      return ext || "text";
  }
}

function binaryExtension(path: string): string {
  return path.split(".").pop()?.toLowerCase() || "";
}

function BinaryFallback({ file, label, downloadLabel }: { file: any; label: string; downloadLabel: string }) {
  const name = String(file?.path || "file").split("/").pop() || "file";
  const href = file?.contentBase64 ? `data:${file.contentType || "application/octet-stream"};base64,${file.contentBase64}` : "#";
  return <div className="h-full min-h-[360px] flex flex-col items-center justify-center gap-3 p-8 text-center bg-zinc-950 text-zinc-300"><div className="text-sm font-medium">{name}</div><p className="max-w-md text-xs text-zinc-500">{label}</p><a href={href} download={name} className="rounded-xl bg-white text-zinc-900 px-4 py-2 text-xs font-medium">{downloadLabel}</a></div>;
}

function parseCsv(text: string): { rows: string[][]; delimiter: string } {
  const sample = text.split(/\r?\n/, 5).join("\n");
  const candidates = [",", ";", "\t", "|"];
  const delimiter = candidates.sort((a, b) => sample.split(b).length - sample.split(a).length)[0] || ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { cell += '"'; index += 1; } else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(cell); cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return { rows: rows.length ? rows : [[]], delimiter };
}

function serializeCsv(rows: string[][], delimiter: string): string {
  return rows.map((row) => row.map((cell) => {
    const value = String(cell ?? "");
    return /["\n\r]/.test(value) || value.includes(delimiter) ? `"${value.replace(/"/g, '""')}"` : value;
  }).join(delimiter)).join("\n");
}

function CsvFilePreview({ file, onSave, isPt }: { file: any; onSave: (content: string) => Promise<void>; isPt: boolean }) {
  const [rows, setRows] = useState<string[][]>(() => parseCsv(String(file?.content || "")).rows);
  const [delimiter, setDelimiter] = useState(",");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const parsed = parseCsv(String(file?.content || ""));
    setRows(parsed.rows); setDelimiter(parsed.delimiter); setDirty(false);
  }, [file?.path, file?.content]);
  const columnCount = Math.max(1, Math.min(100, rows.reduce((largest, row) => Math.max(largest, row.length), 0)));
  const updateCell = (rowIndex: number, columnIndex: number, value: string) => {
    setRows((current) => current.map((row, index) => index === rowIndex ? Object.assign([...row], { [columnIndex]: value }) : row));
    setDirty(true);
  };
  const addRow = () => { setRows((current) => [...current, Array(columnCount).fill("")]); setDirty(true); };
  const addColumn = () => { setRows((current) => current.map((row) => [...row, ""])); setDirty(true); };
  const deleteRow = () => { if (rows.length > 1) { setRows((current) => current.slice(0, -1)); setDirty(true); } };
  const download = () => { const blob = new Blob([serializeCsv(rows, delimiter)], { type: "text/csv;charset=utf-8" }); const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = String(file?.path || "data.csv").split("/").pop() || "data.csv"; anchor.click(); URL.revokeObjectURL(url); };
  const save = async () => { setSaving(true); try { await onSave(serializeCsv(rows, delimiter)); setDirty(false); } finally { setSaving(false); } };
  return <div className="h-full min-h-[360px] flex flex-col bg-white dark:bg-zinc-950">
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs">
      <span className="font-semibold mr-auto">{isPt ? "Editor CSV" : "CSV editor"}</span><span className="text-zinc-400 tabular-nums">{rows.length} {isPt ? "linhas" : "rows"} · {columnCount} {isPt ? "colunas" : "columns"}</span>
      <select value={delimiter} onChange={(event) => { setDelimiter(event.target.value); setDirty(true); }} className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 py-1 text-[11px]"><option value=",">{isPt ? "Vírgula" : "Comma"}</option><option value=";">{isPt ? "Ponto e vírgula" : "Semicolon"}</option><option value="\t">Tab</option><option value="|">Pipe</option></select>
      <button type="button" onClick={addRow} className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-2 py-1">+ {isPt ? "Linha" : "Row"}</button><button type="button" onClick={addColumn} className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-2 py-1">+ {isPt ? "Coluna" : "Column"}</button><button type="button" onClick={deleteRow} className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-2 py-1">− {isPt ? "Linha" : "Row"}</button><button type="button" onClick={download} className="rounded-lg border border-zinc-200 dark:border-zinc-700 px-2 py-1">{isPt ? "Baixar" : "Download"}</button><button type="button" onClick={() => void save()} disabled={!dirty || saving} className="rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 px-3 py-1 disabled:opacity-40">{saving ? (isPt ? "Salvando…" : "Saving…") : (isPt ? "Salvar no GitHub" : "Save to GitHub")}</button>
    </div>
    <div className="flex-1 overflow-auto"><table className="min-w-max border-collapse text-xs"><tbody>{rows.slice(0, 5000).map((row, rowIndex) => <tr key={rowIndex} className="hover:bg-sky-50 dark:hover:bg-sky-950/20"><th className="sticky left-0 z-10 border-r border-b border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 px-2 py-1 text-[10px] text-zinc-400 font-mono tabular-nums">{rowIndex + 1}</th>{Array.from({ length: columnCount }).map((_, columnIndex) => <td key={columnIndex} className="border-r border-b border-zinc-200 dark:border-zinc-800 p-0"><input value={row[columnIndex] || ""} onChange={(event) => updateCell(rowIndex, columnIndex, event.target.value)} className="w-40 bg-transparent px-2 py-1.5 outline-none focus:bg-sky-50 dark:focus:bg-sky-950/40" aria-label={isPt ? `Linha ${rowIndex + 1}, coluna ${columnIndex + 1}` : `Row ${rowIndex + 1}, column ${columnIndex + 1}`} /></td>)}</tr>)}</tbody></table>{rows.length > 5000 && <div className="p-3 text-[10px] text-zinc-400">{isPt ? "Exibindo as primeiras 5.000 linhas. O salvamento preserva o CSV completo." : "Showing the first 5,000 rows. Saving preserves the complete CSV."}</div>}</div>
  </div>;
}

function BinaryFilePreview({ file, isPt }: { file: any; isPt: boolean }) {
  const extension = binaryExtension(String(file?.path || ""));
  const dataUrl = file?.contentBase64
    ? `data:${file.contentType || "application/octet-stream"};base64,${file.contentBase64}`
    : "";
  const downloadName = String(file?.path || "file").split("/").pop() || "file";
  const [spreadsheet, setSpreadsheet] = useState<{ sheetName: string; sheetCount: number; rows: any[][] } | null>(null);
  useEffect(() => {
    let active = true;
    setSpreadsheet(null);
    if (file?.contentBase64 && ["xlsx", "xls", "xlsm", "xlsb"].includes(extension)) {
      void import("exceljs").then((ExcelJS) => {
        try {
          const bytes = Uint8Array.from(atob(file.contentBase64), (char) => char.charCodeAt(0));
          const workbook = new ExcelJS.Workbook();
          workbook.xlsx.load(bytes.buffer).then((wb) => {
            const worksheet = wb.worksheets[0];
            if (!worksheet || !active) return;
            const rows: any[][] = [];
            worksheet.eachRow({ includeEmpty: true }, (row) => {
              rows.push(row.values as any[]);
            });
            setSpreadsheet({ sheetName: worksheet.name, sheetCount: wb.worksheets.length, rows });
          });
        } catch {
          if (active) setSpreadsheet(null);
        }
      });
    }
    return () => { active = false; };
  }, [file?.contentBase64, extension]);

  const downloadLabel = isPt ? "Baixar arquivo" : "Download file";

  if (["xlsx", "xls", "xlsm", "xlsb"].includes(extension)) {
    const sheet = spreadsheet?.sheetName;
    const rows = spreadsheet?.rows || [];
    const columnCount = Math.min(80, Math.max(1, ...rows.slice(0, 1000).map((row) => row.length)));
    return <div className="h-full overflow-auto bg-white dark:bg-zinc-950 p-4">{spreadsheet && sheet ? <div className="min-w-max rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden"><div className="px-3 py-2 bg-zinc-100 dark:bg-zinc-900 text-xs font-semibold border-b border-zinc-200 dark:border-zinc-800">{sheet} · {spreadsheet.sheetCount} {spreadsheet.sheetCount === 1 ? (isPt ? "aba" : "sheet") : (isPt ? "abas" : "sheets")}</div><table className="border-collapse text-xs"><tbody>{rows.slice(0, 1000).map((row, rowIndex) => <tr key={rowIndex} className="hover:bg-sky-50 dark:hover:bg-sky-950/30">{Array.from({ length: columnCount }).map((_, columnIndex) => <td key={columnIndex} className="border-r border-b border-zinc-200 dark:border-zinc-800 px-3 py-2 whitespace-nowrap">{row[columnIndex] == null ? "" : String(row[columnIndex])}</td>)}</tr>)}</tbody></table>{rows.length > 1000 && <div className="px-3 py-2 text-[10px] text-zinc-400 border-t border-zinc-200 dark:border-zinc-800">{isPt ? "Pré-visualização limitada às primeiras 1.000 linhas." : "Preview limited to the first 1,000 rows."}</div>}</div> : <BinaryFallback file={file} label={isPt ? "Não foi possível interpretar esta planilha." : "Could not parse this spreadsheet."} downloadLabel={downloadLabel} />}</div>;
  }
  if (["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(extension)) return <div className="h-full overflow-auto flex items-center justify-center p-8 bg-zinc-100 dark:bg-zinc-950"><img src={dataUrl} alt={downloadName} className="max-w-full max-h-full object-contain rounded-lg shadow-xl" /></div>;
  if (extension === "pdf") return <iframe title={downloadName} src={dataUrl} className="w-full h-full min-h-[560px] bg-white" />;
  if (["mp3", "wav", "ogg"].includes(extension)) return <div className="h-full flex items-center justify-center p-8 bg-zinc-950"><audio controls src={dataUrl} className="w-full max-w-xl" /></div>;
  if (["mp4", "webm", "mov"].includes(extension)) return <div className="h-full flex items-center justify-center p-8 bg-zinc-950"><video controls src={dataUrl} className="max-w-full max-h-full rounded-xl" /></div>;
  return <BinaryFallback file={file} label={isPt ? "Este formato pode ser baixado, mas não possui um visualizador web nativo." : "This format can be downloaded, but does not have a native web viewer."} downloadLabel={downloadLabel} />;
}

export function RepositoryPage() {
  const { currentProject, setAiContext, setIsAskAfterOpen, updateCurrentProject, graphNodes, graphEdges } = useProject();
  const { connectGitHub } = useAuth();
  const { language } = useLanguage();
  const { toast } = useToast();
  const isPt = language === "pt";
  const [tab, setTab] = useState<Tab>("code");
  const [data, setData] = useState<any>({});
  const [branches, setBranches] = useState<any[]>([]);
  const [watchActive, setWatchActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileHistoryLoading, setFileHistoryLoading] = useState(false);
  const [showFileHistory, setShowFileHistory] = useState(false);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  const [loadedTreeDirs, setLoadedTreeDirs] = useState<Set<string>>(new Set());
  const [loadingTreeDirs, setLoadingTreeDirs] = useState<Set<string>>(new Set());
  const [treeRowLimit, setTreeRowLimit] = useState(600);
  const codeScrollFrameRef = useRef<number | null>(null);
  const tabLoadIdRef = useRef(0);
  const fileLoadIdRef = useRef(0);
  const [search, setSearch] = useState("");
  const [branchSearch, setBranchSearch] = useState("");
  const [compareBase, setCompareBase] = useState("");
  const [compareHead, setCompareHead] = useState("");
  const [compareLoading, setCompareLoading] = useState(false);
  const [changeAnalysis, setChangeAnalysis] = useState<any>(null);
  const [changeAnalysisLoading, setChangeAnalysisLoading] = useState(false);
  const [issueDetail, setIssueDetail] = useState<any>(null);
  const [issueComment, setIssueComment] = useState("");
  const [issueSaving, setIssueSaving] = useState(false);
  const [issueDraft, setIssueDraft] = useState({ title: "", body: "", labels: "", assignees: "", milestone: "" });
  const [pullDetail, setPullDetail] = useState<any>(null);
  const [pullComment, setPullComment] = useState("");
  const [pullSaving, setPullSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showBlame, setShowBlame] = useState(false);
  const [blameLoading, setBlameLoading] = useState(false);
  const [blame, setBlame] = useState<any[]>([]);
  const [hoveredCommitSha, setHoveredCommitSha] = useState<string | null>(null);
  const [commitDetail, setCommitDetail] = useState<any>(null);
  const [codeScrollTop, setCodeScrollTop] = useState(0);
  const [reconnecting, setReconnecting] = useState(false);

  // In-app creation modals (replacing window.prompt)
  const [showBranchModal, setShowBranchModal] = useState(false);
  const [newBranchName, setNewBranchName] = useState("");
  const [branchCreating, setBranchCreating] = useState(false);

  const [showIssueModal, setShowIssueModal] = useState(false);
  const [newIssueTitle, setNewIssueTitle] = useState("");
  const [newIssueBody, setNewIssueBody] = useState("");
  const [issueCreating, setIssueCreating] = useState(false);

  const [showPullModal, setShowPullModal] = useState(false);
  const [newPullTitle, setNewPullTitle] = useState("");
  const [newPullBody, setNewPullBody] = useState("");
  const [newPullHead, setNewPullHead] = useState("");
  const [newPullBase, setNewPullBase] = useState("");
  const [pullCreating, setPullCreating] = useState(false);

  const projectId = currentProject?.id;
  const tabs = useMemo(() => [
    ["code", FileCode2, isPt ? "Código" : "Code"],
    ["branches", GitBranch, "Branches"],
    ["commits", GitCommit, "Commits"],
    ["pulls", GitPullRequest, "Pull Requests"],
    ["issues", CircleDot, "Issues"],
    ["releases", Package, "Releases"],
    ["tags", Tag, "Tags"],
    ["contributors", Users, isPt ? "Contribuidores" : "Contributors"],
    ["activity", Activity, isPt ? "Atividade" : "Activity"],
  ] as const, [isPt]);

  const request = async (path: string, init?: RequestInit) => {
    const res = await fetch(path, {
      ...init,
      credentials: "include",
      headers: { ...(await authenticatedHeaders({}, true)), ...(init?.headers || {}) },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(body.error || `Request failed (${res.status})`);
      (err as any).status = res.status;
      (err as any).isRateLimit = Boolean(body.isRateLimit || res.status === 429 || /rate limit/i.test(body.error || ""));
      (err as any).isUnauthorized = Boolean(body.isUnauthorized || res.status === 401 || res.status === 403);
      (err as any).isHtml = Boolean(body.isHtml);
      throw err;
    }
    return body;
  };

  const handleConnectGitHub = async () => {
    setReconnecting(true);
    try {
      await connectGitHub();
      await loadBranches();
      await loadTab();
    } catch (err: any) {
      toast.error(isPt ? "Falha ao conectar GitHub" : "GitHub connection failed", err?.message || String(err));
    } finally {
      setReconnecting(false);
    }
  };

  const loadWatchStatus = async () => {
    if (!projectId) return;
    try {
      const existing = await request(`/api/repository/watch?projectId=${encodeURIComponent(projectId)}`);
      const isWatching = Array.isArray(existing.watchTargets)
        ? existing.watchTargets.some((w: any) => w.type === "repository")
        : false;
      setWatchActive(isWatching);
    } catch {
      // keep existing toggle state
    }
  };

  const loadBranches = async () => {
    if (!projectId) return;
    try {
      const body = await request(`/api/repository/branches?projectId=${encodeURIComponent(projectId)}&per_page=100`);
      const next = Array.isArray(body.branches) ? body.branches : [];
      setBranches(next);
      if (!compareBase) setCompareBase(currentProject?.defaultBranch || currentProject?.branch || next[0]?.name || "");
      if (!compareHead) setCompareHead(currentProject?.branch || next[1]?.name || next[0]?.name || "");
    } catch (error: any) {
      const msg = error?.message || String(error);
      const isRateLimit = Boolean(error?.isRateLimit || error?.status === 429 || /rate limit/i.test(msg));
      const isUnauthorized = Boolean(error?.isUnauthorized || error?.status === 401 || error?.status === 403 || isRateLimit);
      setData((prev: any) => ({ ...prev, error: msg, isRateLimit, isUnauthorized }));
    }
  };

  const loadTab = async () => {
    if (!projectId) return;
    const loadId = ++tabLoadIdRef.current;
    setLoading(true);
    try {
      const q = encodeURIComponent(projectId);
      const branch = encodeURIComponent(currentProject?.branch || "");
      let nextData: any = {};
      if (tab === "code") {
        nextData = await request(`/api/repository/tree?projectId=${q}&ref=${branch}`);
        if (loadId === tabLoadIdRef.current) {
          setLoadedTreeDirs(new Set([""]));
          setExpandedDirs(new Set());
          setLoadingTreeDirs(new Set());
        }
      } else if (tab === "branches") nextData = await request(`/api/repository/branches?projectId=${q}&per_page=100`);
      else if (tab === "commits") nextData = await request(`/api/repository/commits?projectId=${q}&per_page=50`);
      else if (tab === "pulls") nextData = await request(`/api/repository/pulls?projectId=${q}&state=all&per_page=50`);
      else if (tab === "issues") nextData = await request(`/api/repository/issues?projectId=${q}&state=all&per_page=50`);
      else if (tab === "releases") nextData = await request(`/api/repository/releases?projectId=${q}&per_page=50`);
      else if (tab === "tags") nextData = await request(`/api/repository/tags?projectId=${q}&per_page=100`);
      else if (tab === "contributors") nextData = await request(`/api/repository/contributors?projectId=${q}&per_page=50`);
      else if (tab === "activity") nextData = await request(`/api/repository/activity?projectId=${q}&per_page=25`);
      if (loadId === tabLoadIdRef.current) setData(nextData);
    } catch (error: any) {
      if (loadId !== tabLoadIdRef.current) return;
      const msg = error?.message || String(error);
      const isRateLimit = Boolean(error?.isRateLimit || error?.status === 429 || /rate limit/i.test(msg));
      const isUnauthorized = Boolean(error?.isUnauthorized || error?.status === 401 || error?.status === 403 || isRateLimit);
      setData({ error: msg, isRateLimit, isUnauthorized });
    } finally {
      if (loadId === tabLoadIdRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    tabLoadIdRef.current += 1;
    fileLoadIdRef.current += 1;
    setSelectedFile(null);
    setFileLoading(false);
    setFileHistoryLoading(false);
    setShowFileHistory(false);
    setSearch("");
    setTreeRowLimit(600);
    setBlame([]);
    setShowBlame(false);
    setExpandedDirs(new Set());
    setLoadedTreeDirs(new Set());
    setLoadingTreeDirs(new Set());
    void loadTab();
  }, [projectId, tab, currentProject?.branch]);

  useEffect(() => {
    void loadBranches();
    void loadWatchStatus();
  }, [projectId, currentProject?.defaultBranch, currentProject?.branch]);

  if (!currentProject) {
    return <div className="p-8 max-w-4xl mx-auto"><EmptyState title={isPt ? "Nenhum repositório conectado" : "No repository connected"} description={isPt ? "Conecte um repositório GitHub para navegar pelo código e histórico reais." : "Connect a GitHub repository to browse its real code and history."} /></div>;
  }

  const openFile = async (path: string) => {
    const loadId = ++fileLoadIdRef.current;
    const branch = currentProject?.branch || "";
    setSelectedFile(path);
    setFileLoading(true);
    setShowFileHistory(false);
    setFileHistoryLoading(false);
    setData((prev: any) => ({ ...prev, file: null, fileHistory: undefined, error: null }));
    setBlame([]);
    setShowBlame(false);
    setCodeScrollTop(0);
    try {
      // File content is the critical path. History is loaded only when requested.
      const file = await request(
        `/api/repository/file?projectId=${encodeURIComponent(projectId!)}&path=${encodeURIComponent(path)}&ref=${encodeURIComponent(branch)}`
      );
      if (loadId !== fileLoadIdRef.current || projectId !== currentProject?.id || branch !== currentProject?.branch) return;
      setData((prev: any) => ({ ...prev, file, fileHistory: undefined, error: null }));
      setAiContext({
        type: "file",
        label: path,
        path,
        content: typeof file.content === "string" ? file.content.slice(0, 24000) : undefined,
      });
    } catch (error: any) {
      if (loadId !== fileLoadIdRef.current) return;
      const msg = error?.message || String(error);
      const isRateLimit = Boolean(error?.isRateLimit || error?.status === 429 || /rate limit/i.test(msg));
      const isUnauthorized = Boolean(error?.isUnauthorized || error?.status === 401 || error?.status === 403 || isRateLimit);
      setData((prev: any) => ({ ...prev, file: null, error: msg, isRateLimit, isUnauthorized }));
    } finally {
      if (loadId === fileLoadIdRef.current) setFileLoading(false);
    }
  };

  const loadDirectory = async (path: string) => {
    if (!projectId || loadedTreeDirs.has(path) || loadingTreeDirs.has(path)) return;
    const branch = currentProject?.branch || "";
    const treeLoadId = tabLoadIdRef.current;
    setLoadingTreeDirs((current) => new Set(current).add(path));
    try {
      const body = await request(
        `/api/repository/tree?projectId=${encodeURIComponent(projectId)}&ref=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}`
      );
      if (treeLoadId !== tabLoadIdRef.current || tab !== "code" || projectId !== currentProject?.id || branch !== currentProject?.branch) return;
      setData((previous: any) => {
        const merged = new Map<string, any>((Array.isArray(previous.tree) ? previous.tree : []).map((item: any) => [item.path, item]));
        for (const item of Array.isArray(body.tree) ? body.tree : []) merged.set(item.path, item);
        return { ...previous, tree: [...merged.values()] };
      });
      setLoadedTreeDirs((current) => new Set(current).add(path));
    } catch (error) {
      toast.error(
        isPt ? "Não foi possível abrir a pasta" : "Could not open folder",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setLoadingTreeDirs((current) => {
        const next = new Set(current);
        next.delete(path);
        return next;
      });
    }
  };

  const toggleDirectory = (path: string) => {
    const isExpanded = expandedDirs.has(path);
    setExpandedDirs((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
    if (!isExpanded) void loadDirectory(path);
  };

  const loadFileHistory = async () => {
    if (!selectedFile || !projectId || !currentProject) return;
    if (showFileHistory) {
      setShowFileHistory(false);
      return;
    }
    if (Array.isArray(data.fileHistory)) {
      setShowFileHistory(true);
      return;
    }
    const fileLoadId = fileLoadIdRef.current;
    const filePath = selectedFile;
    const branch = currentProject.branch;
    setFileHistoryLoading(true);
    try {
      const history = await request(
        `/api/repository/file-history?projectId=${encodeURIComponent(projectId)}&path=${encodeURIComponent(selectedFile)}&ref=${encodeURIComponent(currentProject.branch)}&per_page=12`
      );
      if (fileLoadId !== fileLoadIdRef.current || selectedFile !== filePath || data.file?.path !== filePath || currentProject?.branch !== branch) return;
      setData((previous: any) => ({ ...previous, fileHistory: Array.isArray(history.commits) ? history.commits : [] }));
      setShowFileHistory(true);
    } catch (error) {
      toast.error(isPt ? "Falha ao carregar histórico" : "Could not load file history", error instanceof Error ? error.message : String(error));
    } finally {
      setFileHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (tab !== "code" || !Array.isArray(data?.tree) || data.tree.length === 0 || selectedFile) return;
    const files = data.tree.filter((item: any) => item.type === "blob" && typeof item.path === "string");
    if (!files.length) return;
    const preferred =
      files.find((file: any) => file.path === "README.md" || file.path === "src/App.tsx" || file.path === "package.json") ||
      files.find((file: any) => !file.path.includes("/")) ||
      files[0];
    if (preferred?.path) void openFile(preferred.path);
  }, [tab, data?.tree, selectedFile]);

  const switchBranch = async (branch: string) => {
    if (!branch || branch === currentProject.branch) return;
    try {
      await updateCurrentProject({ branch });
      setData({});
      setSelectedFile(null);
      setTab("code");
      toast.success(isPt ? "Branch alternada" : "Switched branch", branch);
    } catch (error) {
      toast.error(isPt ? "Erro ao alternar branch" : "Failed to switch branch", error instanceof Error ? error.message : String(error));
    }
  };

  const createBranch = () => {
    setNewBranchName("");
    setShowBranchModal(true);
  };

  const submitCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newBranchName.trim();
    if (!name) return;
    setBranchCreating(true);
    try {
      await request("/api/repository/branches", {
        method: "POST",
        body: JSON.stringify({ projectId, name, from: currentProject.branch || currentProject.defaultBranch }),
      });
      toast.success(isPt ? "Branch criada" : "Branch created", name);
      setShowBranchModal(false);
      setNewBranchName("");
      await loadBranches();
      if (tab === "branches") await loadTab();
    } catch (error) {
      toast.error(isPt ? "Erro ao criar branch" : "Failed to create branch", error instanceof Error ? error.message : String(error));
    } finally {
      setBranchCreating(false);
    }
  };

  const compareBranches = async () => {
    if (!compareBase || !compareHead || compareBase === compareHead) return;
    setCompareLoading(true);
    try {
      setData((await request(`/api/repository/compare?projectId=${encodeURIComponent(projectId!)}&base=${encodeURIComponent(compareBase)}&head=${encodeURIComponent(compareHead)}`)));
    } catch (error) {
      setData({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      setCompareLoading(false);
    }
  };

  const toggleWatch = async () => {
    try {
      const existing = await request(`/api/repository/watch?projectId=${encodeURIComponent(projectId!)}`);
      const repositoryWatch = Array.isArray(existing.watchTargets)
        ? existing.watchTargets.find((watch: any) => watch.type === "repository")
        : null;
      const nextEnabled = !repositoryWatch;
      await request("/api/repository/watch", {
        method: "POST",
        body: JSON.stringify({
          projectId,
          type: "repository",
          target: currentProject.repository,
          enabled: nextEnabled,
        }),
      });
      setWatchActive(nextEnabled);
      toast.success(
        nextEnabled
          ? (isPt ? "Observação ativada" : "Watching repository")
          : (isPt ? "Observação desativada" : "Stopped watching repository"),
        currentProject.repository
      );
    } catch (error) {
      toast.error(isPt ? "Erro ao atualizar observação" : "Watch toggle failed", error instanceof Error ? error.message : String(error));
    }
  };

  const createIssue = () => {
    setNewIssueTitle("");
    setNewIssueBody("");
    setShowIssueModal(true);
  };

  const submitCreateIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newIssueTitle.trim();
    if (!title) return;
    setIssueCreating(true);
    try {
      await request("/api/repository/issues", {
        method: "POST",
        body: JSON.stringify({ projectId, title, body: newIssueBody.trim() }),
      });
      toast.success(isPt ? "Issue criada" : "Issue created", title);
      setShowIssueModal(false);
      setNewIssueTitle("");
      setNewIssueBody("");
      await loadTab();
    } catch (error) {
      toast.error(isPt ? "Erro ao criar issue" : "Failed to create issue", error instanceof Error ? error.message : String(error));
    } finally {
      setIssueCreating(false);
    }
  };

  const openIssue = async (number: number) => {
    try {
      const detail = await request(`/api/repository/issues/${number}?projectId=${encodeURIComponent(projectId!)}`);
      setIssueDetail(detail);
      const issue = detail.issue || {};
      setIssueDraft({
        title: issue.title || "",
        body: issue.body || "",
        labels: Array.isArray(issue.labels) ? issue.labels.map((label: any) => label.name).join(", ") : "",
        assignees: Array.isArray(issue.assignees) ? issue.assignees.map((user: any) => user.login).join(", ") : "",
        milestone: issue.milestone?.number != null ? String(issue.milestone.number) : "",
      });
    } catch (error) {
      toast.error(isPt ? "Erro ao carregar issue" : "Failed to load issue", error instanceof Error ? error.message : String(error));
    }
  };

  const saveIssue = async () => {
    if (!issueDetail?.issue?.number) return;
    setIssueSaving(true);
    try {
      const labels = issueDraft.labels.split(",").map((v) => v.trim()).filter(Boolean);
      const assignees = issueDraft.assignees.split(",").map((v) => v.trim()).filter(Boolean);
      const body = await request(`/api/repository/issues/${issueDetail.issue.number}`, {
        method: "PATCH",
        body: JSON.stringify({
          projectId,
          title: issueDraft.title,
          body: issueDraft.body,
          labels,
          assignees,
          milestone: issueDraft.milestone ? Number(issueDraft.milestone) : null,
        }),
      });
      setIssueDetail((prev: any) => ({ ...prev, issue: body.issue }));
      toast.success(isPt ? "Issue atualizada" : "Issue updated");
      await loadTab();
    } catch (error) {
      toast.error(isPt ? "Erro ao salvar issue" : "Failed to save issue", error instanceof Error ? error.message : String(error));
    } finally {
      setIssueSaving(false);
    }
  };

  const toggleIssueState = async () => {
    if (!issueDetail?.issue?.number) return;
    setIssueSaving(true);
    try {
      const nextState = issueDetail.issue.state === "open" ? "closed" : "open";
      const body = await request(`/api/repository/issues/${issueDetail.issue.number}`, {
        method: "PATCH",
        body: JSON.stringify({ projectId, state: nextState }),
      });
      setIssueDetail((prev: any) => ({ ...prev, issue: body.issue }));
      toast.success(nextState === "closed" ? (isPt ? "Issue fechada" : "Issue closed") : (isPt ? "Issue reaberta" : "Issue reopened"));
      await loadTab();
    } catch (error) {
      toast.error(isPt ? "Erro ao atualizar status da issue" : "Failed to update issue state", error instanceof Error ? error.message : String(error));
    } finally {
      setIssueSaving(false);
    }
  };

  const postIssueComment = async () => {
    if (!issueDetail?.issue?.number || !issueComment.trim()) return;
    setIssueSaving(true);
    try {
      await request(`/api/repository/issues/${issueDetail.issue.number}/comments`, {
        method: "POST",
        body: JSON.stringify({ projectId, body: issueComment.trim() }),
      });
      setIssueComment("");
      const refreshed = await request(`/api/repository/issues/${issueDetail.issue.number}?projectId=${encodeURIComponent(projectId!)}`);
      setIssueDetail(refreshed);
      toast.success(isPt ? "Comentário publicado" : "Comment posted");
    } catch (error) {
      toast.error(isPt ? "Erro ao comentar" : "Failed to post comment", error instanceof Error ? error.message : String(error));
    } finally {
      setIssueSaving(false);
    }
  };

  const openPull = async (number: number) => {
    try {
      setPullDetail(await request(`/api/repository/pulls/${number}?projectId=${encodeURIComponent(projectId!)}`));
    } catch (error) {
      toast.error(isPt ? "Erro ao carregar pull request" : "Failed to load pull request", error instanceof Error ? error.message : String(error));
    }
  };

  const togglePullState = async () => {
    if (!pullDetail?.pull?.number) return;
    setPullSaving(true);
    try {
      const nextState = pullDetail.pull.state === "open" ? "closed" : "open";
      const body = await request(`/api/repository/pulls/${pullDetail.pull.number}`, {
        method: "PATCH",
        body: JSON.stringify({ projectId, state: nextState }),
      });
      setPullDetail((prev: any) => ({ ...prev, pull: body.pull }));
      toast.success(nextState === "closed" ? (isPt ? "Pull request fechado" : "Pull request closed") : (isPt ? "Pull request reaberto" : "Pull request reopened"));
      await loadTab();
    } catch (error) {
      toast.error(isPt ? "Erro ao atualizar pull request" : "Failed to update pull request", error instanceof Error ? error.message : String(error));
    } finally {
      setPullSaving(false);
    }
  };

  const createPull = () => {
    setNewPullTitle("");
    setNewPullBody("");
    setNewPullHead(currentProject?.branch || "");
    setNewPullBase(currentProject?.defaultBranch || "main");
    setShowPullModal(true);
  };

  const submitCreatePull = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newPullTitle.trim();
    const head = newPullHead.trim();
    const base = newPullBase.trim();
    if (!title || !head || !base) return;
    setPullCreating(true);
    try {
      await request("/api/repository/pulls", {
        method: "POST",
        body: JSON.stringify({ projectId, title, body: newPullBody.trim(), head, base }),
      });
      toast.success(isPt ? "Pull request criado" : "Pull request opened", title);
      setShowPullModal(false);
      setNewPullTitle("");
      setNewPullBody("");
      await loadTab();
    } catch (error) {
      toast.error(isPt ? "Erro ao criar pull request" : "Failed to create pull request", error instanceof Error ? error.message : String(error));
    } finally {
      setPullCreating(false);
    }
  };

  const postPullComment = async () => {
    if (!pullDetail?.pull?.number || !pullComment.trim()) return;
    setPullSaving(true);
    try {
      await request(`/api/repository/pulls/${pullDetail.pull.number}/comments`, {
        method: "POST",
        body: JSON.stringify({ projectId, body: pullComment.trim() }),
      });
      setPullComment("");
      toast.success(isPt ? "Comentário publicado" : "Comment posted");
    } catch (error) {
      toast.error(isPt ? "Erro ao comentar" : "Failed to post comment", error instanceof Error ? error.message : String(error));
    } finally {
      setPullSaving(false);
    }
  };

  const analyzeChange = async (payload: Record<string, any>) => {
    setChangeAnalysisLoading(true);
    setChangeAnalysis(null);
    try {
      setChangeAnalysis(await request("/api/gemini/change-analysis", {
        method: "POST",
        body: JSON.stringify({ projectId, ...payload }),
      }));
    } catch (error) {
      setChangeAnalysis({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      setChangeAnalysisLoading(false);
    }
  };

  const copyFile = async () => {
    const value = data.file?.content;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  const saveCsv = async (content: string) => {
    if (!data.file?.path || !projectId) return;
    const body = await request("/api/repository/file", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId,
        path: data.file.path,
        branch: currentProject.branch,
        sha: data.file.sha,
        content,
        message: `Update ${data.file.path}`,
      }),
    });
    setData((previous: any) => ({
      ...previous,
      file: { ...previous.file, content, sha: body.sha || previous.file.sha, size: new Blob([content]).size },
    }));
    toast.success(isPt ? "CSV salvo no GitHub" : "CSV saved to GitHub");
  };

  const toggleBlame = async () => {
    if (!data.file?.path) return;
    if (showBlame) {
      setShowBlame(false);
      return;
    }

    if (blame.length > 0) {
      setShowBlame(true);
      return;
    }

    setBlameLoading(true);
    try {
      const body = await request(
        `/api/repository/file-blame?projectId=${encodeURIComponent(projectId!)}&path=${encodeURIComponent(data.file.path)}&ref=${encodeURIComponent(currentProject.branch)}`
      );
      setBlame(Array.isArray(body.ranges) ? body.ranges : []);
      setShowBlame(true);
    } catch (error) {
      console.warn("Could not retrieve blame data:", error);
      setBlame([]);
      setShowBlame(true);
    } finally {
      setBlameLoading(false);
    }
  };

  const openCommit = async (sha: string) => {
    try {
      setCommitDetail(await request(
        `/api/repository/commits/${encodeURIComponent(sha)}?projectId=${encodeURIComponent(projectId!)}`
      ));
    } catch (error) {
      console.warn("Could not load commit details:", error);
    }
  };

  const treeFiles = (data.tree || [])
    .filter((item: any) => item.type === "blob")
    .filter((item: any) => {
      const query = search.trim().toLowerCase();
      return !query || String(item.path).toLowerCase().includes(query);
    })
    .slice(0, 600);

  const treeRows = useMemo(() => {
    const sourceItems = Array.isArray(data.tree) ? data.tree : [];
    const query = search.trim().toLowerCase();
    const matchedFiles = sourceItems.filter((item: any) =>
      item.type === "blob" && (!query || String(item.path).toLowerCase().includes(query))
    );
    const matchedPaths = new Set<string>();
    const explicitDirectoryPaths = new Set<string>();
    const rows = new Map<string, { path: string; kind: "directory" | "file"; name: string; depth: number }>();

    for (const item of sourceItems) {
      if (item.type !== "tree") continue;
      const path = String(item.path || "");
      if (!path || (query && !path.toLowerCase().includes(query))) continue;
      explicitDirectoryPaths.add(path);
      const parts = path.split("/");
      rows.set(path, {
        path,
        kind: "directory",
        name: parts[parts.length - 1],
        depth: parts.length - 1,
      });
    }

    for (const item of matchedFiles) {
      const path = String(item.path);
      const parts = path.split("/");
      for (let i = 1; i < parts.length; i += 1) {
        const dirPath = parts.slice(0, i).join("/");
        matchedPaths.add(dirPath);
        if (!rows.has(dirPath)) {
          rows.set(dirPath, {
            path: dirPath,
            kind: "directory",
            name: parts[i - 1],
            depth: i - 1,
          });
        }
      }
      rows.set(path, {
        path,
        kind: "file",
        name: parts[parts.length - 1],
        depth: Math.max(0, parts.length - 1),
      });
    }

    const isHidden = (path: string) => {
      const parts = path.split("/");
      for (let i = 1; i < parts.length; i += 1) {
        if (!expandedDirs.has(parts.slice(0, i).join("/"))) return true;
      }
      return false;
    };

    return [...rows.values()]
      .filter((row) => row.kind === "file" || matchedPaths.has(row.path) || explicitDirectoryPaths.has(row.path))
      .filter((row) => !isHidden(row.path))
      .sort((a, b) => {
        const parentA = a.path.split("/").slice(0, -1).join("/");
        const parentB = b.path.split("/").slice(0, -1).join("/");
        if (parentA === parentB && a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
        return a.path.localeCompare(b.path);
      });
  }, [data.tree, search, expandedDirs]);

  const blameForLine = (lineNumber: number) =>
    blame.find((range) => lineNumber >= Number(range.startingLine) && lineNumber <= Number(range.endingLine)) || null;

  const filteredBranches = branches.filter((b) => String(b.name).toLowerCase().includes(branchSearch.toLowerCase()));
  const commits = data.commits || [];
  const pulls = data.pulls || [];
  const issues = data.issues || [];
  const releases = data.releases || [];
  const tags = data.tags || [];
  const contributors = data.contributors || [];
  const activity = data.events || [];
  const codeLines = useMemo(
    () => (data.file?.content ? String(data.file.content).split("\n") : []),
    [data.file?.content]
  );
  const lineCount = codeLines.length;
  const codeLanguage = data.file?.path ? languageFromPath(data.file.path) : "text";
  const codeLineHeight = 20;
  const codeHeaderHeight = showBlame ? 36 : 0;
  const codeWindow = useMemo(() => {
    const viewportHeight = 720;
    const firstVisible = Math.max(0, Math.floor(Math.max(0, codeScrollTop - codeHeaderHeight) / codeLineHeight) - 80);
    const lastVisible = Math.min(
      codeLines.length,
      Math.ceil(Math.max(0, codeScrollTop - codeHeaderHeight + viewportHeight) / codeLineHeight) + 80
    );
    return {
      start: firstVisible,
      end: Math.max(firstVisible, lastVisible),
      top: firstVisible * codeLineHeight,
      bottom: Math.max(0, (codeLines.length - lastVisible) * codeLineHeight),
    };
  }, [codeLines.length, codeHeaderHeight, codeScrollTop]);
  const visibleTreeRows = useMemo(() => treeRows.slice(0, treeRowLimit), [treeRows, treeRowLimit]);
  const selectedNodeIds = useMemo(
    () => new Set((graphNodes || []).filter((node: any) => node.filePath === data.file?.path).map((node: any) => node.id)),
    [graphNodes, data.file?.path]
  );
  const fileSymbols = useMemo(
    () => (graphNodes || []).filter((node: any) => node.filePath === data.file?.path && node.symbol && node.parentId).slice(0, 40),
    [graphNodes, data.file?.path]
  );
  const fileDependencies = useMemo(
    () => (graphEdges || [])
      .filter((edge: any) => selectedNodeIds.has(edge.from) && edge.label === "imports")
      .map((edge: any) => (graphNodes || []).find((node: any) => node.id === edge.to))
      .filter(Boolean),
    [graphEdges, graphNodes, selectedNodeIds]
  );
  const fileDependents = useMemo(
    () => (graphEdges || [])
      .filter((edge: any) => selectedNodeIds.has(edge.to) && edge.label === "imports")
      .map((edge: any) => (graphNodes || []).find((node: any) => node.id === edge.from))
      .filter(Boolean),
    [graphEdges, graphNodes, selectedNodeIds]
  );
  const compare = data.compare;

  return (
    <div className="p-6 sm:p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col gap-4 border-b border-zinc-200/70 dark:border-zinc-800 pb-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono mb-1">{isPt ? "Repositório" : "Repository"}</div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] truncate text-zinc-950 dark:text-zinc-50">{currentProject.repository}</h1>
            <div className="flex flex-wrap items-center gap-2.5 mt-2">
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 py-1 text-xs font-mono">
                <GitBranch className="w-3.5 h-3.5 text-zinc-400" />
                <select value={currentProject.branch} onChange={(e) => void switchBranch(e.target.value)} className="bg-transparent outline-none cursor-pointer">
                  {branches.length === 0 && <option value={currentProject.branch}>{currentProject.branch}</option>}
                  {branches.map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}
                </select>
              </div>
              <span className="text-xs text-zinc-500">{currentProject.language}</span>
              <span className="text-zinc-300 dark:text-zinc-700">·</span>
              <span className="text-xs text-zinc-500">{currentProject.framework}</span>
              {currentProject.defaultBranch && <span className="text-xs text-zinc-400 font-mono">{isPt ? "padrão" : "default"}: {currentProject.defaultBranch}</span>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void toggleWatch()}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                watchActive
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
              }`}
            >
              <Eye className="w-4 h-4" />
              <span>{watchActive ? (isPt ? "Observando" : "Watching") : (isPt ? "Observar" : "Watch")}</span>
            </button>
            <button type="button" onClick={() => void loadTab()} disabled={loading} className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs font-medium cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/60 transition-colors">
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} /> {isPt ? "Atualizar" : "Refresh"}
            </button>
            <a href={`https://github.com/${currentProject.repository}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs font-medium hover:opacity-90 transition-opacity">
              GitHub <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        </div>

        <div className="flex flex-wrap gap-1">
          {tabs.map(([id, Icon, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)} className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs cursor-pointer ${tab === id ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"}`}>
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>
      </div>

      {data.error && (
        <div className="p-4 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 space-y-3">
          <div className="flex items-start space-x-3">
            <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <h3 className="text-xs font-semibold text-rose-900 dark:text-rose-100">
                {data.isRateLimit
                  ? (isPt ? "Limite da API do GitHub atingido" : "GitHub API Rate Limit Reached")
                  : data.isUnauthorized
                  ? (isPt ? "Autorização do GitHub necessária" : "GitHub Authorization Required")
                  : (isPt ? "Erro ao carregar repositório" : "Repository Fetch Issue")}
              </h3>
              <p className="text-xs mt-1 leading-relaxed opacity-90">{data.error}</p>
              {data.isRateLimit && (
                <p className="text-[11px] mt-1.5 text-rose-700 dark:text-rose-300">
                  {isPt
                    ? "Dica: chamadas sem autenticação ao GitHub são limitadas a 60 req/hora. Conectar sua conta GitHub libera até 5.000 req/hora e acesso a repositórios privados."
                    : "Tip: Unauthenticated GitHub API calls are limited to 60 requests/hour per IP. Connecting your GitHub account via OAuth provides 5,000 requests/hour and private repo access."}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-rose-200/60 dark:border-rose-900/40">
            {(data.isRateLimit || data.isUnauthorized) && (
              <button
                type="button"
                onClick={() => void handleConnectGitHub()}
                disabled={reconnecting}
                className="px-3.5 py-1.5 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs font-medium hover:opacity-90 flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${reconnecting ? "animate-spin" : ""}`} />
                <span>{reconnecting ? (isPt ? "Conectando..." : "Connecting...") : (isPt ? "Conectar Conta GitHub" : "Connect GitHub Account")}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadTab()}
              disabled={loading}
              className="px-3 py-1.5 rounded-xl border border-rose-300 dark:border-rose-800 text-xs font-medium hover:bg-rose-100 dark:hover:bg-rose-900/50 flex items-center space-x-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isPt ? "Tentar Novamente" : "Try Again"}</span>
            </button>
          </div>
        </div>
      )}
      {loading && <div className="py-10 text-center text-xs text-zinc-400">{isPt ? "Carregando dados reais do repositório…" : "Loading real repository data…"}</div>}

      {!loading && tab === "code" && (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(280px,360px)_minmax(0,1fr)] gap-4 items-start">
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white/70 dark:bg-zinc-950/40 overflow-hidden xl:h-[min(64vh,720px)] xl:flex xl:flex-col">
            <div className="px-4 pt-4 pb-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/50">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-[0.16em] font-semibold text-zinc-400">{isPt ? "Explorador de arquivos" : "File explorer"}</div>
                  <div className="mt-1 text-xs font-semibold truncate">{currentProject.repository}</div>
                  <div className="mt-1 flex items-center gap-1.5 text-[9px] text-zinc-500">
                    <GitBranch className="h-3 w-3" /> {currentProject.branch}
                    <span className="text-zinc-700">·</span>
                    {isPt ? "pastas sob demanda" : "folders on demand"}
                  </div>
                </div>
                <span className="shrink-0 rounded-md bg-zinc-200/70 dark:bg-zinc-800 px-1.5 py-1 text-[9px] font-mono text-zinc-500 tabular-nums">{treeFiles.length} {isPt ? "arquivos carregados" : "loaded files"}</span>
              </div>
              <div className="relative mt-3">
                <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-zinc-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={isPt ? "Filtrar itens carregados…" : "Filter loaded items…"} className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/70 pl-9 pr-3 py-2 text-xs outline-none focus:border-sky-400 dark:focus:border-sky-700" />
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-2 overscroll-contain">
              {visibleTreeRows.map((item) => (
                item.kind === "directory" ? (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => toggleDirectory(item.path)}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg font-mono text-[10px] text-zinc-500 hover:bg-sky-50 dark:hover:bg-sky-950/30 hover:text-zinc-800 dark:hover:text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer"
                    style={{ paddingLeft: `${8 + item.depth * 14}px` }}
                    aria-expanded={expandedDirs.has(item.path)}
                    title={item.path}
                  >
                    {loadingTreeDirs.has(item.path)
                      ? <Loader2 className="w-3 h-3 shrink-0 animate-spin text-sky-500" />
                      : expandedDirs.has(item.path)
                        ? <ChevronDown className="w-3 h-3 shrink-0 text-sky-500" />
                        : <ChevronRight className="w-3 h-3 shrink-0 text-zinc-400" />}
                    <Folder className={`w-3.5 h-3.5 shrink-0 ${expandedDirs.has(item.path) ? "text-sky-500" : "text-zinc-400"}`} />
                    <span className="truncate">{item.name}</span>
                  </button>
                ) : (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => void openFile(item.path)}
                    className={`group w-full text-left px-2.5 py-1.5 rounded-lg font-mono text-[11px] hover:bg-sky-50 dark:hover:bg-sky-950/30 flex items-center gap-2 transition-colors cursor-pointer ${selectedFile === item.path ? "bg-sky-100/80 dark:bg-sky-950/60 text-sky-800 dark:text-sky-200 ring-1 ring-inset ring-sky-300/70 dark:ring-sky-800" : "text-zinc-600 dark:text-zinc-400"}`}
                    style={{ paddingLeft: `${8 + item.depth * 14}px` }}
                    title={item.path}
                  >
                    <LanguageColorDot filename={item.name} size="xs" className="shrink-0" />
                    <span className="w-5 shrink-0 text-center text-[8px] font-semibold tracking-tight group-hover:text-sky-500" style={{ color: getLanguageColorByExtension(item.name) }}>{item.name.split(".").pop()?.slice(0, 4).toUpperCase() || "FILE"}</span>
                    <FileCode2 className={`w-3.5 h-3.5 shrink-0 ${selectedFile === item.path ? "text-sky-500" : "text-zinc-400"}`} />
                    <span className="truncate">{item.name}</span>
                  </button>
                )
              ))}
              {treeRows.length === 0 && <p className="p-6 text-center text-xs text-zinc-400">{isPt ? "Nenhum item carregado corresponde à busca." : "No loaded item matches your search."}</p>}
              {treeRowLimit < treeRows.length && (
                <button
                  type="button"
                  onClick={() => setTreeRowLimit((limit) => Math.min(treeRows.length, limit + 500))}
                  className="mt-2 w-full rounded-lg border border-zinc-200 px-3 py-2 text-[10px] font-medium text-zinc-500 transition-colors hover:border-zinc-400 hover:text-zinc-900 dark:border-zinc-800 dark:hover:border-zinc-600 dark:hover:text-zinc-100"
                >
                  {isPt ? `Carregar mais itens (${treeRows.length - treeRowLimit} restantes)` : `Load more items (${treeRows.length - treeRowLimit} remaining)`}
                </button>
              )}
            </div>
          </div>

          <div className="min-w-0 space-y-4">
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-950 shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-zinc-800 bg-zinc-900 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[10px] text-zinc-500 font-mono">
                    {data.file?.path ? <LanguageColorDot filename={data.file.path} size="xs" /> : <FileCode2 className="w-3.5 h-3.5 text-sky-400" />}
                    <span>{isPt ? "VISUALIZADOR DE CÓDIGO" : "CODE VIEW"}</span>
                  </div>
                  <div className="mt-1 font-mono text-xs text-zinc-100 truncate flex items-center gap-2">
                    {data.file?.path && <span className="w-2 h-2 rounded-full inline-block shrink-0" style={{ backgroundColor: getLanguageColorByExtension(data.file.path) }} />}
                    <span>{data.file?.path || (isPt ? "Selecione um arquivo" : "Select a file")}</span>
                  </div>
                  {data.file?.path && (
                    <>
                      <div className="flex flex-wrap items-center gap-1 mt-1">
                        {data.file.path.split("/").map((part: string, index: number) => <React.Fragment key={`${part}-${index}`}><span className={`font-mono text-[10px] ${index === data.file.path.split("/").length - 1 ? "text-sky-300" : "text-zinc-500"}`}>{part}</span>{index < data.file.path.split("/").length - 1 && <ChevronRight className="w-3 h-3 text-zinc-700" />}</React.Fragment>)}
                      </div>
                      <div className="text-[10px] text-zinc-500 mt-1 tabular-nums">{languageFromPath(data.file.path)} · {lineCount} {isPt ? "linhas" : "lines"} · {Number(data.file.size || 0).toLocaleString()} bytes · {currentProject.branch}</div>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <button type="button" onClick={() => void copyFile()} disabled={!data.file?.content} className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-700 text-[11px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer">
                      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} {copied ? (isPt ? "Copiado" : "Copied") : (isPt ? "Copiar" : "Copy")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadFileHistory()}
                      disabled={!data.file?.path || fileHistoryLoading}
                      className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${showFileHistory ? "border-sky-500/60 bg-sky-500/10 text-sky-300" : "border-zinc-700 text-zinc-300 hover:bg-zinc-800"}`}
                    >
                      {fileHistoryLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Clock3 className="w-3 h-3" />}
                      {fileHistoryLoading ? (isPt ? "Carregando…" : "Loading…") : showFileHistory ? (isPt ? "Ocultar histórico" : "Hide history") : (isPt ? "Histórico" : "History")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleBlame()}
                      disabled={blameLoading || !data.file?.content || binaryExtension(data.file?.path || "") === "csv"}
                      className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                        showBlame
                          ? "border-sky-400 bg-sky-950/40 text-sky-300"
                          : "border-zinc-700 hover:bg-zinc-800 text-zinc-300"
                      }`}
                      title={isPt ? "Alternar anotações de git blame" : "Toggle git blame annotations to view authorship, commit hash, date, and commit message for each line"}
                    >
                      {blameLoading ? (
                        <RefreshCw className="w-3 h-3 animate-spin text-sky-400" />
                      ) : (
                        <GitCommit className="w-3 h-3" />
                      )}
                      <span>{blameLoading ? (isPt ? "Carregando Blame…" : "Loading Blame…") : showBlame ? (isPt ? "Ocultar Blame" : "Hide Blame") : "Git Blame"}</span>
                      {showBlame && blame.length > 0 && (
                        <span className="ml-0.5 px-1.5 py-0.5 rounded-md text-[9px] bg-sky-500/20 text-sky-300 font-mono tabular-nums">
                          {blame.length}
                        </span>
                      )}
                    </button>
                    <button type="button" disabled={!data.file?.path} onClick={() => data.file?.path && void analyzeChange({ path: data.file.path, question: "Analyze this file's current repository state, recent history, related graph relationships, and potential impact of changing it." })} className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-700 text-[11px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer">
                      <Sparkles className="w-3 h-3" /> {isPt ? "Analisar" : "Analyze"}
                    </button>
                    <button type="button" onClick={() => setIsAskAfterOpen(true)} className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-100 text-zinc-900 text-[11px] font-medium hover:opacity-90 cursor-pointer">
                      {isPt ? "Perguntar ao AFTER" : "Ask AFTER"}
                    </button>
                  </div>
              </div>
              <div
                key={data.file?.path || "empty-code-view"}
                className="h-[min(64vh,720px)] min-h-[360px] overflow-auto overscroll-contain bg-zinc-950"
                onScroll={(event) => {
                  if (codeScrollFrameRef.current !== null) return;
                  const nextScrollTop = event.currentTarget.scrollTop;
                  codeScrollFrameRef.current = window.requestAnimationFrame(() => {
                    codeScrollFrameRef.current = null;
                    setCodeScrollTop(nextScrollTop);
                  });
                }}
              >
                {fileLoading ? (
                  <div className="flex h-full min-h-[360px] flex-col items-center justify-center gap-3 text-zinc-500">
                    <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
                    <span className="text-xs">{isPt ? "Carregando arquivo do GitHub…" : "Loading file from GitHub…"}</span>
                  </div>
                ) : data.file?.isBinary ? <BinaryFilePreview file={data.file} isPt={isPt} /> : binaryExtension(data.file?.path || "") === "csv" ? <CsvFilePreview file={data.file} onSave={saveCsv} isPt={isPt} /> : data.file?.content ? (
                  <div className="min-w-max font-mono text-[11px] leading-relaxed text-zinc-100">
                    {showBlame && (
                      <div className="sticky top-0 z-10 flex border-b border-zinc-800 bg-zinc-900/95 backdrop-blur text-[10px] uppercase tracking-wider font-mono text-zinc-400 py-1.5 select-none">
                        <div className="w-64 shrink-0 px-3 flex items-center justify-between">
                          <span>{isPt ? "Autor & Commit" : "Author & Commit"}</span>
                          <span className="text-[9px] text-zinc-500 lowercase">{isPt ? "clique para abrir" : "click to inspect"}</span>
                        </div>
                        <div className="w-12 shrink-0 text-right pr-3 text-zinc-500">{isPt ? "Linha" : "Line"}</div>
                        <div className="px-3 text-zinc-500">{isPt ? "Código Fonte" : "Source Code"}</div>
                      </div>
                    )}
                    <div style={{ height: codeWindow.top }} aria-hidden="true" />
                    {codeLines.slice(codeWindow.start, codeWindow.end).map((line: string, visibleIndex: number) => {
                      const index = codeWindow.start + visibleIndex;
                      const lineNumber = index + 1;
                      const lineBlame = showBlame ? blameForLine(lineNumber) : null;
                      const isHoveredCommit = Boolean(
                        lineBlame?.commit?.oid && hoveredCommitSha === lineBlame.commit.oid
                      );
                      const prevBlame = showBlame && index > 0 ? blameForLine(lineNumber - 1) : null;
                      const isRangeHeader = !prevBlame || prevBlame.commit?.oid !== lineBlame?.commit?.oid;
                      const fileLang = languageFromPath(data.file.path);

                      return (
                        <div
                          key={index}
                          id={`code-line-${lineNumber}`}
                          className={`flex scroll-mt-24 transition-colors ${
                            isHoveredCommit ? "bg-sky-950/40" : "hover:bg-zinc-900/40"
                          }`}
                        >
                          {showBlame && (
                            <button
                              type="button"
                              onClick={() => lineBlame?.commit?.oid && void openCommit(lineBlame.commit.oid)}
                              onMouseEnter={() => lineBlame?.commit?.oid && setHoveredCommitSha(lineBlame.commit.oid)}
                              onMouseLeave={() => setHoveredCommitSha(null)}
                              className={`select-none w-64 shrink-0 px-3 py-0.5 text-left border-r border-zinc-800/80 text-[10px] leading-5 font-mono flex items-center justify-between gap-1.5 transition-colors group cursor-pointer ${
                                isHoveredCommit ? "bg-sky-950/60 text-sky-200" : "hover:bg-zinc-800/60 text-zinc-400 hover:text-zinc-100"
                              }`}
                              title={
                                lineBlame?.commit
                                  ? `${lineBlame.commit.messageHeadline || (isPt ? "Sem mensagem" : "No message")}\n\n${isPt ? "Autor" : "Author"}: ${lineBlame.commit.author?.name || lineBlame.commit.author?.login || (isPt ? "Desconhecido" : "Unknown")}\n${isPt ? "Data" : "Date"}: ${formatDate(lineBlame.commit.committedDate, isPt)}\nSHA: ${lineBlame.commit.oid}\n\n${isPt ? "Clique para inspecionar o commit" : "Click to inspect commit details"}`
                                  : (isPt ? "Sem dados de blame para esta linha" : "No blame data available for this line")
                              }
                            >
                              <div className="flex items-center gap-1.5 min-w-0 truncate">
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isRangeHeader ? "bg-sky-400" : "bg-zinc-600"}`} />
                                <span className={`truncate text-[10px] ${isRangeHeader ? "font-medium text-zinc-200" : "text-zinc-400 opacity-80"}`}>
                                  {lineBlame?.commit?.author?.login || lineBlame?.commit?.author?.name || (isPt ? "Desconhecido" : "Unknown")}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {lineBlame?.commit?.committedDate && (
                                  <span className="text-[9px] text-zinc-500 group-hover:text-zinc-400">
                                    {formatTimeAgo(lineBlame.commit.committedDate, isPt)}
                                  </span>
                                )}
                                {lineBlame?.commit?.abbreviatedOid ? (
                                  <span className="text-[9px] font-mono px-1 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-sky-400/90 group-hover:border-sky-500/50">
                                    {lineBlame.commit.abbreviatedOid}
                                  </span>
                                ) : (
                                  <span className="text-[9px] text-zinc-600">-</span>
                                )}
                              </div>
                            </button>
                          )}
                          <span className="select-none w-12 shrink-0 text-right pr-3 text-zinc-600 font-mono text-[10px] leading-5 pt-0.5 tabular-nums">
                            {lineNumber}
                          </span>
                          <code
                            className={`whitespace-pre px-3 text-[11px] leading-5 language-${fileLang}`}
                            dangerouslySetInnerHTML={{ __html: highlightLine(line, fileLang) }}
                          />
                        </div>
                      );
                    })}
                    <div style={{ height: codeWindow.bottom }} aria-hidden="true" />
                  </div>
                ) : <div className="p-8 text-xs text-zinc-500">{isPt ? "Nenhum arquivo selecionado." : "No file selected."}</div>}
              </div>
            </div>

            {data.file?.path && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">{isPt ? "Símbolos" : "Symbols"}</div>
                  <div className="mt-2 space-y-1 max-h-36 overflow-auto">
                    {fileSymbols.length ? fileSymbols.map((symbol: any, idx: number) => (
                      <button key={`sym_${symbol.id}_${idx}`} type="button" onClick={() => document.getElementById(`code-line-${symbol.line || 1}`)?.scrollIntoView({ behavior: "smooth", block: "center" })} className="w-full text-left rounded-lg px-2 py-1 text-[10px] font-mono hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer">
                        {symbol.symbol} <span className="text-zinc-400">L{symbol.line || 1}</span>
                      </button>
                    )) : <div className="text-xs text-zinc-400">{isPt ? "Sem símbolos mapeados neste arquivo." : "No symbol-level evidence for this file."}</div>}
                  </div>
                </div>
                <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">{isPt ? "Dependências" : "Dependencies"}</div>
                  <div className="mt-2 space-y-1 max-h-36 overflow-auto">
                    {fileDependencies.length ? fileDependencies.map((node: any, idx: number) => <button key={`dep_${node.id}_${idx}`} type="button" onClick={() => setAiContext({ type: "node", label: node.label, path: node.filePath })} className="w-full text-left rounded-lg px-2 py-1 text-[10px] font-mono hover:bg-zinc-100 dark:hover:bg-zinc-900 truncate cursor-pointer">{node.label}</button>) : <div className="text-xs text-zinc-400">{isPt ? "Nenhuma importação registrada." : "No recorded import relationship."}</div>}
                  </div>
                </div>
                <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">{isPt ? "Dependentes" : "Dependents"}</div>
                  <div className="mt-2 space-y-1 max-h-36 overflow-auto">
                    {fileDependents.length ? fileDependents.map((node: any, idx: number) => <button key={`dependents_${node.id}_${idx}`} type="button" onClick={() => setAiContext({ type: "node", label: node.label, path: node.filePath })} className="w-full text-left rounded-lg px-2 py-1 text-[10px] font-mono hover:bg-zinc-100 dark:hover:bg-zinc-900 truncate cursor-pointer">{node.label}</button>) : <div className="text-xs text-zinc-400">{isPt ? "Nenhum dependente registrado." : "No recorded dependent relationship."}</div>}
                  </div>
                </div>
              </div>
            )}

            {showFileHistory && (
              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4">
                <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-zinc-400 font-semibold"><Clock3 className="w-3.5 h-3.5" /> {isPt ? "Histórico do arquivo" : "File history"}</div>
                <div className="mt-3 space-y-2">
                  {data.fileHistory?.length ? data.fileHistory.map((commit: any) => (
                    <button key={commit.sha} type="button" onClick={() => void analyzeChange({ sha: commit.sha, question: "Explain what this commit changed in relation to the selected file and what should be investigated next." })} className="w-full text-left rounded-xl border border-zinc-200 dark:border-zinc-800 px-3 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-900 cursor-pointer">
                      <div className="text-xs font-medium">{commit.commit?.message?.split("\n")[0] || commit.sha}</div>
                      <div className="mt-1 text-[10px] text-zinc-400">{commit.commit?.author?.name || commit.author?.login || (isPt ? "Desconhecido" : "Unknown")} · {formatDate(commit.commit?.author?.date || commit.commit?.committer?.date, isPt)}</div>
                    </button>
                  )) : (
                    <div className="py-5 text-center text-xs text-zinc-500">
                      {isPt ? "Nenhum commit encontrado para este arquivo." : "No commits found for this file."}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {!loading && tab === "branches" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button type="button" onClick={createBranch} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium cursor-pointer"><Plus className="w-3.5 h-3.5" /> {isPt ? "Criar branch" : "Create branch"}</button>
              <div className="relative"><Search className="absolute left-2.5 top-2 w-3.5 h-3.5 text-zinc-400" /><input value={branchSearch} onChange={(e) => setBranchSearch(e.target.value)} placeholder={isPt ? "Filtrar branches" : "Filter branches"} className="pl-8 pr-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent text-xs" /></div>
            </div>
            <div className="text-[11px] text-zinc-400 tabular-nums">{filteredBranches.length} {isPt ? "branches visíveis" : "branches visible"}</div>
          </div>
          <div className="grid gap-2">
            {filteredBranches.map((b: any) => (
              <div key={b.name} className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0"><div className="font-mono text-sm truncate">{b.name}</div><div className="text-[10px] text-zinc-400 mt-1">{b.protected ? (isPt ? "Protegida" : "Protected") : (isPt ? "Desprotegida" : "Unprotected")} · {b.commit?.sha?.slice(0, 10)}</div></div>
                <button type="button" onClick={() => void switchBranch(b.name)} className={`px-3 py-1.5 rounded-lg text-[11px] cursor-pointer ${currentProject.branch === b.name ? "bg-zinc-100 dark:bg-zinc-800 text-zinc-400" : "border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800"}`}>{currentProject.branch === b.name ? (isPt ? "Atual" : "Current") : (isPt ? "Alternar" : "Switch")}</button>
              </div>
            ))}
          </div>
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold"><GitCompare className="w-4 h-4" /> {isPt ? "Comparar branches" : "Compare branches"}</div>
            <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-2">
              <select value={compareBase} onChange={(e) => setCompareBase(e.target.value)} className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2 text-xs">{branches.map((b) => <option key={`base-${b.name}`} value={b.name}>{b.name}</option>)}</select>
              <select value={compareHead} onChange={(e) => setCompareHead(e.target.value)} className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2 text-xs">{branches.map((b) => <option key={`head-${b.name}`} value={b.name}>{b.name}</option>)}</select>
              <button type="button" disabled={compareLoading || !compareBase || !compareHead || compareBase === compareHead} onClick={() => void compareBranches()} className="px-4 py-2 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs disabled:opacity-40 cursor-pointer">{compareLoading ? (isPt ? "Comparando…" : "Comparing…") : (isPt ? "Comparar" : "Compare")}</button>
            </div>
            {compare && (
              <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900/60 p-3 text-xs">
                <div className="font-medium">{compare.base?.label || compareBase} → {compare.head?.label || compareHead}</div>
                <div className="mt-1 text-zinc-400 tabular-nums">{compare.total_commits ?? 0} commits · {compare.files?.length ?? 0} {isPt ? "arquivos" : "files"} · {compare.status || "unknown"}</div>
                <div className="mt-3 space-y-1">{(compare.files || []).slice(0, 15).map((file: any) => <div key={file.filename} className="font-mono text-[10px]">{file.filename} · +{file.additions || 0} / -{file.deletions || 0}</div>)}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {!loading && tab === "commits" && (
        <div className="space-y-3">
          {commits.map((c: any) => (
            <div key={c.sha} className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><button type="button" onClick={() => void openCommit(c.sha)} className="text-left font-medium text-sm hover:underline cursor-pointer">{c.commit?.message?.split("\n")[0]}</button><div className="mt-2 text-[11px] text-zinc-400">{c.commit?.author?.name || c.author?.login} · {formatDate(c.commit?.author?.date || c.commit?.committer?.date, isPt)}</div></div>
                <div className="text-right shrink-0"><div className="font-mono text-[10px] text-zinc-400">{c.sha?.slice(0, 8)}</div><div className="mt-1 flex items-center gap-2">
                  <button type="button" onClick={() => void analyzeChange({ sha: c.sha, question: "Analyze what changed in this commit, what it affects, and what I should investigate next." })} className="text-[10px] text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer">{isPt ? "Analisar" : "Analyze"}</button>
                  <a className="text-[10px] text-zinc-400 hover:text-zinc-900 dark:hover:text-white" href={c.html_url} target="_blank" rel="noreferrer">GitHub</a>
                </div></div>
              </div>
            </div>
          ))}
          {commits.length === 0 && <EmptyState title={isPt ? "Nenhum commit retornado" : "No commits returned"} description={isPt ? "O GitHub não retornou commits para esta branch." : "GitHub did not return commits for this branch."} />}
        </div>
      )}

      {!loading && tab === "pulls" && (
        <div className="space-y-3">
          <button type="button" onClick={createPull} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium cursor-pointer"><Plus className="w-3.5 h-3.5" /> {isPt ? "Abrir pull request" : "Open pull request"}</button>
          {pulls.map((p: any) => (
            <button key={p.id} type="button" onClick={() => void openPull(p.number)} className="w-full text-left p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 cursor-pointer">
              <div className="flex items-start justify-between gap-3"><div><div className="text-sm font-medium">#{p.number} {p.title}</div><div className="mt-2 text-[11px] text-zinc-400">{p.user?.login} · {p.head?.ref} → {p.base?.ref}</div></div><span className="text-[10px] uppercase text-zinc-400">{p.state}</span></div>
            </button>
          ))}
        </div>
      )}

      {!loading && tab === "issues" && (
        <div className="space-y-3">
          <button type="button" onClick={createIssue} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium cursor-pointer"><Plus className="w-3.5 h-3.5" /> {isPt ? "Criar issue" : "Create issue"}</button>
          {issues.map((issue: any) => (
            <button key={issue.id} type="button" onClick={() => void openIssue(issue.number)} className="w-full text-left p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900 cursor-pointer">
              <div className="flex justify-between gap-3"><span className="text-sm font-medium">#{issue.number} {issue.title}</span><span className="text-[10px] uppercase text-zinc-400">{issue.state}</span></div>
              <div className="mt-2 text-[11px] text-zinc-400">{issue.user?.login} · {formatDate(issue.updated_at, isPt)}</div>
              <div className="mt-2 flex flex-wrap gap-1">{(issue.labels || []).slice(0, 6).map((label: any) => <span key={label.id || label.name} className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[9px]">{label.name}</span>)}</div>
            </button>
          ))}
        </div>
      )}

      {!loading && tab === "releases" && (
        <div className="grid gap-3">{releases.map((release: any) => <div key={release.id} className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800"><div className="flex justify-between gap-3"><div><div className="text-sm font-medium">{release.name || release.tag_name}</div><div className="mt-1 text-[11px] text-zinc-400">{release.tag_name} · {formatDate(release.published_at || release.created_at, isPt)}</div></div><a href={release.html_url} target="_blank" rel="noreferrer" className="text-[10px] text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100">GitHub</a></div>{release.body && <div className="mt-3 text-xs text-zinc-500 dark:text-zinc-400 whitespace-pre-wrap line-clamp-6">{release.body}</div>}</div>)}{releases.length === 0 && <EmptyState title={isPt ? "Nenhuma release registrada" : "No releases recorded"} description={isPt ? "O GitHub não possui releases para este repositório." : "GitHub has no releases for this repository."} />}</div>
      )}

      {!loading && tab === "tags" && (
        <div className="grid gap-2">{tags.map((tag: any) => <a key={tag.name} href={tag.commit?.url || `https://github.com/${currentProject.repository}/tree/${encodeURIComponent(tag.name)}`} target="_blank" rel="noreferrer" className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-between hover:bg-zinc-50 dark:hover:bg-zinc-900"><div><div className="font-mono text-sm">{tag.name}</div><div className="text-[10px] text-zinc-400 mt-1">{tag.commit?.sha?.slice(0, 12)}</div></div><Tag className="w-4 h-4 text-zinc-400" /></a>)}{tags.length === 0 && <EmptyState title={isPt ? "Nenhuma tag registrada" : "No tags recorded"} description={isPt ? "O GitHub não possui tags para este repositório." : "GitHub has no tags for this repository."} />}</div>
      )}

      {!loading && tab === "contributors" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{contributors.map((c: any) => <a key={c.id || c.login} href={c.html_url} target="_blank" rel="noreferrer" className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 flex items-center gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-900"><img src={c.avatar_url} alt="" className="w-8 h-8 rounded-full" /><div className="min-w-0"><div className="text-sm font-medium truncate">{c.login}</div><div className="text-[11px] text-zinc-400 tabular-nums">{c.contributions} {isPt ? "contribuições" : "contributions"}</div></div></a>)}</div>
      )}

      {!loading && tab === "activity" && (
        <div className="space-y-2">
          {activity.map((event: any) => (
            <div key={event.id} className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 flex gap-3">
              <div className="mt-0.5"><Activity className="w-4 h-4 text-zinc-400" /></div>
              <div className="min-w-0 flex-1"><div className="text-[10px] uppercase tracking-wider text-zinc-400">{event.type}</div><div className="text-sm font-medium truncate">{event.title}</div><div className="mt-1 text-[11px] text-zinc-400">{event.actor} · {formatDate(event.timestamp, isPt)}</div></div>
              {event.url && <a href={event.url} target="_blank" rel="noreferrer" className="self-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white"><ChevronRight className="w-4 h-4" /></a>}
            </div>
          ))}
          {activity.length === 0 && <EmptyState title={isPt ? "Nenhuma atividade recente" : "No recent activity"} description={isPt ? "O GitHub não retornou atividades recentes para este repositório." : "No repository activity was returned by GitHub."} />}
        </div>
      )}

      {commitDetail && (
        <div className="fixed inset-y-4 right-4 z-50 w-[min(760px,calc(100vw-2rem))] rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-mono">Commit</div>
              <div className="text-sm font-semibold truncate">{commitDetail.commit?.commit?.message?.split("\n")[0] || commitDetail.commit?.sha}</div>
            </div>
            <button type="button" onClick={() => setCommitDetail(null)} className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"><X className="w-4 h-4" /></button>
          </div>
          <div className="max-h-[calc(100vh-2rem)] overflow-auto p-4 space-y-4">
            {commitDetail.commit && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                  <span>{commitDetail.commit.commit?.author?.name || commitDetail.commit.author?.login || (isPt ? "Desconhecido" : "Unknown")}</span>
                  <span>·</span>
                  <span>{formatDate(commitDetail.commit.commit?.author?.date || commitDetail.commit.commit?.committer?.date, isPt)}</span>
                  <span>·</span>
                  <span className="font-mono">{commitDetail.commit.sha?.slice(0, 12)}</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3"><div className="text-[9px] uppercase tracking-wider text-zinc-400">{isPt ? "Arquivos" : "Files"}</div><div className="mt-1 text-lg font-semibold tabular-nums">{commitDetail.commit.stats?.total ?? commitDetail.commit.files?.length ?? 0}</div></div>
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3"><div className="text-[9px] uppercase tracking-wider text-zinc-400">{isPt ? "Adições" : "Additions"}</div><div className="mt-1 text-lg font-semibold tabular-nums">{commitDetail.commit.stats?.additions ?? 0}</div></div>
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3"><div className="text-[9px] uppercase tracking-wider text-zinc-400">{isPt ? "Remoções" : "Deletions"}</div><div className="mt-1 text-lg font-semibold tabular-nums">{commitDetail.commit.stats?.deletions ?? 0}</div></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void analyzeChange({ sha: commitDetail.commit.sha, question: "Analyze this commit from an architectural, dependency, historical, and potential-impact perspective using only repository evidence." })} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs cursor-pointer">
                    <Sparkles className="w-3.5 h-3.5" /> {isPt ? "Análise de Mudança" : "Change Analysis"}
                  </button>
                  {commitDetail.commit.html_url && <a href={commitDetail.commit.html_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs">GitHub <ExternalLink className="w-3.5 h-3.5" /></a>}
                </div>
                <div className="space-y-2">
                  {(commitDetail.commit.files || []).map((file: any) => (
                    <div key={file.filename} className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                      <div className="px-3 py-2 bg-zinc-50 dark:bg-zinc-900/60 flex items-center justify-between gap-3">
                        <span className="font-mono text-[10px] truncate">{file.filename}</span>
                        <span className="shrink-0 text-[10px] text-zinc-400 tabular-nums">+{file.additions || 0} / -{file.deletions || 0}</span>
                      </div>
                      {file.patch && <pre className="max-h-64 overflow-auto p-3 bg-zinc-950 text-[9px] leading-4 text-zinc-200 whitespace-pre-wrap">{file.patch}</pre>}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {changeAnalysisLoading && (
        <div className="fixed inset-0 z-40 bg-black/20 dark:bg-black/40 flex items-center justify-center p-6"><div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-5 py-4 text-xs text-zinc-600 dark:text-zinc-300 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> {isPt ? "Investigando evidências do repositório…" : "Investigating repository evidence…"}</div></div>
      )}

      {changeAnalysis && !changeAnalysisLoading && (
        <div className="fixed inset-y-4 right-4 z-50 w-[min(560px,calc(100vw-2rem))] rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between"><div><div className="text-[10px] uppercase tracking-wider text-zinc-400 font-mono">{isPt ? "Análise de Mudança" : "Change Analysis"}</div><div className="text-sm font-semibold mt-0.5">{changeAnalysis.evidence?.subject?.title || (isPt ? "Alteração do repositório" : "Repository change")}</div></div><button type="button" onClick={() => setChangeAnalysis(null)} className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-400 cursor-pointer"><X className="w-4 h-4" /></button></div>
          <div className="max-h-[calc(100vh-2rem)] overflow-auto p-4 space-y-4">{changeAnalysis.error ? <div className="text-xs text-rose-600 dark:text-rose-400">{changeAnalysis.error}</div> : <><p className="text-sm leading-relaxed">{changeAnalysis.analysis?.summary}</p>{[[isPt ? "CONHECIDO" : "KNOWN", changeAnalysis.analysis?.known],[isPt ? "INFERIDO" : "INFERRED", changeAnalysis.analysis?.inferred],[isPt ? "DESCONHECIDO" : "UNKNOWN", changeAnalysis.analysis?.unknown]].map(([label, values]: any) => values?.length ? <div key={label} className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3"><div className="text-[10px] uppercase tracking-wider font-semibold text-zinc-400 mb-2">{label}</div><div className="space-y-1.5 text-xs">{values.map((value: string, index: number) => <div key={index}>{value}</div>)}</div></div> : null)}{changeAnalysis.analysis?.potentialImpact?.length > 0 && <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3"><div className="text-[10px] uppercase tracking-wider font-semibold text-zinc-400 mb-2">{isPt ? "Impacto potencial" : "Potential impact"}</div><div className="space-y-1.5 text-xs">{changeAnalysis.analysis.potentialImpact.map((value: string, index: number) => <div key={index}>{value}</div>)}</div></div>}</>}</div>
        </div>
      )}

      {issueDetail && (
        <div className="fixed inset-y-4 right-4 z-50 w-[min(620px,calc(100vw-2rem))] rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between"><div><div className="text-[10px] uppercase tracking-wider text-zinc-400 font-mono">Issue #{issueDetail.issue?.number}</div><div className="text-sm font-semibold">{issueDetail.issue?.title}</div></div><button type="button" onClick={() => setIssueDetail(null)} className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"><X className="w-4 h-4" /></button></div>
          <div className="max-h-[calc(100vh-2rem)] overflow-auto p-4 space-y-5">
            <div className="grid gap-3">
              <input value={issueDraft.title} onChange={(e) => setIssueDraft({ ...issueDraft, title: e.target.value })} className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2 text-sm font-medium" />
              <textarea value={issueDraft.body} onChange={(e) => setIssueDraft({ ...issueDraft, body: e.target.value })} rows={5} className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2 text-xs resize-y" />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input value={issueDraft.labels} onChange={(e) => setIssueDraft({ ...issueDraft, labels: e.target.value })} placeholder="labels: bug, api" className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2 text-xs" />
                <input value={issueDraft.assignees} onChange={(e) => setIssueDraft({ ...issueDraft, assignees: e.target.value })} placeholder="assignees: login" className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2 text-xs" />
                <input value={issueDraft.milestone} onChange={(e) => setIssueDraft({ ...issueDraft, milestone: e.target.value })} placeholder="milestone #" className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2 text-xs" />
              </div>
              <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void saveIssue()} disabled={issueSaving} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs disabled:opacity-50 cursor-pointer"><Save className="w-3.5 h-3.5" /> {isPt ? "Salvar issue" : "Save issue"}</button><button type="button" onClick={() => void toggleIssueState()} disabled={issueSaving} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs cursor-pointer">{issueDetail.issue?.state === "open" ? (isPt ? "Fechar issue" : "Close issue") : (isPt ? "Reabrir issue" : "Reopen issue")}</button></div>
            </div>
            <div><div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-zinc-400 font-semibold"><MessageSquare className="w-3.5 h-3.5" /> {isPt ? "Conversa" : "Conversation"}</div><div className="mt-3 space-y-2">{(issueDetail.comments || []).map((comment: any) => <div key={comment.id} className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3"><div className="text-[10px] text-zinc-400">{comment.user?.login} · {formatDate(comment.created_at, isPt)}</div><div className="mt-2 text-xs whitespace-pre-wrap">{comment.body}</div></div>)}</div><div className="mt-3 flex gap-2"><textarea value={issueComment} onChange={(e) => setIssueComment(e.target.value)} rows={2} placeholder={isPt ? "Adicionar comentário…" : "Add a comment…"} className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2 text-xs resize-none" /><button type="button" onClick={() => void postIssueComment()} disabled={issueSaving || !issueComment.trim()} className="self-end px-3 py-2 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs disabled:opacity-50 cursor-pointer">{isPt ? "Comentar" : "Comment"}</button></div></div>
          </div>
        </div>
      )}

      {pullDetail && (
        <div className="fixed inset-y-4 right-4 z-50 w-[min(700px,calc(100vw-2rem))] rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between"><div><div className="text-[10px] uppercase tracking-wider text-zinc-400 font-mono">Pull Request #{pullDetail.pull?.number}</div><div className="text-sm font-semibold">{pullDetail.pull?.title}</div></div><button type="button" onClick={() => setPullDetail(null)} className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"><X className="w-4 h-4" /></button></div>
          <div className="max-h-[calc(100vh-2rem)] overflow-auto p-4 space-y-5">
            <div className="flex flex-wrap gap-2 text-[11px] text-zinc-400"><span>{pullDetail.pull?.user?.login}</span><span>·</span><span>{pullDetail.pull?.head?.ref} → {pullDetail.pull?.base?.ref}</span><span>·</span><span>{pullDetail.pull?.state}</span></div>
            {pullDetail.pull?.body && <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 text-xs whitespace-pre-wrap">{pullDetail.pull.body}</div>}
            <div><div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">{isPt ? "Arquivos alterados" : "Changed files"} ({pullDetail.files?.length || 0})</div><div className="mt-2 space-y-1">{(pullDetail.files || []).slice(0, 100).map((file: any) => <div key={file.filename} className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-2 text-[10px] font-mono flex justify-between gap-2"><span className="truncate">{file.filename}</span><span className="shrink-0 text-zinc-400 tabular-nums">+{file.additions || 0} / -{file.deletions || 0}</span></div>)}</div></div>
            <div><div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">{isPt ? "Revisões" : "Reviews"}</div><div className="mt-2 space-y-1">{(pullDetail.reviews || []).map((review: any) => <div key={review.id} className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-2 text-xs"><span className="font-medium">{review.user?.login}</span> · {review.state}<div className="mt-1 text-[10px] text-zinc-400 whitespace-pre-wrap">{review.body || (isPt ? "Sem descrição da revisão." : "No review body.")}</div></div>)}{pullDetail.reviews?.length === 0 && <div className="text-xs text-zinc-400">{isPt ? "Nenhuma revisão retornada." : "No reviews returned."}</div>}</div></div>
            <div><div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">{isPt ? "Conversa" : "Conversation"}</div><div className="mt-3 flex gap-2"><textarea value={pullComment} onChange={(e) => setPullComment(e.target.value)} rows={2} placeholder={isPt ? "Comentar neste pull request…" : "Comment on this pull request…"} className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-transparent px-3 py-2 text-xs resize-none" /><button type="button" onClick={() => void postPullComment()} disabled={pullSaving || !pullComment.trim()} className="self-end px-3 py-2 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs disabled:opacity-50 cursor-pointer">{isPt ? "Comentar" : "Comment"}</button></div></div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void togglePullState()} disabled={pullSaving} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs disabled:opacity-50 cursor-pointer">
                {pullDetail.pull?.state === "open" ? (isPt ? "Fechar pull request" : "Close pull request") : (isPt ? "Reabrir pull request" : "Reopen pull request")}
              </button>
              <button type="button" onClick={() => void analyzeChange({ pullRequestNumber: pullDetail.pull?.number, question: "Review this pull request from an architectural, dependency, and potential-impact perspective using only repository evidence." })} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs cursor-pointer"><Sparkles className="w-3.5 h-3.5" /> {isPt ? "Revisão AFTER" : "AFTER Review"}</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create Branch */}
      <AnimatePresence>
        {showBranchModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => !branchCreating && setShowBranchModal(false)}
              className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.2, ease: AFTER_EASE }}
              className="relative z-10 w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{isPt ? "Criar nova branch" : "Create new branch"}</h3>
                <button type="button" onClick={() => setShowBranchModal(false)} className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
              <form onSubmit={(e) => void submitCreateBranch(e)} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">{isPt ? "Nome da branch" : "Branch name"}</label>
                  <input
                    autoFocus
                    required
                    value={newBranchName}
                    onChange={(e) => setNewBranchName(e.target.value)}
                    placeholder="feat/new-architecture"
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs font-mono"
                  />
                  <p className="mt-1.5 text-[11px] text-zinc-400">{isPt ? "Origem" : "Base"}: {currentProject.branch || currentProject.defaultBranch}</p>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setShowBranchModal(false)} disabled={branchCreating} className="px-3 py-2 text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer">{isPt ? "Cancelar" : "Cancel"}</button>
                  <button type="submit" disabled={branchCreating || !newBranchName.trim()} className="px-4 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium disabled:opacity-50 cursor-pointer">
                    {branchCreating ? (isPt ? "Criando..." : "Creating...") : (isPt ? "Criar branch" : "Create branch")}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal: Create Issue */}
      <AnimatePresence>
        {showIssueModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => !issueCreating && setShowIssueModal(false)}
              className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.2, ease: AFTER_EASE }}
              className="relative z-10 w-full max-w-lg rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{isPt ? "Nova Issue" : "New Issue"}</h3>
                <button type="button" onClick={() => setShowIssueModal(false)} className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
              <form onSubmit={(e) => void submitCreateIssue(e)} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">{isPt ? "Título" : "Title"}</label>
                  <input
                    autoFocus
                    required
                    value={newIssueTitle}
                    onChange={(e) => setNewIssueTitle(e.target.value)}
                    placeholder={isPt ? "Descreva o problema ou tarefa" : "Summarize the issue"}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">{isPt ? "Descrição" : "Description"}</label>
                  <textarea
                    rows={4}
                    value={newIssueBody}
                    onChange={(e) => setNewIssueBody(e.target.value)}
                    placeholder={isPt ? "Detalhes, passos para reproduzir ou contexto técnico..." : "Details, reproduction steps, or technical context..."}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs resize-none"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setShowIssueModal(false)} disabled={issueCreating} className="px-3 py-2 text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer">{isPt ? "Cancelar" : "Cancel"}</button>
                  <button type="submit" disabled={issueCreating || !newIssueTitle.trim()} className="px-4 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium disabled:opacity-50 cursor-pointer">
                    {issueCreating ? (isPt ? "Criando..." : "Creating...") : (isPt ? "Criar issue" : "Create issue")}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal: Open Pull Request */}
      <AnimatePresence>
        {showPullModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => !pullCreating && setShowPullModal(false)}
              className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.2, ease: AFTER_EASE }}
              className="relative z-10 w-full max-w-lg rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{isPt ? "Abrir Pull Request" : "Open Pull Request"}</h3>
                <button type="button" onClick={() => setShowPullModal(false)} className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
              <form onSubmit={(e) => void submitCreatePull(e)} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">{isPt ? "Título" : "Title"}</label>
                  <input
                    autoFocus
                    required
                    value={newPullTitle}
                    onChange={(e) => setNewPullTitle(e.target.value)}
                    placeholder={isPt ? "Título do pull request" : "Pull request title"}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">{isPt ? "Branch de origem (Head)" : "Head branch"}</label>
                    <input
                      required
                      value={newPullHead}
                      onChange={(e) => setNewPullHead(e.target.value)}
                      className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">{isPt ? "Branch de destino (Base)" : "Base branch"}</label>
                    <input
                      required
                      value={newPullBase}
                      onChange={(e) => setNewPullBase(e.target.value)}
                      className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">{isPt ? "Descrição" : "Description"}</label>
                  <textarea
                    rows={4}
                    value={newPullBody}
                    onChange={(e) => setNewPullBody(e.target.value)}
                    placeholder={isPt ? "Explique o motivo e o escopo das alterações..." : "Describe what changed and why..."}
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs resize-none"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setShowPullModal(false)} disabled={pullCreating} className="px-3 py-2 text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer">{isPt ? "Cancelar" : "Cancel"}</button>
                  <button type="submit" disabled={pullCreating || !newPullTitle.trim() || !newPullHead.trim() || !newPullBase.trim()} className="px-4 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-medium disabled:opacity-50 cursor-pointer">
                    {pullCreating ? (isPt ? "Abrindo..." : "Opening...") : (isPt ? "Abrir Pull Request" : "Open Pull Request")}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
