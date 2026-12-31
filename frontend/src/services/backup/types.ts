// services/backup/types.ts — the shapes AVIkeep Backup works with.
//
// A PLAN is "back up this folder on this device, on this schedule, keep this
// much history". A RUN reads the folder, uploads what changed and records a
// SNAPSHOT: the state of the folder at that moment. A snapshot is described by
// its MANIFEST (every file, its size and date, and which chunks make it up),
// which is encrypted like everything else and stored as a pack of its own.
//
// Everything here is sealed in the browser before it is sent: the server only
// ever sees the encrypted forms (see api/backups.ts).

export type ScheduleKind = 'manual' | 'hourly' | 'daily' | 'weekly'

export interface Schedule {
  kind: ScheduleKind
  /** hourly: run every N hours. */
  everyHours?: number
  /** daily / weekly: local time of day, "HH:MM". */
  time?: string
  /** weekly: days of the week, 0 = Sunday … 6 = Saturday. */
  days?: number[]
}

export type RetentionKind = 'smart' | 'count' | 'days' | 'forever'

export interface Retention {
  kind: RetentionKind
  /** count: keep the newest N snapshots. */
  count?: number
  /** days: keep every snapshot from the last N days. */
  days?: number
}

/** How readily the ransomware guard stops a run. */
export type GuardLevel = 'standard' | 'strict' | 'off'

export interface PlanConfig {
  v: 1
  name: string
  /** The folder's own name, for display. The device keeps the actual handle. */
  folderName: string
  /** The device (browser profile) that holds the folder. */
  deviceId: string
  deviceLabel: string
  schedule: Schedule
  paused: boolean
  retention: Retention
  guard: GuardLevel
  /** Test-restore a sample of files after every run. */
  verifyAfterRun: boolean
  /** Skip system and temporary files (Thumbs.db, ~$ lock files, caches …). */
  skipSystemFiles: boolean
  /** Extra exclusion patterns (globs). */
  excludes: string[]
  /** Files larger than this are left out; 0 = no limit. */
  maxFileMB: number
  createdAt: string
}

export type RunTrigger = 'manual' | 'schedule' | 'catchup'
export type RunStatus = 'success' | 'failed' | 'stopped' | 'discarded'

export interface GuardFinding {
  kind: 'encrypted' | 'note' | 'extension' | 'deleted' | 'changed'
  count: number
  /** Up to a few example paths, to show the person what was seen. */
  examples: string[]
}

export interface GuardReport {
  tripped: boolean
  level: GuardLevel
  findings: GuardFinding[]
  /** What the run compared against. */
  previousFiles: number
  added: number
  changed: number
  removed: number
}

export interface VerifyResult {
  at: string
  snapshotId: string
  scope: 'sample' | 'full'
  files: number
  bytes: number
  chunks: number
  failures: { path: string; reason: string }[]
}

export interface RunRecord {
  id: string
  trigger: RunTrigger
  status: RunStatus
  startedAt: string
  finishedAt: string
  snapshotId?: string
  files?: number
  bytes?: number
  added?: number
  changed?: number
  removed?: number
  unchanged?: number
  uploadedBytes?: number
  skipped?: number
  /** A few of the files that were left out, and why. */
  skippedList?: { path: string; reason: string }[]
  /** Uploads already done by an earlier, interrupted run that this one reused. */
  resumedChunks?: number
  error?: string
  /** Something after the save did not finish (clean-up or verification); the backup itself is fine. */
  warning?: string
  /** Present when the guard stopped the run (status discarded) or was overridden. */
  guard?: GuardReport
  verify?: VerifyResult
  pruned?: number
  freedBytes?: number
}

export interface PlanState {
  v: 1
  /** Newest first, at most RUN_HISTORY. */
  runs: RunRecord[]
  lastVerify?: VerifyResult
}

export const RUN_HISTORY = 60

export interface SnapshotSummary {
  v: 1
  files: number
  dirs: number
  bytes: number
  added: number
  changed: number
  removed: number
  unchanged: number
  uploadedBytes: number
  skipped: number
  durationMs: number
  trigger: RunTrigger
  deviceLabel: string
  /** Set when the guard raised an alarm and the person chose to keep the run. */
  guardOverride?: GuardReport
}

/**
 * Where one chunk of a file lives: [index into manifest.packs, byte offset in
 * the pack, length of the encrypted chunk, chunk id].
 */
export type ChunkRef = [number, number, number, string]

export interface ManifestFile {
  /** Path inside the backed-up folder, "/"-separated. */
  p: string
  /** Size in bytes. */
  s: number
  /** Last modified, ms since epoch. */
  m: number
  /** The chunks, in order. */
  c: ChunkRef[]
  /** What the content looked like (guard baseline; see guard.ts › sniff). */
  g?: string
  /** True when this file could not be read during the run and its previous version was kept. */
  k?: 1
}

export interface Manifest {
  v: 1
  planId: string
  snapshotId: string
  createdAt: string
  folderName: string
  packs: string[]
  dirs: string[]
  files: ManifestFile[]
}

/** Live progress of a run, for the screen. */
export type RunPhase = 'preparing' | 'scanning' | 'uploading' | 'guard' | 'saving' | 'cleaning' | 'verifying'

export interface RunProgress {
  phase: RunPhase
  scanned: number
  filesTotal: number
  filesDone: number
  bytesTotal: number
  bytesDone: number
  uploadedBytes: number
  currentPath: string
  waitingMs: number
}

// ── Wire shapes (api/backups.ts) ────────────────────────────────────────────────

export interface BackupPlanWire {
  id: string
  key_enc: string
  config_enc: string
  state_enc: string | null
  lock_days: number
  revision: number
  last_snapshot_at: string | null
  created_at: string
  updated_at: string
  snapshot_count: number
  locked_count: number
  locked_until: string | null
  stored_bytes: number
  pending_bytes: number
}

export interface BackupSnapshotWire {
  id: string
  manifest_pack_id: string
  summary_enc: string
  stored_bytes: number
  pack_count: number
  pinned: boolean
  locked_until: string | null
  created_at: string
}

export interface BackupPackWire {
  id: string
  kind: 'data' | 'manifest'
  size_bytes: number
  sha256: string
  committed: boolean
  created_at: string
}
