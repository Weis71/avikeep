// services/backup/ports.ts — what the backup engine needs from the outside
// world, as interfaces. The store wires them to the real API, the folder on
// disk and IndexedDB; the tests wire them to memory.

import type { BackupPackWire, BackupSnapshotWire } from './types'

/** The server side of one plan (api/backups.ts, with pacing). */
export interface BackupPort {
  putPack(packId: string, kind: 'data' | 'manifest', bytes: Uint8Array, signal?: AbortSignal): Promise<void>
  getPack(packId: string, signal?: AbortSignal): Promise<Uint8Array>
  listPacks(): Promise<BackupPackWire[]>
  discardPacks(ids: string[]): Promise<number>
  commitSnapshot(body: { id: string; manifest_pack_id: string; pack_ids: string[]; summary_enc: string }): Promise<BackupSnapshotWire>
  deleteSnapshots(ids: string[]): Promise<{ deleted: string[]; locked: { id: string; locked_until: string }[]; freed_bytes: number }>
  updateSnapshot(id: string, body: { pinned?: boolean; lock_days?: number }): Promise<BackupSnapshotWire>
}

/** The commit named packs the server does not have (removed since, or never stored). */
export class PacksMissingError extends Error {
  constructor(readonly missing: string[]) {
    super(`${missing.length} pack(s) are missing on the server`)
    this.name = 'PacksMissingError'
  }
}

export class QuotaExceededError extends Error {
  constructor() {
    super('Your storage is full')
    this.name = 'QuotaExceededError'
  }
}

/** One file in the folder being backed up. */
export interface SourceFile {
  path: string
  size: number
  mtime: number
  /** A fresh snapshot of the file to read from. */
  open(): Promise<Blob & { lastModified?: number }>
}

export interface ScanResult {
  files: SourceFile[]
  dirs: string[]
  /** Entries that could not be listed, or were left out for a reason the person should see. */
  skipped: { path: string; reason: string }[]
}

export interface ScanOptions {
  exclude: (path: string, isDir: boolean) => boolean
  /** Files larger than this many bytes are left out (0 = no limit). */
  maxFileBytes: number
  signal?: AbortSignal
  onCount?: (files: number) => void
}

/** A folder to back up. */
export interface Source {
  name: string
  scan(opts: ScanOptions): Promise<ScanResult>
}

/**
 * Where a run remembers what it already uploaded, so a run that is stopped or
 * cut off (closed tab, lost network) can carry on later without uploading the
 * same data again. Entries: [chunk id, pack id, offset, length].
 */
export type JournalEntry = [string, string, number, number]

export interface JournalPort {
  load(planId: string): Promise<JournalEntry[]>
  append(planId: string, entries: JournalEntry[]): Promise<void>
  clear(planId: string): Promise<void>
}

export const memoryJournal = (): JournalPort => {
  const data = new Map<string, JournalEntry[]>()
  return {
    async load(planId) { return (data.get(planId) ?? []).slice() },
    async append(planId, entries) { data.set(planId, [...(data.get(planId) ?? []), ...entries]) },
    async clear(planId) { data.delete(planId) },
  }
}
