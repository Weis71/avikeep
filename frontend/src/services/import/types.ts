// Importing: a *source* (a folder of this computer, a ZIP file) lists what it
// holds and opens one thing after the other. The *plan* says which files go where
// and what stays out. The *engine* does it, and the *store* keeps the one import
// under way for the screen.
import type { Refusal } from '../../utils/refusal'
import type { Streamed } from '../uploads'

/** Why something will not be imported. */
export type SkipReason =
  | 'too-large'    // larger than the server takes
  | 'encrypted'    // an entry of a ZIP file with a password
  | 'unsafe-path'  // an entry that tries to climb out of its folder (../)
  | 'system'       // what an operating system leaves lying about (.DS_Store, Thumbs.db)
  | 'unsupported'  // packed in a way that cannot be unpacked here
  | 'exists'       // already there, with the same name and size

export interface SourceEntry {
  /** Unique within the source, which finds the thing again by it. */
  id: string
  /** The folders above it. */
  path: string[]
  name: string
  kind: 'file' | 'folder'
  /** Of a file, in bytes. */
  size: number
  /** The source knows already that this cannot be imported. */
  skip?: SkipReason
}

export interface ImportSource {
  readonly id: 'folder' | 'zip'
  /** A file's content, exactly `entry.size` bytes of it. */
  open(entry: SourceEntry, signal: AbortSignal): Promise<Blob | Streamed>
}

export interface ScannedSource {
  source: ImportSource
  entries: SourceEntry[]
  /** What the folder or the ZIP file is called; null for several things dropped
   *  together. */
  label: string | null
}

export interface PlannedFile {
  entry: SourceEntry
  /** The folders below the one the import goes into. */
  path: string[]
  /** What it will be called there. */
  name: string
}

export interface SkippedItem { entry: SourceEntry; reason: SkipReason }

export interface ImportPlan {
  files: PlannedFile[]
  /** All of them, each after the one it lies in. */
  folders: string[][]
  skipped: SkippedItem[]
  totalBytes: number
}

export type StopReason = 'done' | 'cancelled' | 'quota' | 'error'

export interface FileFailure { file: PlannedFile; why: Refusal }

export interface ImportSummary {
  stopped: StopReason
  /** Why it stopped before the end. */
  why: Refusal | null
  imported: number
  importedBytes: number
  failures: FileFailure[]
  skipped: SkippedItem[]
  /** Planned and not there: what failed and what was never started. */
  rest: PlannedFile[]
  /** Folders that were not made yet. */
  restFolders: string[][]
  /** The new folder everything went into. */
  rootFolder: { id: string; name: string } | null
}

export type ImportEvent =
  | { type: 'root' } // the new folder is there
  | { type: 'file-start'; index: number; name: string; size: number }
  | { type: 'file-progress'; index: number; loadedBytes: number }
  | { type: 'file-done'; index: number; size: number }
  | { type: 'file-fail'; index: number; size: number }
  | { type: 'file-skip'; index: number; size: number }
