import fs from "node:fs/promises";
import path from "node:path";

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
  const doc = await readJsonFile<Record<string, any> | null>(projectFilePath(cleanId), null);
  return doc ? { ...doc, id: doc.id || cleanId } : null;
}

export async function listAllProjects(limit = 500): Promise<Array<Record<string, any>>> {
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
  const all = await listAllProjects(limit);
  return all.filter((project) => project.ownerId === ownerId);
}

export async function findProjectsByRepository(repository: string): Promise<Array<Record<string, any>>> {
  if (!repository) return [];
  const all = await listAllProjects(1000);
  return all.filter((project) => project.repository === repository);
}

export async function findProjectByIdOrRepo(idOrRepo: string): Promise<Record<string, any> | null> {
  const direct = await getProjectDoc(idOrRepo);
  if (direct) return direct;
  const all = await listAllProjects(1000);
  return all.find((project) => project.id === idOrRepo || project.repository === idOrRepo) || null;
}

export async function saveProjectDoc(
  projectId: string,
  data: Record<string, any>,
  options: { merge?: boolean } = { merge: true }
): Promise<Record<string, any>> {
  const cleanId = sanitizeDocId(projectId);
  if (!cleanId) throw new Error("Invalid projectId.");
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

  return withLock(`project:${cleanId}`, async () => {
    const targets = [
      projectFilePath(cleanId),
      graphFilePath(cleanId),
      deliveryFilePath(cleanId),
    ];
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
  await withLock("oauth-states", async () => {
    const now = Date.now();
    const map = await readJsonFile<Record<string, { uid: string; expiresAt: number; createdAt: string }>>(
      oauthStatesPath(),
      {}
    );
    for (const [key, entry] of Object.entries(map)) {
      if (!entry || Number(entry.expiresAt) < now) {
        delete map[key];
      }
    }
    map[state] = record;
    await writeJsonAtomic(oauthStatesPath(), map);
  });
}

export async function takeOAuthState(
  state: string
): Promise<{ uid: string; expiresAt: number } | null> {
  return withLock("oauth-states", async () => {
    const now = Date.now();
    const map = await readJsonFile<Record<string, { uid: string; expiresAt: number; createdAt: string }>>(
      oauthStatesPath(),
      {}
    );
    const record = map[state] || null;
    delete map[state];
    for (const [key, entry] of Object.entries(map)) {
      if (!entry || Number(entry.expiresAt) < now) {
        delete map[key];
      }
    }
    await writeJsonAtomic(oauthStatesPath(), map);
    if (record && Number(record.expiresAt) >= now && record.uid) {
      return { uid: String(record.uid), expiresAt: Number(record.expiresAt) };
    }
    return null;
  });
}

export async function deleteOAuthStatesForUid(uid: string): Promise<number> {
  if (!uid) return 0;
  return withLock("oauth-states", async () => {
    const map = await readJsonFile<Record<string, { uid: string; expiresAt: number; createdAt: string }>>(
      oauthStatesPath(),
      {}
    );
    let removed = 0;
    let changed = false;
    for (const [key, entry] of Object.entries(map)) {
      if (entry?.uid === uid) {
        delete map[key];
        removed += 1;
        changed = true;
      }
    }
    if (changed) await writeJsonAtomic(oauthStatesPath(), map);
    return removed;
  });
}

export async function saveTokenVaultEntry(uid: string, encryptedAccessToken: unknown): Promise<void> {
  await withLock("token-vault", async () => {
    const vault = await readJsonFile<Record<string, { accessToken: unknown; updatedAt: string }>>(
      tokenVaultPath(),
      {}
    );
    vault[uid] = {
      accessToken: encryptedAccessToken,
      updatedAt: new Date().toISOString(),
    };
    await writeJsonAtomic(tokenVaultPath(), vault);
  });
}

export async function getTokenVaultEntry(uid: string): Promise<unknown | null> {
  return withLock("token-vault", async () => {
    const vault = await readJsonFile<Record<string, { accessToken: unknown; updatedAt: string }>>(
      tokenVaultPath(),
      {}
    );
    return vault[uid]?.accessToken ?? null;
  });
}

export async function deleteTokenVaultEntry(uid: string): Promise<void> {
  await withLock("token-vault", async () => {
    const vault = await readJsonFile<Record<string, { accessToken: unknown; updatedAt: string }>>(
      tokenVaultPath(),
      {}
    );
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

  await withLock(`graph:${cleanId}`, async () => {
    await writeJsonAtomic(graphFilePath(cleanId), {
      projectId: cleanId,
      analysisVersion,
      nodes: sanitizeData(nodes.slice(0, 20000)),
      edges: sanitizeData(edges.slice(0, 40000)),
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
  if (!cleanId) return false;
  const safeDelivery = deliveryId.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 120);

  return withLock(`webhook-delivery:${cleanId}`, async () => {
    const deliveries = await readJsonFile<Record<string, { deliveryId: string; eventName: string; createdAt: string }>>(
      deliveryFilePath(cleanId),
      {}
    );
    if (safeDelivery in deliveries) {
      return false;
    }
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
