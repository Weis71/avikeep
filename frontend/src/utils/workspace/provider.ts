// workspace/provider.ts — the editor-provider seam.
//
// WHY THIS EXISTS
// ───────────────
// AVIkeep Workspace has to satisfy two requirements that are in genuine
// tension:
//
//   1. Documents stay end-to-end encrypted, exactly like Files and the Vault.
//      The server must never see plaintext.
//   2. We should not reinvent a word processor, and should be able to adopt a
//      professional engine (ONLYOFFICE or equivalent) later.
//
// Those cannot both hold for the SAME document at the same time. ONLYOFFICE's
// Document Server works by fetching the file by URL, reading the plaintext
// bytes, and POSTing changes back to a callback — real-time collaboration,
// comments and version history all live server-side on plaintext. There is no
// E2EE mode for it.
//
// So the architecture does not choose once and hard-code it. A provider owns
// the whole "how is this document actually edited" question, and declares its
// own capabilities and privacy posture. The Workspace shell — library, create
// flows, titles, sharing, autosave orchestration, keyboard handling — is
// written against this interface and knows nothing about any specific engine.
//
// `localProvider` is the private editor: it runs in the browser, and a document
// leaves it only encrypted under a key of its own. Documents a person switched
// to the Office editor are opened by components/workspace/editors/OfficeEditor
// instead; the server can read those, and the page says so.

/** The three document kinds Workspace ships. Mirrors the SQL CHECK constraint. */
export type WorkspaceKind = 'document' | 'spreadsheet' | 'presentation'

/**
 * What a provider can actually do. The shell reads these to decide what
 * chrome to render — a provider without `versionHistory` simply doesn't get a
 * history button, rather than getting one that fails.
 */
export interface ProviderCapabilities {
  /** Multiple people editing the same document simultaneously. */
  realtime: boolean
  /** Anchored comment threads. */
  comments: boolean
  /** Named/restorable past revisions beyond the monotonic counter. */
  versionHistory: boolean
  /** In-editor AI assistance. */
  aiAssist: boolean
  /**
   * Import/export fidelity against the Office formats. 'basic' round-trips
   * structure and text; 'full' preserves layout, styles and embedded objects.
   */
  fidelity: 'basic' | 'full'
  /**
   * The honest privacy posture, surfaced in the UI — never silently downgraded.
   *   'e2ee'           server stores ciphertext only; it cannot read the document.
   *   'server-visible' a server-side engine processes plaintext.
   */
  privacy: 'e2ee' | 'server-visible'
}

/** A document body as the provider understands it. Shape is provider-owned. */
export interface DocumentModel {
  /** Bumped when a provider changes its serialization; enables migration. */
  schema: number
  kind: WorkspaceKind
  [key: string]: unknown
}

/**
 * Everything a provider needs to edit one document. `onDirty` is how the
 * editor tells the shell "there are unsaved changes" — the shell owns
 * debouncing, encryption and the network call, so no provider has to
 * reimplement autosave (or be trusted with the account key).
 */
export interface EditorSession {
  documentId: string
  kind: WorkspaceKind
  model: DocumentModel
  readOnly: boolean
  onDirty: (model: DocumentModel) => void
}

export interface WorkspaceEditorProvider {
  id: string
  /** Human-readable, shown in document info. */
  label: string
  capabilities: ProviderCapabilities
  /** Kinds this provider can open. */
  supports: readonly WorkspaceKind[]
  /** A blank starting model for a newly created document. */
  createEmptyModel(kind: WorkspaceKind): DocumentModel
  /**
   * Accepts a stored model and returns one this provider can render — the
   * upgrade path when a schema version changes, and the safety net when a
   * body was written by a different provider.
   */
  normalizeModel(kind: WorkspaceKind, model: unknown): DocumentModel
}

/**
 * Chooses the provider for a document. Today there is exactly one, so this is
 * a constant function — but every call site goes through it, which is what
 * makes adding a second provider a one-file change instead of a hunt through
 * the UI. A per-document or per-account preference would be read here.
 */
export function selectProvider(
  providers: readonly WorkspaceEditorProvider[],
  kind: WorkspaceKind,
): WorkspaceEditorProvider {
  const match = providers.find((p) => p.supports.includes(kind))
  if (!match) throw new Error(`No workspace provider supports "${kind}"`)
  return match
}
