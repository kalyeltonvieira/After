import fs from "node:fs/promises";
import path from "node:path";
import { getSupabaseAdminClient, isSupabaseAdminConfigured } from "./supabaseAdmin.js";

function dataRootDir(): string {
  const configured = process.env.AFTER_DATA_DIR?.trim();
  return configured ? path.resolve(configured) : path.resolve(process.cwd(), ".after-data");
}

function projectsDir(): string {
  return path.join(dataRootDir(), "projects");
}

function graphsDir(): string {
  return path.join(dataRootDir(), "graphs");
}

function webhookDeliveriesDir(): string {
  return path.join(dataRootDir(), "webhook-deliveries");
}

function oauthStatesPath(): string {
  return path.join(dataRootDir(), "oauth-states.json");
}

function tokenVaultPath(): string {
  return path.join(dataRootDir(), "token-vault.json");
}

const lockTails = new Map<string, Promise<unknown>>();

async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = lockTails.get(key) || Promise.resolve();
  const next = previous.catch(() => undefined).then(fn);
  lockTails.set(key, next);
  try {
    return await next;
  } finally {
    if (lockTails.get(key) === next) {
      lockTails.delete(key);
    }
  }
}

export function sanitizeDocId(docId: unknown): string | null {
  if (typeof docId !== "string") return null;
  const trimmed = docId.trim();
  if (!trimmed || trimmed === "." || trimmed === ".." || trimmed.includes("/") || trimmed.includes("\\") || trimmed.length > 1500) {
    return null;
  }
  return trimmed;
}

function safeFileKey(id: string): string {
  const clean = id.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 180);
  if (!clean || clean === "." || clean === "..") {
    throw new Error("Invalid storage identifier.");
  }
  return clean;
}

export function sanitizeData<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeData(item)) as T;
  }
  if (value === null || typeof value !== "object") return value;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .map(([key, item]) => [key, sanitizeData(item)] as const);
  return Object.fromEntries(entries) as T;
}

async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch (error: any) {
    if (error?.code === "ENOENT") return fallback;
    throw error;
  }
}

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  let handle: Awaited<ReturnType<typeof fs.open>> | null = null;

  try {
    handle = await fs.open(tempPath, "wx", 0o600);
    await handle.writeFile(JSON.stringify(data, null, 2), "utf8");
    await handle.sync();
    await handle.close();
    handle = null;

    await fs.rename(tempPath, filePath);

    // Persist the directory entry as well as the file contents where supported.
    try {
      const directoryHandle = await fs.open(dir, "r");
      try {
        await directoryHandle.sync();
      } finally {
        await directoryHandle.close();
      }
    } catch (error: any) {
      // Windows and some mounted filesystems do not support directory fsync.
      if (!["EINVAL", "ENOTSUP", "EISDIR", "EPERM", "EACCES"].includes(String(error?.code || ""))) {
        throw error;
      }
    }
  } finally {
    if (handle) await handle.close().catch(() => undefined);
    await fs.unlink(tempPath).catch((error: any) => {
      if (error?.code !== "ENOENT") throw error;
    });
  }
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

let legacyImportPromise: Promise<void> | null = null;

/**
 * One-time, insert-only migration from the old filesystem store. Existing
 * database rows always win, so a stale container snapshot cannot overwrite
 * newer production data after a restart.
 */
async function importLegacyProjectsOnce(): Promise<void> {
  if (!isSupabaseAdminConfigured()) return;
  if (legacyImportPromise) return legacyImportPromise;

  legacyImportPromise = (async () => {
    const admin = getSupabaseAdminClient();
    let projectFiles: string[] = [];
    try {
      projectFiles = (await fs.readdir(projectsDir())).filter((file) => file.endsWith(".json"));
    } catch (error: any) {
      if (error?.code !== "ENOENT") throw error;
    }

    for (let offset = 0; offset < projectFiles.length; offset += 20) {
      const batch = projectFiles.slice(offset, offset + 20);
      await Promise.all(batch.map(async (file) => {
        const doc = await readJsonFile<Record<string, any> | null>(path.join(projectsDir(), file), null);
        if (!doc || typeof doc !== "object") return;
        const id = sanitizeDocId(doc.id || file.slice(0, -5));
        if (!id) return;
        const { error } = await admin.rpc("after_import_legacy_project", {
          p_project_id: id,
          p_document: sanitizeData({ ...doc, id }),
        });
        if (error?.code === "23503") {
          // A legacy local file may belong to an Auth user deleted before
          // tombstones were introduced. Skip that orphan instead of blocking
          // every other project's one-time import.
          console.warn(`Skipping orphaned legacy project ${id}: its Auth owner no longer exists.`);
          return;
        }
        if (error) throw new Error(`Could not import legacy project ${id}: ${error.message}`);
      }));
    }

    // Graph snapshots used to be stored in a separate JSON directory.
    let graphFiles: string[] = [];
    try {
      graphFiles = (await fs.readdir(graphsDir())).filter((file) => file.endsWith(".json"));
    } catch (error: any) {
      if (error?.code !== "ENOENT") throw error;
    }
    for (let offset = 0; offset < graphFiles.length; offset += 20) {
      await Promise.all(graphFiles.slice(offset, offset + 20).map(async (file) => {
        const snapshot = await readJsonFile<any>(path.join(graphsDir(), file), null);
        const projectId = sanitizeDocId(snapshot?.projectId || file.slice(0, -5));
        if (!projectId || !snapshot) return;
        const { error } = await admin.from("after_graph_snapshots").upsert({
          project_id: projectId,
          analysis_version: String(snapshot.analysisVersion || "graph-v2"),
          nodes: Array.isArray(snapshot.nodes) ? sanitizeData(snapshot.nodes.slice(0, 20_000)) : [],
          edges: Array.isArray(snapshot.edges) ? sanitizeData(snapshot.edges.slice(0, 40_000)) : [],
          node_count: Array.isArray(snapshot.nodes) ? snapshot.nodes.length : 0,
          edge_count: Array.isArray(snapshot.edges) ? snapshot.edges.length : 0,
          updated_at: snapshot.updatedAt || new Date().toISOString(),
        }, { onConflict: "project_id", ignoreDuplicates: true });
        if (error && error.code !== "23503") throw new Error(`Could not import graph snapshot ${projectId}: ${error.message}`);
      }));
    }

    // Preserve old webhook deduplication records during the storage cutover.
    let deliveryFiles: string[] = [];
    try {
      deliveryFiles = (await fs.readdir(webhookDeliveriesDir())).filter((file) => file.endsWith(".json"));
    } catch (error: any) {
      if (error?.code !== "ENOENT") throw error;
    }
    for (const file of deliveryFiles) {
      const projectId = sanitizeDocId(file.slice(0, -5));
      if (!projectId) continue;
      const deliveries = await readJsonFile<Record<string, any>>(path.join(webhookDeliveriesDir(), file), {});
      const rows = Object.entries(deliveries).map(([key, delivery]) => ({
        project_id: projectId,
        delivery_id: String(delivery?.deliveryId || key),
        event_name: String(delivery?.eventName || "unknown"),
        created_at: delivery?.createdAt || new Date().toISOString(),
      })).filter((item) => item.delivery_id);
      if (rows.length) {
        const { error } = await admin.from("after_webhook_deliveries").upsert(rows, {
          onConflict: "project_id,delivery_id",
          ignoreDuplicates: true,
        });
        if (error && error.code !== "23503") throw new Error(`Could not import webhook deliveries for ${projectId}: ${error.message}`);
      }
    }
  })();

  try {
    await legacyImportPromise;
  } catch (error) {
    legacyImportPromise = null;
    throw error;
  }
}

function projectFilePath(projectId: string): string {
  return path.join(projectsDir(), `${safeFileKey(projectId)}.json`);
}

function graphFilePath(projectId: string): string {
  return path.join(graphsDir(), `${safeFileKey(projectId)}.json`);
}

function deliveryFilePath(projectId: string): string {
  return path.join(webhookDeliveriesDir(), `${safeFileKey(projectId)}.json`);
}

export async function getProjectDoc(projectId: string): Promise<Record<string, any> | null> {
  const cleanId = sanitizeDocId(projectId);
  if (!cleanId) return null;

  if (isSupabaseAdminConfigured()) {
    const admin = getSupabaseAdminClient();
    await importLegacyProjectsOnce();
    const { data, error } = await admin
      .from("after_projects")
      .select("document")
      .eq("id", cleanId)
      .maybeSingle();
    if (error) throw new Error(`Could not load project ${cleanId}: ${error.message}`);
    if (!data?.document) return null;
    return { ...(data.document as Record<string, any>), id: cleanId };
  }

  const doc = await readJsonFile<Record<string, any> | null>(projectFilePath(cleanId), null);
  return doc ? { ...doc, id: doc.id || cleanId } : null;
}

export async function listAllProjects(limit = 500): Promise<Array<Record<string, any>>> {
  if (isSupabaseAdminConfigured()) {
    await importLegacyProjectsOnce();
    const admin = getSupabaseAdminClient();
    const safeLimit = Math.max(0, Math.min(Math.floor(limit), 10_000));
    const results: Array<Record<string, any>> = [];
    for (let offset = 0; offset < safeLimit; offset += 1000) {
      const pageSize = Math.min(1000, safeLimit - offset);
      const { data, error } = await admin
        .from("after_projects")
        .select("id,document")
        .order("updated_at", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) throw new Error(`Could not list AFTER projects: ${error.message}`);
      const rows = data || [];
      results.push(...rows.map((row: any) => ({ ...(row.document || {}), id: row.id })));
      if (rows.length < pageSize) break;
    }
    return results;
  }

  let entries: string[] = [];
  try {
    entries = await fs.readdir(projectsDir());
  } catch (error: any) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }

  const results: Array<Record<string, any>> = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    const doc = await readJsonFile<Record<string, any> | null>(path.join(projectsDir(), entry), null);
    if (doc && typeof doc === "object") {
      results.push({ ...doc, id: doc.id || entry.slice(0, -5) });
      if (results.length >= limit) break;
    }
  }
  return results;
}

export async function listProjectsByOwner(ownerId: string, limit = 10_000): Promise<Array<Record<string, any>>> {
  if (!ownerId) return [];
  if (isSupabaseAdminConfigured()) {
    await importLegacyProjectsOnce();
    const admin = getSupabaseAdminClient();
    const ownerColumn = isUuid(ownerId) ? "owner_id" : "legacy_owner_id";
    const { data, error } = await admin
      .from("after_projects")
      .select("id,document")
      .eq(ownerColumn, ownerId)
      .order("updated_at", { ascending: false })
      .limit(Math.max(0, Math.min(Math.floor(limit), 10_000)));
    if (error) throw new Error(`Could not list projects for owner: ${error.message}`);
    return (data || []).map((row: any) => ({ ...(row.document || {}), id: row.id }));
  }
  const all = await listAllProjects(limit);
  return all.filter((project) => project.ownerId === ownerId);
}

export async function findProjectsByRepository(repository: string): Promise<Array<Record<string, any>>> {
  if (!repository) return [];
  const all = await listAllProjects(10_000);
  return all.filter((project) => project.repository === repository);
}

export async function findProjectByIdOrRepo(idOrRepo: string): Promise<Record<string, any> | null> {
  const direct = await getProjectDoc(idOrRepo);
  if (direct) return direct;
  const all = await listAllProjects(10_000);
  return all.find((project) => project.id === idOrRepo || project.repository === idOrRepo) || null;
}

export async function saveProjectDoc(
  projectId: string,
  data: Record<string, any>,
  options: { merge?: boolean } = { merge: true }
): Promise<Record<string, any>> {
  const cleanId = sanitizeDocId(projectId);
  if (!cleanId) throw new Error("Invalid projectId.");

  if (isSupabaseAdminConfigured()) {
    const admin = getSupabaseAdminClient();
    const payload = sanitizeData({ ...data, id: cleanId });
    const { data: saved, error } = await admin.rpc("after_save_project", {
      p_project_id: cleanId,
      p_owner_id: typeof data.ownerId === "string" ? data.ownerId : null,
      p_document: payload,
      p_merge: options.merge !== false,
    });
    if (error) throw new Error(`Could not persist project ${cleanId}: ${error.message}`);
    return { ...(saved || payload), id: cleanId };
  }

  const filePath = projectFilePath(cleanId);
  return withLock(`project:${cleanId}`, async () => {
    const existing = options.merge ? await readJsonFile<Record<string, any> | null>(filePath, null) : null;
    const next = sanitizeData({
      ...(existing || {}),
      ...data,
      id: cleanId,
    });
    await writeJsonAtomic(filePath, next);
    return next;
  });
}

export async function updateProjectDoc(
  projectId: string,
  updater: (current: Record<string, any> | null) => Record<string, any> | null | Promise<Record<string, any> | null>
): Promise<Record<string, any> | null> {
  const cleanId = sanitizeDocId(projectId);
  if (!cleanId) return null;

  if (isSupabaseAdminConfigured()) {
    const admin = getSupabaseAdminClient();
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const { data, error } = await admin
        .from("after_projects")
        .select("document,version")
        .eq("id", cleanId)
        .maybeSingle();
      if (error) throw new Error(`Could not read project ${cleanId} for update: ${error.message}`);
      if (!data?.document) return null;
      const current = { ...(data.document as Record<string, any>), id: cleanId };
      const updated = await updater(current);
      if (!updated) return null;
      const { data: replaced, error: replaceError } = await admin.rpc("after_replace_project_version", {
        p_project_id: cleanId,
        p_expected_version: Number(data.version),
        p_document: sanitizeData({ ...updated, id: cleanId }),
      });
      if (replaceError) throw new Error(`Could not update project ${cleanId}: ${replaceError.message}`);
      if (replaced === true) return { ...updated, id: cleanId };
    }
    throw new Error(`Project ${cleanId} changed too frequently to update safely. Retry the operation.`);
  }

  const filePath = projectFilePath(cleanId);
  return withLock(`project:${cleanId}`, async () => {
    const existing = await readJsonFile<Record<string, any> | null>(filePath, null);
    const updated = await updater(existing ? { ...existing, id: existing.id || cleanId } : null);
    if (!updated) return null;
    const next = sanitizeData({ ...updated, id: cleanId });
    await writeJsonAtomic(filePath, next);
    return next;
  });
}

export async function deleteProjectDoc(projectId: string): Promise<boolean> {
  const cleanId = sanitizeDocId(projectId);
  if (!cleanId) return false;

  if (isSupabaseAdminConfigured()) {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.from("after_projects").delete().eq("id", cleanId).select("id");
    if (error) throw new Error(`Could not delete project ${cleanId}: ${error.message}`);
    const localTargets = [projectFilePath(cleanId), graphFilePath(cleanId), deliveryFilePath(cleanId)];
    await Promise.all(localTargets.map((target) => fs.unlink(target).catch((unlinkError: any) => {
      if (unlinkError?.code !== "ENOENT") throw unlinkError;
    })));
    return Boolean(data?.length);
  }

  return withLock(`project:${cleanId}`, async () => {
    const targets = [projectFilePath(cleanId), graphFilePath(cleanId), deliveryFilePath(cleanId)];
    let deleted = false;
    for (const target of targets) {
      try {
        await fs.unlink(target);
        if (target === targets[0]) deleted = true;
      } catch (error: any) {
        if (error?.code !== "ENOENT") throw error;
      }
    }
    return deleted;
  });
}

export async function saveOAuthState(
  state: string,
  record: { uid: string; expiresAt: number; createdAt: string }
): Promise<void> {
  if (isSupabaseAdminConfigured() && isUuid(record.uid)) {
    const { error } = await getSupabaseAdminClient().from("after_oauth_states").upsert({
      state,
      owner_id: record.uid,
      expires_at: new Date(record.expiresAt).toISOString(),
      created_at: record.createdAt,
    }, { onConflict: "state" });
    if (error) throw new Error(`Could not persist GitHub OAuth state: ${error.message}`);
    return;
  }

  await withLock("oauth-states", async () => {
    const now = Date.now();
    const map = await readJsonFile<Record<string, { uid: string; expiresAt: number; createdAt: string }>>(oauthStatesPath(), {});
    for (const [key, entry] of Object.entries(map)) if (!entry || Number(entry.expiresAt) < now) delete map[key];
    map[state] = record;
    await writeJsonAtomic(oauthStatesPath(), map);
  });
}

export async function takeOAuthState(state: string): Promise<{ uid: string; expiresAt: number } | null> {
  if (isSupabaseAdminConfigured()) {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.rpc("after_take_oauth_state", { p_state: state });
    if (error) throw new Error(`Could not consume GitHub OAuth state: ${error.message}`);
    const row = Array.isArray(data) ? data[0] : data;
    if (row?.owner_id && row?.expires_at) {
      return { uid: String(row.owner_id), expiresAt: new Date(row.expires_at).getTime() };
    }
    // Gracefully consume one state left behind by a pre-migration server.
  }

  return withLock("oauth-states", async () => {
    const now = Date.now();
    const map = await readJsonFile<Record<string, { uid: string; expiresAt: number; createdAt: string }>>(oauthStatesPath(), {});
    const record = map[state] || null;
    delete map[state];
    for (const [key, entry] of Object.entries(map)) if (!entry || Number(entry.expiresAt) < now) delete map[key];
    await writeJsonAtomic(oauthStatesPath(), map);
    if (record && Number(record.expiresAt) >= now && record.uid) return { uid: String(record.uid), expiresAt: Number(record.expiresAt) };
    return null;
  });
}

export async function deleteOAuthStatesForUid(uid: string): Promise<number> {
  if (!uid) return 0;
  let removed = 0;
  if (isSupabaseAdminConfigured() && isUuid(uid)) {
    const { data, error } = await getSupabaseAdminClient()
      .from("after_oauth_states")
      .delete()
      .eq("owner_id", uid)
      .select("state");
    if (error) throw new Error(`Could not delete pending OAuth states: ${error.message}`);
    removed = data?.length || 0;
  }

  const legacyRemoved = await withLock("oauth-states", async () => {
    const map = await readJsonFile<Record<string, { uid: string; expiresAt: number; createdAt: string }>>(oauthStatesPath(), {});
    let count = 0;
    let changed = false;
    for (const [key, entry] of Object.entries(map)) {
      if (entry?.uid === uid) {
        delete map[key];
        count += 1;
        changed = true;
      }
    }
    if (changed) await writeJsonAtomic(oauthStatesPath(), map);
    return count;
  });
  return removed + legacyRemoved;
}

export async function saveTokenVaultEntry(uid: string, encryptedAccessToken: unknown): Promise<void> {
  if (isSupabaseAdminConfigured() && isUuid(uid)) {
    const { error } = await getSupabaseAdminClient().from("after_github_tokens").upsert({
      owner_id: uid,
      encrypted_access_token: sanitizeData(encryptedAccessToken),
      updated_at: new Date().toISOString(),
    }, { onConflict: "owner_id" });
    if (error) throw new Error(`Could not persist encrypted GitHub token: ${error.message}`);
    return;
  }

  await withLock("token-vault", async () => {
    const vault = await readJsonFile<Record<string, { accessToken: unknown; updatedAt: string }>>(tokenVaultPath(), {});
    vault[uid] = { accessToken: encryptedAccessToken, updatedAt: new Date().toISOString() };
    await writeJsonAtomic(tokenVaultPath(), vault);
  });
}

export async function getTokenVaultEntry(uid: string): Promise<unknown | null> {
  if (isSupabaseAdminConfigured() && isUuid(uid)) {
    const { data, error } = await getSupabaseAdminClient()
      .from("after_github_tokens")
      .select("encrypted_access_token")
      .eq("owner_id", uid)
      .maybeSingle();
    if (error) throw new Error(`Could not restore encrypted GitHub token: ${error.message}`);
    if (data?.encrypted_access_token) return data.encrypted_access_token;
  }

  const legacy = await withLock("token-vault", async () => {
    const vault = await readJsonFile<Record<string, { accessToken: unknown; updatedAt: string }>>(tokenVaultPath(), {});
    return vault[uid]?.accessToken ?? null;
  });
  if (legacy && isSupabaseAdminConfigured() && isUuid(uid)) {
    await saveTokenVaultEntry(uid, legacy);
  }
  return legacy;
}

export async function deleteTokenVaultEntry(uid: string): Promise<void> {
  if (isSupabaseAdminConfigured() && isUuid(uid)) {
    const { error } = await getSupabaseAdminClient().from("after_github_tokens").delete().eq("owner_id", uid);
    if (error) throw new Error(`Could not remove encrypted GitHub token: ${error.message}`);
  }
  await withLock("token-vault", async () => {
    const vault = await readJsonFile<Record<string, { accessToken: unknown; updatedAt: string }>>(tokenVaultPath(), {});
    if (uid in vault) {
      delete vault[uid];
      await writeJsonAtomic(tokenVaultPath(), vault);
    }
  });
}

export async function saveGraphSnapshotLocal(
  projectId: string,
  nodes: any[],
  edges: any[],
  analysisVersion = "graph-v2"
): Promise<void> {
  const cleanId = sanitizeDocId(projectId);
  if (!cleanId) return;
  const now = new Date().toISOString();
  const safeNodes = sanitizeData(nodes.slice(0, 20_000));
  const safeEdges = sanitizeData(edges.slice(0, 40_000));

  if (isSupabaseAdminConfigured()) {
    const { error } = await getSupabaseAdminClient().from("after_graph_snapshots").upsert({
      project_id: cleanId,
      analysis_version: analysisVersion,
      nodes: safeNodes,
      edges: safeEdges,
      node_count: nodes.length,
      edge_count: edges.length,
      updated_at: now,
    }, { onConflict: "project_id" });
    if (error) throw new Error(`Could not persist graph snapshot for ${cleanId}: ${error.message}`);
    await updateProjectDoc(cleanId, (current) => {
      if (!current) return null;
      return {
        ...current,
        graphVersion: analysisVersion,
        graphNodeCount: nodes.length,
        graphEdgeCount: edges.length,
        graphUpdatedAt: now,
      };
    });
    return;
  }

  await withLock(`graph:${cleanId}`, async () => {
    await writeJsonAtomic(graphFilePath(cleanId), {
      projectId: cleanId,
      analysisVersion,
      nodes: safeNodes,
      edges: safeEdges,
      updatedAt: now,
    });
  });

  await updateProjectDoc(cleanId, (current) => {
    if (!current) return null;
    return {
      ...current,
      graphVersion: analysisVersion,
      graphNodeCount: nodes.length,
      graphEdgeCount: edges.length,
      graphUpdatedAt: now,
    };
  });
}

export async function loadGraphSnapshotLocal(projectId: string): Promise<{ nodes: any[]; edges: any[] }> {
  const cleanId = sanitizeDocId(projectId);
  if (!cleanId) return { nodes: [], edges: [] };

  if (isSupabaseAdminConfigured()) {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("after_graph_snapshots")
      .select("nodes,edges")
      .eq("project_id", cleanId)
      .maybeSingle();
    if (error) throw new Error(`Could not load graph snapshot for ${cleanId}: ${error.message}`);
    if (data) {
      return {
        nodes: Array.isArray(data.nodes) ? data.nodes : [],
        edges: Array.isArray(data.edges) ? data.edges : [],
      };
    }

    // A snapshot may still exist on a persistent legacy volume during rollout.
    const legacy = await readJsonFile<{ nodes?: any[]; edges?: any[]; analysisVersion?: string; updatedAt?: string } | null>(graphFilePath(cleanId), null);
    if (!legacy) return { nodes: [], edges: [] };
    await admin.from("after_graph_snapshots").upsert({
      project_id: cleanId,
      analysis_version: legacy.analysisVersion || "graph-v2",
      nodes: Array.isArray(legacy.nodes) ? sanitizeData(legacy.nodes.slice(0, 20_000)) : [],
      edges: Array.isArray(legacy.edges) ? sanitizeData(legacy.edges.slice(0, 40_000)) : [],
      node_count: legacy.nodes?.length || 0,
      edge_count: legacy.edges?.length || 0,
      updated_at: legacy.updatedAt || new Date().toISOString(),
    }, { onConflict: "project_id", ignoreDuplicates: true });
    return {
      nodes: Array.isArray(legacy.nodes) ? legacy.nodes : [],
      edges: Array.isArray(legacy.edges) ? legacy.edges : [],
    };
  }

  const data = await readJsonFile<{ nodes?: any[]; edges?: any[] } | null>(graphFilePath(cleanId), null);
  return {
    nodes: Array.isArray(data?.nodes) ? data.nodes : [],
    edges: Array.isArray(data?.edges) ? data.edges : [],
  };
}

export async function claimWebhookDeliveryLocal(
  projectId: string,
  deliveryId: string,
  eventName: string
): Promise<boolean> {
  const cleanId = sanitizeDocId(projectId);
  if (!cleanId || !deliveryId) return false;

  if (isSupabaseAdminConfigured()) {
    const { error } = await getSupabaseAdminClient().from("after_webhook_deliveries").insert({
      project_id: cleanId,
      delivery_id: deliveryId.slice(0, 500),
      event_name: eventName.slice(0, 120),
    });
    if (!error) return true;
    if (error.code === "23505") return false;
    throw new Error(`Could not persist webhook delivery: ${error.message}`);
  }

  const safeDelivery = deliveryId.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 120);
  return withLock(`webhook-delivery:${cleanId}`, async () => {
    const deliveries = await readJsonFile<Record<string, { deliveryId: string; eventName: string; createdAt: string }>>(
      deliveryFilePath(cleanId),
      {}
    );
    if (safeDelivery in deliveries) return false;
    deliveries[safeDelivery] = {
      deliveryId,
      eventName,
      createdAt: new Date().toISOString(),
    };
    const entries = Object.entries(deliveries);
    const trimmed = entries.length > 1000 ? Object.fromEntries(entries.slice(-1000)) : deliveries;
    await writeJsonAtomic(deliveryFilePath(cleanId), trimmed);
    return true;
  });
}
