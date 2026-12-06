import crypto from "node:crypto";
import { getProjectDoc, listAllProjects, saveProjectDoc, updateProjectDoc } from "../localStore.js";
import { getPersistentGitHubToken } from "../githubSession.js";
import { parseGitHubRepo, getCompleteRepositoryTree, getGitBlobContent } from "./githubService.js";
import { matchingWatchTargets, normalizeBranchRef } from "./observation.js";
import { persistGraphSnapshot } from "./graphStore.js";
import { getSupabaseAdminClient, isSupabaseAdminConfigured } from "../supabaseAdmin.js";
import { analyzeSource } from "./codeAnalyzer.js";
import { fileGraphNodeId, symbolGraphNodeId } from "./graphIds.js";
import { createDependencyResolver } from "./dependencyResolver.js";
import { parseManifestDependencies } from "./manifestDependencies.js";
import {
  runAutomaticDependencySecurityScan,
  shouldRunAutomaticDependencySecurityScan,
} from "./securityVulnerabilityAutomation.js";

type IncrementalInput = {
  projectId: string;
  ownerId: string;
  branch: string;
  changedFiles: string[];
  removedFiles?: string[];
  commitSha?: string;
  deliveryId?: string;
};

const sourceExtensions = /\.(tsx?|jsx?|vue|py|go|rs|java)$/i;
const ignoredPath = /(^|\/)(node_modules|vendor|dist|build|coverage|\.git|\.cache|venv|__pycache__)(\/|$)/;
const projectQueues = new Map<string, Promise<void>>();
const scheduledJobIds = new Set<string>();
const projectQueueOwners = new Map<string, string>();
const cancelledOwnerIds = new Set<string>();
const workerId = `${process.pid}:${crypto.randomUUID()}`;
const ACTIVE_JOB_STATUSES = new Set(["fetching", "analyzing", "building_graph"]);
const JOB_LEASE_MS = 2 * 60_000;
const JOB_HEARTBEAT_MS = 30_000;
const MAX_JOB_ATTEMPTS = 3;
const QUEUE_VISIBILITY_SECONDS = 180;
let durableQueuePollTimer: ReturnType<typeof setInterval> | null = null;
let durableQueuePolling = false;

export async function cancelIncrementalAnalysesForOwner(ownerId: string): Promise<number> {
  if (!ownerId) return 0;
  cancelledOwnerIds.add(ownerId);
  const pending = [...projectQueues.entries()]
    .filter(([projectId]) => projectQueueOwners.get(projectId) === ownerId)
    .map(([, task]) => task);
  await Promise.allSettled(pending);
  return pending.length;
}

function assertOwnerNotCancelled(ownerId: string) {
  if (cancelledOwnerIds.has(ownerId)) {
    throw new Error("Incremental analysis cancelled because the account is being deleted.");
  }
}

function compactAnalysisJobs(jobs: any[]): any[] {
  const active = jobs.filter((job) =>
    job && (job.status === "queued" || ACTIVE_JOB_STATUSES.has(String(job.status)))
  );
  const terminal = jobs
    .filter((job) => job && job.status !== "queued" && !ACTIVE_JOB_STATUSES.has(String(job.status)))
    .sort((a, b) => String(b.updatedAt || b.completedAt || "").localeCompare(String(a.updatedAt || a.completedAt || "")))
    .slice(0, 50);
  return [...active, ...terminal].sort((a, b) =>
    String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || ""))
  );
}

function isRetryableAnalysisError(error: any): boolean {
  const message = String(error?.message || error || "");
  const status = Number(error?.status || error?.statusCode || message.match(/\((\d{3})\)/)?.[1] || 0);
  if (status) return [408, 425, 429].includes(status) || status >= 500;
  return /network|fetch failed|timeout|temporarily unavailable|econnreset|econnrefused|etimedout|enotfound|socket hang up/i.test(message);
}

export function isRecoverableIncrementalJob(job: Record<string, any>, now = Date.now()): boolean {
  if (job.mode !== "incremental" || !job.projectId || !job.ownerId) return false;
  if (job.status === "queued") {
    const nextAttemptAt = Date.parse(String(job.nextAttemptAt || ""));
    return !Number.isFinite(nextAttemptAt) || nextAttemptAt <= now;
  }
  if (!ACTIVE_JOB_STATUSES.has(String(job.status))) return false;

  const leaseExpiresAt = Date.parse(String(job.leaseExpiresAt || ""));
  if (Number.isFinite(leaseExpiresAt)) return leaseExpiresAt <= now;

  // Jobs created before leases were introduced are recoverable after a grace period.
  const lastUpdate = Date.parse(String(job.heartbeatAt || job.updatedAt || job.startedAt || ""));
  return !Number.isFinite(lastUpdate) || now - lastUpdate >= JOB_LEASE_MS;
}

function scheduleIncrementalAnalysis(
  input: IncrementalInput & { jobId: string },
  queueMessageId?: number,
): boolean {
  if (cancelledOwnerIds.has(input.ownerId) || scheduledJobIds.has(input.jobId)) return false;
  scheduledJobIds.add(input.jobId);

  const previous = projectQueues.get(input.projectId) || Promise.resolve();
  let task: Promise<void>;
  task = previous
    .catch(() => undefined)
    .then(async () => {
      let projectLeaseClaimed = false;
      let leaseHeartbeat: ReturnType<typeof setInterval> | null = null;
      const admin = queueMessageId && isSupabaseAdminConfigured()
        ? getSupabaseAdminClient()
        : null;

      try {
        if (cancelledOwnerIds.has(input.ownerId)) {
          if (admin && queueMessageId) {
            await admin.rpc("after_archive_analysis", {
              p_message_id: queueMessageId,
              p_job_id: input.jobId,
              p_status: "failed",
              p_error: "Account was deleted before this job could run.",
            });
          }
          return;
        }

        if (admin && queueMessageId) {
          const { data: claimed, error } = await admin.rpc("after_claim_project_lease", {
            p_project_id: input.projectId,
            p_owner_id: input.ownerId,
            p_worker_id: workerId,
            p_lease_seconds: QUEUE_VISIBILITY_SECONDS,
          });
          if (error) throw new Error(`Could not acquire the distributed project lease: ${error.message}`);
          projectLeaseClaimed = claimed === true;
          if (!projectLeaseClaimed) {
            await admin.rpc("after_reschedule_analysis", {
              p_message_id: queueMessageId,
              p_job_id: input.jobId,
              p_delay_seconds: 45,
              p_error: "Another worker currently holds the project's analysis lease.",
            });
            return;
          }

          leaseHeartbeat = setInterval(() => {
            void Promise.all([
              admin.rpc("after_renew_project_lease", {
                p_project_id: input.projectId,
                p_worker_id: workerId,
                p_lease_seconds: QUEUE_VISIBILITY_SECONDS,
              }),
              admin.rpc("after_extend_analysis_message", {
                p_message_id: queueMessageId,
                p_seconds: QUEUE_VISIBILITY_SECONDS,
              }),
            ]).then((results) => {
              for (const result of results) {
                if (result.error) console.warn("Could not extend durable analysis lease:", result.error.message);
              }
            }).catch((error) => {
              console.warn("Could not renew durable analysis lease:", error?.message || error);
            });
          }, JOB_HEARTBEAT_MS);
          leaseHeartbeat.unref?.();
        }

        try {
          const completed = await runIncrementalAnalysis(input);
          if (admin && queueMessageId && !completed) {
            await admin.rpc("after_reschedule_analysis", {
              p_message_id: queueMessageId,
              p_job_id: input.jobId,
              p_delay_seconds: 45,
              p_error: "Analysis job is already being processed or its claim is not yet available.",
            });
            return;
          }
          if (admin && queueMessageId) {
            const { error } = await admin.rpc("after_archive_analysis", {
              p_message_id: queueMessageId,
              p_job_id: input.jobId,
              p_status: "completed",
              p_error: null,
            });
            if (error) throw new Error(`Could not acknowledge completed analysis job: ${error.message}`);
          }
        } catch (error: any) {
          if (admin && queueMessageId) {
            if (cancelledOwnerIds.has(input.ownerId)) {
              await admin.rpc("after_archive_analysis", {
                p_message_id: queueMessageId,
                p_job_id: input.jobId,
                p_status: "failed",
                p_error: "Account deletion cancelled this analysis.",
              });
            } else {
              let job: any = null;
              try {
                const project = await getProjectDoc(input.projectId);
                job = Array.isArray(project?.analysisJobs)
                  ? project.analysisJobs.find((item: any) => item.id === input.jobId)
                  : null;
              } catch {}
              const retryPending = job?.status === "queued" && job?.retryable !== false;
              if (retryPending) {
                const nextAttempt = Date.parse(String(job.nextAttemptAt || ""));
                const delaySeconds = Number.isFinite(nextAttempt)
                  ? Math.max(15, Math.min(900, Math.ceil((nextAttempt - Date.now()) / 1000)))
                  : 30;
                const { error: retryError } = await admin.rpc("after_reschedule_analysis", {
                  p_message_id: queueMessageId,
                  p_job_id: input.jobId,
                  p_delay_seconds: delaySeconds,
                  p_error: String(error?.message || "Analysis failed and will be retried.").slice(0, 2000),
                });
                if (retryError) console.error("Could not reschedule failed analysis job:", retryError.message);
              } else {
                await admin.rpc("after_archive_analysis", {
                  p_message_id: queueMessageId,
                  p_job_id: input.jobId,
                  p_status: "failed",
                  p_error: String(error?.message || "Analysis failed.").slice(0, 2000),
                });
              }
            }
          }
          throw error;
        }
      } finally {
        if (leaseHeartbeat) clearInterval(leaseHeartbeat);
        if (admin && projectLeaseClaimed) {
          const { error } = await admin.rpc("after_release_project_lease", {
            p_project_id: input.projectId,
            p_worker_id: workerId,
          });
          if (error) console.warn("Could not release distributed project lease:", error.message);
        }
      }
    })
    .catch((error) => {
      console.warn("Incremental analysis worker failed:", error?.message || error);
    })
    .finally(() => {
      scheduledJobIds.delete(input.jobId);
      if (projectQueues.get(input.projectId) === task) {
        projectQueues.delete(input.projectId);
        projectQueueOwners.delete(input.projectId);
      }
    });

  projectQueues.set(input.projectId, task);
  projectQueueOwners.set(input.projectId, input.ownerId);
  return true;
}

export function startIncrementalAnalysisWorker(): boolean {
  if (!isSupabaseAdminConfigured()) return false;
  if (durableQueuePollTimer) return true;

  const poll = async () => {
    if (durableQueuePolling) return;
    durableQueuePolling = true;
    try {
      const admin = getSupabaseAdminClient();
      const { data, error } = await admin.rpc("after_dequeue_analysis", {
        p_visibility_timeout: QUEUE_VISIBILITY_SECONDS,
      });
      if (error) throw new Error(error.message);
      const record = Array.isArray(data) ? data[0] : null;
      if (!record) return;

      const payload = record.message || {};
      const input: IncrementalInput & { jobId: string } = {
        jobId: String(payload.jobId || ""),
        projectId: String(payload.projectId || ""),
        ownerId: String(payload.ownerId || ""),
        branch: String(payload.branch || ""),
        changedFiles: Array.isArray(payload.changedFiles)
          ? payload.changedFiles.filter((value: unknown): value is string => typeof value === "string")
          : [],
        removedFiles: Array.isArray(payload.removedFiles)
          ? payload.removedFiles.filter((value: unknown): value is string => typeof value === "string")
          : [],
        commitSha: typeof payload.commitSha === "string" && payload.commitSha ? payload.commitSha : undefined,
        deliveryId: typeof payload.deliveryId === "string" ? payload.deliveryId : undefined,
      };
      const messageId = Number(record.msg_id);

      if (!input.jobId || !input.projectId || !input.ownerId || !Number.isSafeInteger(messageId)) {
        await admin.rpc("after_archive_analysis", {
          p_message_id: messageId,
          p_job_id: input.jobId || "invalid-message",
          p_status: "failed",
          p_error: "Queue message did not contain a valid analysis job payload.",
        });
        return;
      }

      scheduleIncrementalAnalysis(input, messageId);
    } catch (error: any) {
      console.warn("Durable analysis queue poll failed:", error?.message || error);
    } finally {
      durableQueuePolling = false;
    }
  };

  void poll();
  durableQueuePollTimer = setInterval(() => void poll(), 2500);
  durableQueuePollTimer.unref?.();
  return true;
}

function headers(token?: string) {
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "AFTER-Continuous-Observation",
    ...(token ? { Authorization: `Bearer ${token.trim()}` } : {}),
  };
}

async function githubGet(url: string, token?: string) {
  const response = await fetch(url, {
    headers: headers(token),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { response, body };
}

async function fetchChangedFiles(owner: string, repo: string, ref: string, paths: string[], token?: string, additionalPaths: string[] = []) {
  const results = new Map<string, { status: number; ok: boolean; body: any }>();
  const tree = await getCompleteRepositoryTree(owner, repo, ref, token);
  const byPath = new Map(tree.tree.map((item: any) => [String(item.path), item]));
  const requestedPaths = [...new Set([...paths, ...additionalPaths])];
  const concurrency = 8;
  for (let offset = 0; offset < requestedPaths.length; offset += concurrency) {
    const batch = requestedPaths.slice(offset, offset + concurrency);
    await Promise.all(batch.map(async (path) => {
      try {
        const item = byPath.get(path);
        if (item?.sha) {
          const blob = await getGitBlobContent(owner, repo, String(item.sha), token);
          if (blob) {
            results.set(path, { status: 200, ok: true, body: { encoding: "utf-8", content: blob.content, size: blob.size } });
            return;
          }
        }
        const encoded = path.split("/").map(encodeURIComponent).join("/");
        const url = "https://api.github.com/repos/" + owner + "/" + repo + "/contents/" + encoded + "?ref=" + encodeURIComponent(ref);
        const { response, body } = await githubGet(url, token);
        results.set(path, { status: response.status, ok: response.ok, body });
      } catch {
        results.set(path, { status: 500, ok: false, body: null });
      }
    }));
  }

  const resolverConfigFiles = new Map<string, string>();
  const manifestPathPattern = /(^|\/)(Cargo\.toml|Cargo\.lock|pom\.xml|build\.gradle(?:\.kts)?|gradle\.lockfile|libs\.versions\.toml)$/i;
  const manifestPaths = tree.tree
    .filter((item: any) => item.type === "blob" && manifestPathPattern.test(String(item.path)))
    .map((item: any) => String(item.path));
  const configItems = tree.tree.filter((item: any) =>
    item.type === "blob" &&
    /(^|\/)(tsconfig[^/]*\.json|jsconfig\.json|package\.json|go\.mod|Cargo\.toml|Cargo\.lock|pom\.xml|build\.gradle(?:\.kts)?|gradle\.lockfile|libs\.versions\.toml|(?:vite|vitest|webpack|rollup)\.config\.[cm]?[jt]sx?)$/i.test(String(item.path))
  ).slice(0, 100);
  await Promise.all(configItems.map(async (item: any) => {
    try {
      if (!item.sha) return;
      const blob = await getGitBlobContent(owner, repo, String(item.sha), token);
      if (blob?.content && blob.content.length <= 1_000_000) {
        resolverConfigFiles.set(String(item.path), blob.content);
      }
    } catch {
      // A missing project config should not stop an incremental graph update.
    }
  }));

  return { files: results, resolverConfigFiles, manifestPaths };
}
async function setJob(projectId: string, jobId: string, patch: Record<string, any>) {
  const now = new Date().toISOString();
  const updated = await updateProjectDoc(projectId, (project) => {
    if (!project) return null;
    const jobs = Array.isArray(project.analysisJobs) ? project.analysisJobs : [];
    const existing = jobs.find((job: any) => job.id === jobId) || { id: jobId, projectId };
    const nextJob = { ...existing, ...patch, id: jobId, projectId, updatedAt: now };
    const nextJobs = compactAnalysisJobs([nextJob, ...jobs.filter((job: any) => job.id !== jobId)]);
    return { ...project, analysisJobs: nextJobs, updatedAt: now };
  });

  if (!updated) throw new Error("Project no longer exists.");

  if (isSupabaseAdminConfigured()) {
    const jobUpdate: Record<string, any> = { updated_at: now };
    if (typeof patch.status === "string") jobUpdate.status = patch.status;
    if (typeof patch.attemptCount === "number") jobUpdate.attempt_count = patch.attemptCount;
    if (typeof patch.maxAttempts === "number") jobUpdate.max_attempts = patch.maxAttempts;
    if (patch.nextAttemptAt !== undefined) jobUpdate.scheduled_at = patch.nextAttemptAt;
    if (patch.leaseExpiresAt !== undefined) jobUpdate.lease_expires_at = patch.leaseExpiresAt;
    if (patch.heartbeatAt !== undefined) jobUpdate.heartbeat_at = patch.heartbeatAt;
    if (patch.error !== undefined) jobUpdate.last_error = patch.error;
    const { error } = await getSupabaseAdminClient()
      .from("after_analysis_jobs")
      .update(jobUpdate)
      .eq("job_id", jobId);
    if (error) throw new Error(`Could not persist analysis job state: ${error.message}`);
  }
}

function makeFileNode(path: string) {
  const label = path.split("/").pop() || path;
  return {
    id: fileGraphNodeId(path),
    label,
    type: "file",
    category: "source",
    status: "updated",
    changesCount: 1,
    filePath: path,
    symbol: label.replace(/\.[^/.]+$/, ""),
    line: 1,
    description: "Source file observed from the repository tree.",
  };
}

export async function enqueueIncrementalAnalysis(input: IncrementalInput) {
  const identity = input.commitSha || input.deliveryId || crypto.randomUUID();
  const jobId = `incremental_${crypto.createHash("sha256").update(`${input.projectId}:${identity}`).digest("hex").slice(0, 24)}`;
  const project = await getProjectDoc(input.projectId);
  if (!project || project.ownerId !== input.ownerId) {
    throw new Error("Project no longer exists or is not owned by the event owner.");
  }

  const existingJobs = Array.isArray(project.analysisJobs) ? project.analysisJobs : [];
  const existing = existingJobs.find((job: any) => job.id === jobId);
  if (existing && (existing.status === "queued" || ACTIVE_JOB_STATUSES.has(String(existing.status)))) {
    if (!isSupabaseAdminConfigured()) {
      scheduleIncrementalAnalysis({
        ...input,
        changedFiles: Array.isArray(existing.changedFiles) ? existing.changedFiles : input.changedFiles,
        removedFiles: Array.isArray(existing.removedFiles) ? existing.removedFiles : input.removedFiles,
        jobId,
      });
    }
    return { jobId, queued: false };
  }

  const pendingJobs = existingJobs.filter((job: any) =>
    job.status === "queued" || ACTIVE_JOB_STATUSES.has(String(job.status))
  );
  if (pendingJobs.length >= 1000) {
    throw new Error("This project has too many pending analysis jobs. Wait for the queue to drain before adding more.");
  }

  const now = new Date().toISOString();
  const job = {
    id: jobId,
    projectId: input.projectId,
    ownerId: input.ownerId,
    mode: "incremental",
    status: "queued",
    branch: input.branch,
    commitSha: input.commitSha || null,
    changedFiles: [...new Set(input.changedFiles)],
    removedFiles: [...new Set(input.removedFiles || [])],
    attemptCount: 0,
    maxAttempts: MAX_JOB_ATTEMPTS,
    nextAttemptAt: now,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await saveProjectDoc(input.projectId, {
    analysisJobs: compactAnalysisJobs([job, ...existingJobs.filter((item: any) => item.id !== jobId)]),
    updatedAt: now,
  }, { merge: true });

  if (isSupabaseAdminConfigured()) {
    const { data, error } = await getSupabaseAdminClient().rpc("after_enqueue_analysis", {
      p_job_id: jobId,
      p_project_id: input.projectId,
      p_owner_id: input.ownerId,
      p_payload: {
        jobId,
        projectId: input.projectId,
        ownerId: input.ownerId,
        branch: input.branch,
        changedFiles: job.changedFiles,
        removedFiles: job.removedFiles,
        commitSha: input.commitSha || null,
        deliveryId: input.deliveryId || null,
      },
      p_scheduled_at: now,
    });
    if (error) throw new Error(`Could not enqueue durable analysis job: ${error.message}`);
    return { jobId, queued: data?.queued !== false };
  }

  scheduleIncrementalAnalysis({ ...input, jobId });
  return { jobId, queued: true };
}

async function claimIncrementalJob(input: IncrementalInput & { jobId: string }): Promise<number | null> {
  const now = Date.now();
  let attemptCount: number | null = null;

  await updateProjectDoc(input.projectId, (project) => {
    if (!project || project.ownerId !== input.ownerId) return null;
    const jobs = Array.isArray(project.analysisJobs) ? project.analysisJobs : [];
    const current = jobs.find((job: any) => job.id === input.jobId);
    if (!current || current.mode !== "incremental" || current.status !== "queued") return project;

    const nextAttemptAt = Date.parse(String(current.nextAttemptAt || ""));
    if (Number.isFinite(nextAttemptAt) && nextAttemptAt > now) return project;

    attemptCount = Number(current.attemptCount || 0) + 1;
    const claimed = {
      ...current,
      status: "fetching",
      attemptCount,
      maxAttempts: MAX_JOB_ATTEMPTS,
      workerId,
      startedAt: current.startedAt || new Date(now).toISOString(),
      heartbeatAt: new Date(now).toISOString(),
      leaseExpiresAt: new Date(now + JOB_LEASE_MS).toISOString(),
      updatedAt: new Date(now).toISOString(),
      error: null,
    };

    return {
      ...project,
      analysisJobs: compactAnalysisJobs([
        claimed,
        ...jobs.filter((job: any) => job.id !== input.jobId),
      ]),
      updatedAt: new Date(now).toISOString(),
    };
  });

  if (attemptCount !== null && isSupabaseAdminConfigured()) {
    const { error } = await getSupabaseAdminClient()
      .from("after_analysis_jobs")
      .update({
        status: "fetching",
        attempt_count: attemptCount,
        max_attempts: MAX_JOB_ATTEMPTS,
        lease_expires_at: new Date(now + JOB_LEASE_MS).toISOString(),
        heartbeat_at: new Date(now).toISOString(),
        updated_at: new Date(now).toISOString(),
        last_error: null,
      })
      .eq("job_id", input.jobId);
    if (error) throw new Error(`Could not claim durable analysis job: ${error.message}`);
  }

  return attemptCount;
}

async function renewIncrementalJobLease(projectId: string, jobId: string): Promise<void> {
  const now = Date.now();
  await updateProjectDoc(projectId, (project) => {
    if (!project) return null;
    const jobs = Array.isArray(project.analysisJobs) ? project.analysisJobs : [];
    const current = jobs.find((job: any) => job.id === jobId);
    if (!current || current.workerId !== workerId || !ACTIVE_JOB_STATUSES.has(String(current.status))) {
      return project;
    }
    const renewed = {
      ...current,
      heartbeatAt: new Date(now).toISOString(),
      leaseExpiresAt: new Date(now + JOB_LEASE_MS).toISOString(),
      updatedAt: new Date(now).toISOString(),
    };
    return {
      ...project,
      analysisJobs: compactAnalysisJobs([renewed, ...jobs.filter((job: any) => job.id !== jobId)]),
    };
  });

  if (isSupabaseAdminConfigured()) {
    const { error } = await getSupabaseAdminClient()
      .from("after_analysis_jobs")
      .update({
        lease_expires_at: new Date(now + JOB_LEASE_MS).toISOString(),
        heartbeat_at: new Date(now).toISOString(),
        updated_at: new Date(now).toISOString(),
      })
      .eq("job_id", jobId);
    if (error) throw new Error(`Could not persist analysis lease heartbeat: ${error.message}`);
  }
}

async function runIncrementalAnalysis(input: IncrementalInput & { jobId: string }): Promise<boolean> {
  if (cancelledOwnerIds.has(input.ownerId)) return false;
  let attemptCount = 0;
  let leaseHeartbeat: ReturnType<typeof setInterval> | null = null;
  try {
    const claimedAttempt = await claimIncrementalJob(input);
    if (!claimedAttempt) return false;
    attemptCount = claimedAttempt;
    assertOwnerNotCancelled(input.ownerId);

    leaseHeartbeat = setInterval(() => {
      if (cancelledOwnerIds.has(input.ownerId)) return;
      void renewIncrementalJobLease(input.projectId, input.jobId).catch((error) => {
        console.warn("Could not renew incremental analysis lease:", error?.message || error);
      });
    }, JOB_HEARTBEAT_MS);
    leaseHeartbeat.unref?.();

    const project = await getProjectDoc(input.projectId);
    if (!project || project.ownerId !== input.ownerId) throw new Error("Project no longer exists or is not owned by the event owner.");
    const parsed = parseGitHubRepo(String(project.repository || ""));
    if (!parsed) throw new Error("Project repository is not a valid GitHub repository.");

    const token = await getPersistentGitHubToken(input.ownerId);
    const ref = input.branch || project.branch || project.defaultBranch;
    const nodes = Array.isArray(project.graphNodes) ? [...project.graphNodes] : [];
    const edges = Array.isArray(project.graphEdges) ? [...project.graphEdges] : [];
    const files = [...new Set(input.changedFiles.filter((value) => value && !ignoredPath.test(value)))];
    const removed = new Set((input.removedFiles || []).filter(Boolean));
    const changed = new Set(files);

    const nodeForPath = (path: string) => nodes.find((node: any) => node.filePath === path && !node.parentId);
    const removePath = (path: string) => {
      const parent = nodeForPath(path);
      if (!parent) return;
      const removedIds = new Set([parent.id, ...nodes.filter((node: any) => node.parentId === parent.id).map((node: any) => node.id)]);
      for (let i = nodes.length - 1; i >= 0; i -= 1) if (removedIds.has(nodes[i].id)) nodes.splice(i, 1);
      for (let i = edges.length - 1; i >= 0; i -= 1) if (removedIds.has(edges[i].from) || removedIds.has(edges[i].to) || (edges[i].from === parent.id && edges[i].label === "imports")) edges.splice(i, 1);
    };

    for (const path of removed) removePath(path);

    const sourceContents = new Map<string, string>();
    const legacyImportPaths = nodes
      .filter((node: any) =>
        node.filePath &&
        !node.parentId &&
        /\.(rs|java)$/i.test(String(node.filePath)) &&
        !Array.isArray(node.externalImports)
      )
      .map((node: any) => String(node.filePath))
      .slice(0, 100);
    const fetchedRepositoryData = await fetchChangedFiles(
      parsed.owner,
      parsed.repo,
      String(ref),
      files,
      token || undefined,
      legacyImportPaths,
    );
    const contentByPath = fetchedRepositoryData.files;
    for (const path of files) {
      const result = contentByPath.get(path) || { status: 404, ok: false, body: null };
      const existingNode = nodeForPath(path);

      if (result.status === 404) {
        removePath(path);
        continue;
      }
      if (!result.ok) throw new Error(`GitHub content lookup failed for ${path} (${result.status}).`);

      const body = result.body || {};
      let parent = existingNode;
      if (!parent) {
        parent = makeFileNode(path);
        nodes.push(parent);
      } else {
        if (parent.lastAnalyzedJobId !== input.jobId) {
          parent.changesCount = Number(parent.changesCount || 0) + 1;
        }
        parent.status = "updated";
      }
      parent.lastAnalyzedJobId = input.jobId;

      for (let i = nodes.length - 1; i >= 0; i -= 1) {
        if (nodes[i].parentId === parent.id) nodes.splice(i, 1);
      }
      for (let i = edges.length - 1; i >= 0; i -= 1) {
        if (edges[i].from === parent.id && edges[i].label === "imports") edges.splice(i, 1);
      }

      let source: string | null = null;
      if (sourceExtensions.test(path)) {
        if (body.encoding === "base64" && typeof body.content === "string") {
          source = Buffer.from(body.content.replace(/\n/g, ""), "base64").toString("utf8");
        } else if (body.encoding === "utf-8" && typeof body.content === "string") {
          source = body.content;
        }
      }

      if (source && source.length <= 250_000) {
        sourceContents.set(path, source);
        const analysis = analyzeSource(path, source);
        if (analysis.packageName) parent.packageName = analysis.packageName;
        else delete parent.packageName;
        parent.externalImports = analysis.imports.map(({ specifier, kind }) => ({ specifier, kind }));
        const symbols = analysis.symbols.slice(0, 24).map((symbol) => {
          const graphType = symbol.type === "variable" && /\.(tsx|jsx)$/i.test(path) && /^[A-Z]/.test(symbol.name)
            ? "component"
            : symbol.type;
          return {
            id: symbolGraphNodeId(path, symbol.name, graphType),
            label: symbol.name,
            type: graphType,
            category: parent.category || "source",
            status: "updated",
            changesCount: 1,
            filePath: path,
            symbol: symbol.name,
            line: symbol.line,
            parentId: parent.id,
            description: `AST symbol ${symbol.name} observed in ${path}.`,
            parser: analysis.parser,
            certainty: analysis.certainty,
          };
        });
          nodes.push(...symbols);
          for (const symbol of symbols) {
            edges.push({
              from: parent.id,
              to: symbol.id,
              label: "contains",
              evidence: `${path} contains symbol ${symbol.symbol} at line ${symbol.line}.`,
            });
          }
        }
      }

    // Backfill import snapshots for existing projects in bounded batches.
    for (const path of legacyImportPaths) {
      const node = nodeForPath(path);
      const result = contentByPath.get(path);
      if (!node || !result?.ok) continue;
      const body = result.body || {};
      const source = body.encoding === "base64" && typeof body.content === "string"
        ? Buffer.from(body.content.replace(/\n/g, ""), "base64").toString("utf8")
        : body.encoding === "utf-8" && typeof body.content === "string"
          ? body.content
          : null;
      if (!source || source.length > 250_000) continue;
      const analysis = analyzeSource(path, source);
      node.externalImports = analysis.imports.map(({ specifier, kind }) => ({ specifier, kind }));
      if (analysis.packageName) node.packageName = analysis.packageName;
      else delete node.packageName;
    }

    await setJob(input.projectId, input.jobId, { status: "analyzing", updatedAt: new Date().toISOString() });

    const manifestDependencies = parseManifestDependencies(fetchedRepositoryData.resolverConfigFiles);
    const expectedManifestDependencyIds = new Set(manifestDependencies.map((dependency) => dependency.id));
    const loadedManifestPaths = new Set(fetchedRepositoryData.resolverConfigFiles.keys());
    const presentManifestPaths = new Set(fetchedRepositoryData.manifestPaths);
    for (let index = nodes.length - 1; index >= 0; index -= 1) {
      const node = nodes[index];
      if (node.ecosystem !== "rust" && node.ecosystem !== "java") continue;
      const manifestPath = String(node.manifestPath || "");
      const stillPresentButUnreadable = presentManifestPaths.has(manifestPath) && !loadedManifestPaths.has(manifestPath);
      if (!expectedManifestDependencyIds.has(String(node.id)) && !stillPresentButUnreadable) {
        nodes.splice(index, 1);
      }
    }
    for (const dependency of manifestDependencies) {
      const existing = nodes.find((node: any) => node.id === dependency.id);
      const manifestNode = {
        id: dependency.id,
        label: dependency.version ? `${dependency.name}@${dependency.version}` : dependency.name,
        type: "dependency",
        category: "external",
        status: "monitored",
        changesCount: 0,
        dependency: dependency.id,
        dependencyName: dependency.name,
        dependencyAlias: dependency.ecosystem === "rust" ? dependency.dependency : undefined,
        ecosystem: dependency.ecosystem,
        version: dependency.version,
        dependencyScope: dependency.scope,
        manifestPath: dependency.manifestPath,
        filePath: dependency.manifestPath,
        configKey: dependency.scope,
        sourceKind: dependency.sourceKind,
        packagePrefixes: dependency.packagePrefixes,
        resolvedVersions: dependency.resolvedVersions || [],
        groupId: dependency.groupId,
        artifactId: dependency.artifactId,
        description: `${dependency.ecosystem} dependency declared in ${dependency.manifestPath} (${dependency.scope}).`,
      };
      if (existing) Object.assign(existing, manifestNode);
      else nodes.push(manifestNode);
    }

    const nodesByPath = new Map<string, any>();
    for (const node of nodes) if (node.filePath && !node.parentId) nodesByPath.set(String(node.filePath), node);
    const dependencyByName = new Map(nodes.filter((node: any) => node.type === "dependency").map((node: any) => [String(node.dependency), node]));
    const javaPackages = new Map<string, string>();
    for (const [path, node] of nodesByPath) {
      if (typeof node.packageName === "string" && node.packageName) javaPackages.set(path, node.packageName);
    }
    const dependencyResolver = createDependencyResolver({
      filePaths: nodesByPath.keys(),
      dependencies: dependencyByName.keys(),
      configFiles: fetchedRepositoryData.resolverConfigFiles,
      javaPackages,
      externalDependencies: manifestDependencies,
    });

    for (const [path, source] of sourceContents) {
      const from = nodesByPath.get(path);
      if (!from) continue;
      const analysis = analyzeSource(path, source);
      for (const imported of analysis.imports) {
        if (imported.kind === "package") continue;
        const resolutions = dependencyResolver.resolveAll(path, imported.specifier, imported.kind);
        for (const resolution of resolutions) {
          if (resolution.kind === "file") {
            const target = nodesByPath.get(resolution.path);
            if (target) edges.push({
              from: from.id,
              to: target.id,
              label: "imports",
              evidence: path + " " + imported.kind + " " + imported.specifier + " resolved to " + resolution.path + " (" + resolution.via + ")",
            });
          } else if (resolution.kind === "dependency") {
            const dependency = dependencyByName.get(resolution.name);
            if (dependency) edges.push({
              from: from.id,
              to: dependency.id,
              label: "imports",
              evidence: path + " imports " + imported.specifier + " (" + resolution.name + ")",
            });
          }
        }
      }
    }

    // Rebuild manifest dependency edges from import snapshots stored on file nodes.
    // This also links newly declared dependencies without refetching unchanged source files.
    for (const from of nodesByPath.values()) {
      if (!Array.isArray(from.externalImports)) continue;
      for (const imported of from.externalImports) {
        if (!imported || imported.kind === "package") continue;
        const resolutions = dependencyResolver.resolveAll(String(from.filePath), String(imported.specifier || ""), imported.kind);
        for (const resolution of resolutions) {
          if (resolution.kind !== "dependency" || resolution.via !== "manifest") continue;
          const dependency = dependencyByName.get(resolution.name);
          if (!dependency) continue;
          edges.push({
            from: from.id,
            to: dependency.id,
            label: "imports",
            evidence: String(from.filePath) + " imports " + imported.specifier + " (" + dependency.ecosystem + " dependency " + dependency.dependencyName + ").",
          });
        }
      }
    }

    // Rebuild Java same-package edges from persisted package metadata so package moves cannot leave stale links.
    for (let index = edges.length - 1; index >= 0; index -= 1) {
      if (edges[index].label === "same-package") edges.splice(index, 1);
    }
    for (const [path, from] of nodesByPath) {
      if (typeof from.packageName !== "string" || !from.packageName) continue;
      const packagePeers = dependencyResolver.resolveAll(path, from.packageName, "package");
      for (const resolution of packagePeers) {
        if (resolution.kind !== "file") continue;
        const target = nodesByPath.get(resolution.path);
        if (!target) continue;
        edges.push({
          from: from.id,
          to: target.id,
          label: "same-package",
          evidence: path + " declares package " + from.packageName + " and shares it with " + resolution.path + ".",
        });
      }
    }

    const seenEdges = new Set<string>();
    const normalizedEdges = edges.filter((edge: any) => {
      const key = `${edge.from}:${edge.to}:${edge.label || ""}`;
      if (seenEdges.has(key)) return false;
      seenEdges.add(key);
      return Boolean(nodes.some((node: any) => node.id === edge.from) && nodes.some((node: any) => node.id === edge.to));
    });

    assertOwnerNotCancelled(input.ownerId);
    await setJob(input.projectId, input.jobId, { status: "building_graph", updatedAt: new Date().toISOString() });
    assertOwnerNotCancelled(input.ownerId);
    await persistGraphSnapshot(input.projectId, nodes, normalizedEdges, "graph-v2");
    const now = new Date().toISOString();
    const update = {
      graphNodes: nodes,
      graphEdges: normalizedEdges,
      updatedAt: now,
    };
    assertOwnerNotCancelled(input.ownerId);
    await saveProjectDoc(input.projectId, update, { merge: true });
    const memoryEntry = {
      id: `analysis_${input.jobId}`,
      projectId: input.projectId,
      ownerId: input.ownerId,
      type: "commit",
      title: input.commitSha ? `Incremental analysis for ${input.commitSha.slice(0, 8)}` : "Incremental repository analysis",
      summary: `AFTER reprocessed ${changed.size} changed file(s) from the observed repository event.`,
      status: "KNOWN",
      evidence: [
        `Branch: ${ref}`,
        ...(input.commitSha ? [`Commit: ${input.commitSha}`] : []),
        ...[...changed].slice(0, 20),
      ],
      source: { kind: "incremental_analysis", id: input.commitSha || input.jobId },
      relatedFiles: [...changed].slice(0, 50),
      createdAt: now,
      observedAt: now,
    };
    const existingMemory = Array.isArray(project.memoryEntries) ? project.memoryEntries : [];
    const memoryWithAnalysis = [memoryEntry, ...existingMemory.filter((entry: any) => entry.id !== memoryEntry.id)].slice(0, 200);
    assertOwnerNotCancelled(input.ownerId);
    await saveProjectDoc(input.projectId, {
      graphNodes: nodes,
      graphEdges: normalizedEdges,
      memoryEntries: memoryWithAnalysis,
      updatedAt: now,
    }, { merge: true });

    const changedList = [...changed, ...[...removed]].filter(Boolean).slice(0, 50);
    const affectedNodeLabels = nodes
      .filter((node: any) => node.filePath && changed.has(String(node.filePath)))
      .map((node: any) => String(node.label || node.filePath))
      .filter(Boolean)
      .slice(0, 12);

    const insightId = `incremental_insight_${input.jobId}`;
    const insight = {
      id: insightId,
      projectId: input.projectId,
      ownerId: input.ownerId,
      title: changed.size
        ? `Observed change in ${changed.size} file(s)`
        : `Observed removal of ${removed.size} file(s)`,
      description: `AFTER observed a real repository change on ${normalizeBranchRef(String(ref || "")) || "the observed branch"} and updated the persisted Product Graph.`,
      category: "Architecture",
      impact: "low",
      confidence: "high",
      evidence: [
        input.commitSha ? `GitHub commit ${input.commitSha}` : `Incremental observation job ${input.jobId}`,
        ...changedList,
      ].slice(0, 22).join(" • "),
      affectedComponents: affectedNodeLabels,
      affectedFiles: changedList,
      suggestedAction: "Review the changed files and their recorded dependents before drawing conclusions about runtime impact.",
      createdAt: now,
    };

    const existingInsights = Array.isArray(project.insights) ? project.insights : [];
    const nextInsights = [
      insight,
      ...existingInsights.filter((item: any) => item.id !== insightId),
    ].slice(0, 100);

    const existingNotifications = Array.isArray(project.notifications) ? project.notifications : [];
    const syntheticPushPayload = {
      ref: `refs/heads/${String(ref || "")}`,
      head_commit: {
        modified: [...changed],
        added: [],
        removed: [...removed],
      },
    };
    const matchedTargets = matchingWatchTargets(
      Array.isArray(project.watchTargets) ? project.watchTargets : [],
      "push",
      syntheticPushPayload,
      String(project.repository || ""),
      project,
      changedList,
    );

    const nextNotifications = matchedTargets.length
      ? [
          {
            id: `incremental_notification_${input.jobId}`,
            projectId: input.projectId,
            ownerId: input.ownerId,
            type: "analysis",
            title: insight.title,
            body: `${insight.description} Job ${input.jobId} completed.`,
            repository: String(project.repository || ""),
            createdAt: now,
            read: false,
            evidence: {
              jobId: input.jobId,
              commitSha: input.commitSha || null,
              matchedWatchTargets: matchedTargets.map((watch: any) => ({
                type: watch.type,
                target: watch.target,
              })),
            },
          },
          ...existingNotifications.filter((item: any) => item.id !== `incremental_notification_${input.jobId}`),
        ].slice(0, 100)
      : existingNotifications;

    assertOwnerNotCancelled(input.ownerId);
    await saveProjectDoc(input.projectId, {
      insights: nextInsights,
      notifications: nextNotifications,
      memoryEntries: [
        {
          id: `memory_${insightId}`,
          projectId: input.projectId,
          ownerId: input.ownerId,
          type: "insight",
          title: insight.title,
          summary: insight.description,
          status: "KNOWN",
          evidence: [
            input.commitSha ? `Commit: ${input.commitSha}` : `Job: ${input.jobId}`,
            ...changedList.slice(0, 20),
          ],
          source: { kind: "incremental_observation", id: insightId },
          relatedFiles: changedList,
          relatedNodes: affectedNodeLabels,
          createdAt: now,
          observedAt: now,
        },
        ...memoryWithAnalysis.filter((entry: any) => entry.id !== `memory_${insightId}`),
      ].slice(0, 250),
      updatedAt: now,
    }, { merge: true });

    assertOwnerNotCancelled(input.ownerId);
    let securityScanSummary = "";
    const securityChangedFiles = [...changed, ...removed];
    if (shouldRunAutomaticDependencySecurityScan(securityChangedFiles)) {
      const securityResult = await runAutomaticDependencySecurityScan({
        projectId: input.projectId,
        ownerId: input.ownerId,
        branch: normalizeBranchRef(String(ref || "")),
        commitSha: String(input.commitSha || ""),
      });
      securityScanSummary = securityResult.skippedAsDuplicate
        ? " Automatic dependency security scan already completed for this commit."
        : " Automatic dependency security scan completed with " + securityResult.findingCount + " finding(s).";
    }

    assertOwnerNotCancelled(input.ownerId);
    await setJob(input.projectId, input.jobId, {
      status: "completed",
      completedAt: now,
      updatedAt: now,
      workerId: null,
      leaseExpiresAt: null,
      heartbeatAt: now,
      nextAttemptAt: null,
      summary: `Reprocessed ${changed.size} changed file(s) and updated the persisted Product Graph.` + securityScanSummary,
    });
    return true;
  } catch (error: any) {
    if (attemptCount > 0 && !cancelledOwnerIds.has(input.ownerId)) {
      const now = new Date();
      const retryable = isRetryableAnalysisError(error) && attemptCount < MAX_JOB_ATTEMPTS;
      const retryDelayMs = Math.min(15_000 * (2 ** Math.max(0, attemptCount - 1)), 120_000);
      try {
        await setJob(input.projectId, input.jobId, {
          status: retryable ? "queued" : "failed",
          completedAt: retryable ? null : now.toISOString(),
          updatedAt: now.toISOString(),
          workerId: null,
          leaseExpiresAt: null,
          heartbeatAt: now.toISOString(),
          nextAttemptAt: retryable ? new Date(now.getTime() + retryDelayMs).toISOString() : null,
          error: error?.message || "Incremental analysis failed.",
          retryable,
        });
      } catch (persistenceError: any) {
        console.error("Could not persist incremental analysis failure state:", persistenceError?.message || persistenceError);
      }
    }
    throw error;
  } finally {
    if (leaseHeartbeat) clearInterval(leaseHeartbeat);
  }
}


export async function recoverQueuedIncrementalAnalyses() {
  let projects: Array<Record<string, any>>;
  try {
    projects = await listAllProjects(10_000);
  } catch (error: any) {
    console.warn("Could not scan projects for recoverable analysis jobs:", error?.message || error);
    return 0;
  }

  let recovered = 0;
  const now = Date.now();

  for (const project of projects) {
    const jobs = Array.isArray(project.analysisJobs) ? project.analysisJobs : [];
    for (const job of jobs) {
      if (!isRecoverableIncrementalJob(job, now)) continue;

      const projectId = String(job.projectId || project.id || "");
      const jobId = String(job.id || "");
      const ownerId = String(job.ownerId || project.ownerId || "");
      if (!projectId || !jobId || !ownerId) continue;

      if (ACTIVE_JOB_STATUSES.has(String(job.status))) {
        const nowIso = new Date().toISOString();
        let recoveredThisJob = false;
        await updateProjectDoc(projectId, (current) => {
          recoveredThisJob = false;
          if (!current) return null;
          const currentJobs = Array.isArray(current.analysisJobs) ? current.analysisJobs : [];
          const currentJob = currentJobs.find((item: any) => item.id === jobId);
          if (!currentJob || !ACTIVE_JOB_STATUSES.has(String(currentJob.status))) return current;
          const leaseExpiresAt = Date.parse(String(currentJob.leaseExpiresAt || ""));
          if (Number.isFinite(leaseExpiresAt) && leaseExpiresAt > Date.now()) return current;
          recoveredThisJob = true;
          const recoveredJob = {
            ...currentJob,
            status: "queued",
            workerId: null,
            leaseExpiresAt: null,
            heartbeatAt: nowIso,
            nextAttemptAt: nowIso,
            updatedAt: nowIso,
            error: currentJob.error || "Recovered after the previous worker stopped unexpectedly.",
          };
          return {
            ...current,
            analysisJobs: compactAnalysisJobs([recoveredJob, ...currentJobs.filter((item: any) => item.id !== jobId)]),
          };
        });

        if (recoveredThisJob && isSupabaseAdminConfigured()) {
          const { error } = await getSupabaseAdminClient()
            .from("after_analysis_jobs")
            .update({
              status: "queued",
              scheduled_at: nowIso,
              lease_expires_at: null,
              heartbeat_at: nowIso,
              updated_at: nowIso,
            })
            .eq("job_id", jobId);
          if (error) console.warn("Could not recover durable analysis job status:", error.message);
        }
      }

      const input: IncrementalInput & { jobId: string } = {
        jobId,
        projectId,
        ownerId,
        branch: String(job.branch || project.branch || project.defaultBranch || ""),
        changedFiles: Array.isArray(job.changedFiles) ? job.changedFiles.filter((value: any) => typeof value === "string") : [],
        removedFiles: Array.isArray(job.removedFiles) ? job.removedFiles.filter((value: any) => typeof value === "string") : [],
        commitSha: typeof job.commitSha === "string" && job.commitSha ? job.commitSha : undefined,
        deliveryId: job.id,
      };

      if (isSupabaseAdminConfigured()) {
        const { data, error } = await getSupabaseAdminClient().rpc("after_enqueue_analysis", {
          p_job_id: jobId,
          p_project_id: projectId,
          p_owner_id: ownerId,
          p_payload: input,
          p_scheduled_at: new Date().toISOString(),
        });
        if (error) {
          // The row may already exist from before a process restart; PGMQ retains
          // the original message and will make it visible again after its VT.
          console.warn("Could not re-enqueue recovered analysis job:", error.message);
        } else if (data?.queued === true) {
          recovered += 1;
        }
      } else if (scheduleIncrementalAnalysis(input)) {
        recovered += 1;
      }
    }
  }

  return recovered;
}
