export type ThemeMode = "light" | "dark" | "system";

export interface UserPreferences {
  theme: ThemeMode;
  notifications: boolean;
  autoAnalysis: boolean;
  weeklySummary: boolean;
  experimentalFeatures: boolean;
  accentColor?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  username: string;
  photoURL?: string;
  bio?: string;
  createdAt: string;
  updatedAt?: string;
  preferences: UserPreferences;
}

export type WatchTargetType = "repository" | "branch" | "file" | "component" | "dependency" | "node";

export interface WatchTarget {
  id: string;
  projectId: string;
  ownerId: string;
  type: WatchTargetType;
  target: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectNotification {
  id: string;
  projectId: string;
  ownerId: string;
  type: string;
  title: string;
  body: string;
  repository: string;
  createdAt: string;
  read: boolean;
  readAt?: string;
  evidence?: Record<string, any>;
}

export type VulnerabilitySeverity = "critical" | "high" | "medium" | "low" | "unknown";

export interface DependencyVulnerabilityFinding {
  dependencyId: string;
  dependencyName: string;
  ecosystem: "rust" | "java";
  version: string;
  scope: string;
  manifestPath: string;
  advisoryId: string;
  aliases: string[];
  summary: string;
  details?: string;
  severity: VulnerabilitySeverity;
  publishedAt?: string;
  modifiedAt?: string;
  fixedVersions: string[];
  url: string;
  references: string[];
}

export interface VulnerabilityScanReport {
  provider: "OSV.dev";
  scannedAt: string;
  dependencyFingerprint: string;
  totalDependencies: number;
  scannedDependencies: number;
  scannedVersions: number;
  skippedDependencies: number;
  truncated: boolean;
  scannedDependencyIds?: string[];
  stale?: boolean;
  branch?: string;
  skipped: Array<{ dependencyId: string; dependencyName: string; reason: string }>;
  findings: DependencyVulnerabilityFinding[];
}

export type VulnerabilityHistoryStatus = "new" | "reintroduced" | "resolved" | "removed" | "unverified";

export interface VulnerabilityHistoryEvent {
  id: string;
  key: string;
  status: VulnerabilityHistoryStatus;
  dependencyId: string;
  dependencyName: string;
  version: string;
  advisoryId: string;
  severity: VulnerabilitySeverity;
  summary: string;
  url: string;
  fixedVersions: string[];
  observedAt: string;
}

export interface VulnerabilityHistorySnapshot {
  id: string;
  scannedAt: string;
  branch?: string;
  dependencyFingerprint: string;
  totalDependencies: number;
  scannedDependencies: number;
  skippedDependencies: number;
  findingCount: number;
  activeFindingCount: number;
  newCount: number;
  reintroducedCount: number;
  resolvedCount: number;
  removedCount: number;
  unverifiedCount: number;
}

export interface VulnerabilityScanHistory {
  updatedAt: string;
  snapshots: VulnerabilityHistorySnapshot[];
  events: VulnerabilityHistoryEvent[];
  activeFindings: DependencyVulnerabilityFinding[];
}

export interface Project {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  repository: string;
  branch: string;
  framework: string;
  language: string;
  createdAt: string;
  updatedAt: string;
  githubConnected?: boolean;
  defaultBranch?: string;
  stars?: number;
  openIssues?: number;
  linesOfCode?: number;
  languages?: Record<string, number>;
  totalCommits?: number;
  activeContributors?: number;
  fileCount?: number;
  telemetryConnected?: boolean;
  telemetryProvider?: string;
  graphNodes?: GraphNode[];
  graphEdges?: GraphEdge[];
  events?: ProjectEvent[];
  insights?: ProjectInsight[];
  experiments?: ProjectExperiment[];
  memoryEntries?: SoftwareMemoryEntry[];
  watchTargets?: WatchTarget[];
  notifications?: ProjectNotification[];
  analysisJobs?: AnalysisJob[];
  webhookConfigured?: boolean;
  analysisStatus?: "pending" | "completed" | "failed";
  analysisError?: string;
  vulnerabilityScan?: VulnerabilityScanReport | null;
  vulnerabilityHistory?: VulnerabilityScanHistory | null;
}

export interface ProjectEvent {
  id: string;
  projectId: string;
  event: string;
  actor: string;
  timestamp: string;
  affectedComponents: string[];
  reason: string;
  metadata?: Record<string, any>;
}

export type InsightCategory =
  | "Bug risk"
  | "Security"
  | "Performance"
  | "UX"
  | "Cost"
  | "Dependency"
  | "Architecture"
  | "Opportunity";

export type SeverityLevel = "low" | "medium" | "high" | "critical";
export type ConfidenceLevel = "low" | "medium" | "high";

export interface ProjectInsight {
  id: string;
  projectId: string;
  title: string;
  description: string;
  category: InsightCategory;
  evidence: string;
  impact: SeverityLevel;
  confidence: ConfidenceLevel;
  affectedComponents: string[];
  affectedFiles?: string[];
  suggestedAction: string;
  createdAt: string;
}

export type ExperimentStatus = "draft" | "running" | "completed" | "cancelled";

export interface ProjectExperiment {
  id: string;
  projectId: string;
  title: string;
  hypothesis: string;
  control: string;
  variant: string;
  metric: string;
  expectedResult: string;
  risk: string;
  duration: string;
  status: ExperimentStatus;
  createdAt: string;
  updatedAt?: string;
}

export type NodeType =
  | "page"
  | "component"
  | "function"
  | "api"
  | "database"
  | "dependency"
  | "user"
  | "config"
  | "experiment"
  | "repository"
  | "directory"
  | "file"
  | "class"
  | "service";

export interface GraphNode {
  id: string;
  label: string;
  type: NodeType;
  category: string;
  status: "healthy" | "warning" | "updated" | "monitored" | "running";
  changesCount: number;
  filePath?: string;
  symbol?: string;
  line?: number;
  dependency?: string;
  endpoint?: string;
  configKey?: string;
  description?: string;
  lastModified?: string;
  securityFindingCount?: number;
  securityHighestSeverity?: VulnerabilitySeverity;
  securityFindings?: Array<{
    advisoryId: string;
    version: string;
    severity: VulnerabilitySeverity;
    summary: string;
    url: string;
    fixedVersions: string[];
  }>;
  securityLastScannedAt?: string;
  securityVerificationStatus?: "verified" | "unverified";
}

export interface GraphEdge {
  from: string;
  to: string;
  label?: string;
  evidence?: string;
}

export interface WhyAnalysisResult {
  entityName: string;
  summary: string;
  whyExists: {
    status: "KNOWN" | "INFERRED" | "UNKNOWN";
    explanation: string;
  };
  createdContext: {
    status: "KNOWN" | "INFERRED" | "UNKNOWN";
    explanation: string;
  };
  problemSolved: {
    status: "KNOWN" | "INFERRED" | "UNKNOWN";
    explanation: string;
  };
  dependencies: {
    status: "KNOWN" | "INFERRED" | "UNKNOWN";
    dependsOn: string[];
    dependedOnBy: string[];
  };
  removalRisks: {
    status: "KNOWN" | "INFERRED" | "UNKNOWN";
    riskLevel: SeverityLevel;
    details: string[];
  };
  recommendation?: string;
}

export interface AskAfterResult {
  answer: string;
  citedEvidence: string[];
  suggestedInvestigation: string[];
  confidence: ConfidenceLevel;
}


export type KnowledgeStatus = "KNOWN" | "INFERRED" | "UNKNOWN";
export type MemoryEntryType =
  | "commit"
  | "pull_request"
  | "issue"
  | "release"
  | "decision"
  | "dependency"
  | "insight";

export interface SoftwareMemoryEntry {
  id: string;
  projectId: string;
  type: MemoryEntryType;
  title: string;
  summary: string;
  status: KnowledgeStatus;
  evidence: string[];
  source?: {
    kind: string;
    id?: string;
    url?: string;
  };
  relatedFiles?: string[];
  relatedNodes?: string[];
  author?: string;
  createdAt: string;
  observedAt?: string;
}



export type AnalysisJobStatus = "queued" | "fetching" | "analyzing" | "building_graph" | "generating_insights" | "completed" | "failed";
export type AnalysisJobMode = "full" | "incremental";

export interface AnalysisJob {
  id: string;
  projectId: string;
  ownerId: string;
  mode: AnalysisJobMode;
  status: AnalysisJobStatus;
  branch?: string;
  commitSha?: string;
  changedFiles?: string[];
  removedFiles?: string[];
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
  error?: string;
  summary?: string;
}

export interface ChangeAnalysisResult {
  subject: {
    type: "commit" | "pull_request" | "file";
    id: string;
    title: string;
  };
  changes: Array<{
    path: string;
    status?: string;
    additions?: number;
    deletions?: number;
    patch?: string;
  }>;
  affectedNodes: Array<{
    id: string;
    label: string;
    filePath?: string;
    relationship?: string;
  }>;
  dependencies: Array<{
    from: string;
    to: string;
    evidence?: string;
  }>;
  historicalEvidence: string[];
  potentialImpact: string[];
  confidence: ConfidenceLevel;
  unknowns: string[];
}