// services/ai/types.ts — the shapes the AI workspace is built on.
//
// Two families of types live here:
//
//   • WIRE types mirror backend/internal/ai/gateway/types.go exactly. They are
//     what goes to POST /api/ai/chat and what comes back, one JSON event per line.
//   • CONVERSATION types are what the browser keeps: the transcript (append-only,
//     exactly what the model saw), plus everything the interface needs to show it.
//     A conversation is sealed in the browser before it is saved; the server only
//     ever holds ciphertext.

// ── Wire: messages ────────────────────────────────────────────────────────────

export type Role = 'user' | 'assistant'

export type BlockType =
  | 'text' | 'image' | 'document' | 'thinking' | 'redacted_thinking'
  | 'tool_use' | 'tool_result' | 'fallback'

export interface WireBlock {
  type: BlockType
  text?: string
  /** image / document: MIME type of `data`. */
  media_type?: string
  /** image / pdf document: base64. */
  data?: string
  /** document: shown to the model as the file's name. */
  title?: string
  /** thinking: the (summarised) reasoning, and the signature that lets it be sent back. */
  thinking?: string
  signature?: string
  /** tool_use */
  id?: string
  name?: string
  input?: unknown
  /** Provider bookkeeping that must travel back with the block (thought signatures, the owning provider). */
  meta?: Record<string, string>
  /** tool_result. XWork tool results may also carry one file (a PDF or an image) in media_type/data/title. */
  tool_use_id?: string
  content?: string
  is_error?: boolean
}

export interface WireMessage {
  role: Role
  content: WireBlock[]
}

export interface WireTool {
  name: string
  description: string
  input_schema: Record<string, unknown>
}

export type ChatMode = 'chat' | 'agent'

/** A dedicated agent with its own model, instructions and limits. */
export type AgentId = 'xwork'

export interface ChatRequest {
  model: string
  mode: ChatMode
  language: string
  messages: WireMessage[]
  tools?: WireTool[]
  /** Set for a dedicated agent: the server then uses the agent's own model and instructions, and ignores `model`. */
  agent?: AgentId
}

// ── Wire: events ──────────────────────────────────────────────────────────────

export type StopReason = 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal'

export interface Usage {
  input_tokens: number
  output_tokens: number
  cached_tokens?: number
}

export type StreamEvent =
  | { type: 'start'; model: string; provider: string }
  | { type: 'text'; index: number; text: string }
  | { type: 'thinking'; index: number; text: string }
  /** A finished reasoning block (or a fallback marker) to keep verbatim and send back. */
  | { type: 'block'; index: number; block: WireBlock }
  /** A tool call has begun streaming. Provisional: it is real only once `tool_use` arrives. */
  | { type: 'tool_use_start'; index: number; id: string; name: string }
  | { type: 'tool_use'; index: number; id: string; name: string; input?: unknown; invalid_json?: string; meta?: Record<string, string> }
  | { type: 'notice'; code: 'fallback' | 'refusal' | string; model?: string; message?: string }
  | { type: 'usage'; usage: Usage }
  | { type: 'ping' }
  | { type: 'done'; stop_reason: StopReason }
  | { type: 'error'; code: string; message: string; retry_after?: number }

// ── Models ────────────────────────────────────────────────────────────────────

export interface AIModel {
  /** "<provider>/<name>", the value sent back in requests. */
  id: string
  provider: string
  name: string
  label: string
  /** Who receives what is sent to this model. Shown wherever something is about to be shared. */
  vendor: string
  tools: boolean
  vision: boolean
  pdf: boolean
  /** Runs on AVIkeep's own servers: nothing reaches a third party. */
  local: boolean
  default: boolean
}

/** A dedicated agent as GET /api/ai/models describes it. */
export interface AgentInfo {
  id: string
  label: string
  /** The model name, e.g. "claude-haiku-5-5". */
  model: string
  model_label: string
  vendor: string
  available: boolean
  /**
   * Why it is not available: "not_configured" (no API key), "model_unavailable",
   * or "company_policy" (an owner has not allowed other companies' AI services).
   */
  reason?: string
}

export interface ModelsResponse {
  models: AIModel[]
  agents?: AgentInfo[]
  daily_limit: number
  used_today: number
}

// ── Conversation ──────────────────────────────────────────────────────────────

/** What a person attached to a message, for display. The content itself is in the message's blocks. */
export interface AttachmentInfo {
  name: string
  size: number
  kind: 'image' | 'pdf' | 'text' | 'office' | 'workspace' | 'file'
  /** For workspace documents: which one, so it can be opened. */
  documentId?: string
  /** For a file selected from Files (XWork): which one. Its contents are read only when needed. */
  fileId?: string
}

export interface Notice {
  code: string
  model?: string
  message?: string
}

export interface MessageMeta {
  at: string
  /** assistant: which model produced the message. */
  model?: string
  usage?: Usage
  notices?: Notice[]
  /** Reasoning text shown to the person when the provider gave no block to send back. */
  thinking?: string
  /** Seconds spent before the first visible output. */
  thoughtSeconds?: number
  stopped?: boolean
  attachments?: AttachmentInfo[]
}

export type ToolRunStatus =
  | 'running' | 'awaiting' | 'done' | 'error' | 'declined' | 'stopped'

/** A change the agent made, with what is needed to put things back. */
export interface AppliedChange {
  kind:
    | 'create' | 'edit' | 'rename' | 'move' | 'status' | 'tags' | 'folder'
    | 'files-move' | 'files-trash' | 'files-star' | 'file-rename' | 'folder-rename' | 'file-folder' | 'settings'
    /** New files (created, copied, exported). Undo moves them to the Trash. */
    | 'files-create'
    /** New content of a file that was there. Undo takes back the content from before. */
    | 'file-version'
  documentId?: string
  folderId?: string
  /** For undo of an edit: the previous body, sealed again on undo. */
  before?: unknown
  /** The document revision right after the change, so undo refuses to overwrite later edits. */
  revisionAfter?: number
  previous?: string | string[] | null
  /** Files: which ones the change touched. */
  fileIds?: string[]
  /** Files moved: where each one was before. */
  placements?: Record<string, string | null>
  /** Files starred or unstarred: the state they were set to. */
  starred?: boolean
  /** files-trash: the entries in the Trash, which undo restores. */
  entries?: string[]
  /** file-version: the number of the new content. Undo only while it is still the latest. */
  version?: number
  /** Settings: the patch that puts the previous values back. */
  settingsBefore?: Record<string, unknown>
  undone?: boolean
}

export interface ToolRun {
  id: string
  name: string
  input: unknown
  status: ToolRunStatus
  /** One line for the activity list, already in the person's language. */
  summary?: string
  /** What the model was told, kept for the details view. */
  output?: string
  startedAt: number
  finishedAt?: number
  change?: AppliedChange
}

export interface ConversationAccess {
  /** The model may see the names of Workspace documents and folders. */
  workspace: boolean
  /** Contents of every Workspace document may be shared without asking each time. */
  shareAll: boolean
  /** Workspace documents whose contents the person agreed to share in this conversation. */
  sharedDocs: string[]
  /** The model may see names, folders and sizes in Files, and storage figures. */
  files?: boolean
  /** Files whose contents the person agreed to share in this conversation. */
  sharedFiles?: string[]
  /** The model may see the app's settings (never security settings). */
  settings?: boolean
  /** XWork: the contents of any file it asks for may be shared in this conversation without asking each time. */
  shareAllFiles?: boolean
}

export interface Conversation {
  v: 1
  id: string
  title: string
  createdAt: string
  updatedAt: string
  modelId: string
  mode: ChatMode
  /** Set when the conversation is with a dedicated agent (XWork). Fixed for the whole conversation. */
  agent?: AgentId
  /** Fixed when the conversation starts: the system prompt must not change underneath it. */
  language: string
  /** Exactly what the model saw, in order. Only ever appended to. */
  transcript: WireMessage[]
  /** Parallel to transcript: meta[i] describes transcript[i]. */
  meta: MessageMeta[]
  tools: Record<string, ToolRun>
  access: ConversationAccess
}

export interface ConversationSummary {
  id: string
  title: string
  pinned: boolean
  updatedAt: string
  sizeBytes: number
  /** The title could not be decrypted (wrong key, damaged row). */
  unreadable?: boolean
  /** The last messages are only in this page: they could not be saved. */
  unsaved?: boolean
}

// ── Interactions ──────────────────────────────────────────────────────────────
// Moments where the agent must wait for the person. Each is attached to the tool
// call that needs it and resolved by a button in that call's card.

export interface DocRef {
  id: string
  title: string
  kind: string
  /** Other people have this document. */
  shared?: boolean
}

/**
 * What a change to files means for other people. A change with one of these is
 * asked about every time, whatever was approved before: a text the assistant
 * reads may try to make it hand something out, and only the person can tell.
 */
export interface ForOthers {
  /** Others can open this folder, and with it what comes into it. */
  into?: string
  /** Whoever can open this folder loses what leaves it. */
  outOf?: string
  /** It lies and stays in this folder, which others can open: they see the change. */
  within?: string
  /** Others were given the very file or folder that changes or goes. */
  given?: boolean
  /** It goes into another space: its own shares and public links end. */
  sharesEnd?: boolean
}

export type ChangePreview =
  | {
      type: 'create'; kind: string; title: string; folder: string | null; markdown?: string; rows?: string[][]; slides?: { title: string; body: string }[]
      others?: ForOthers
      /** A private document becomes a file that the server can read. */
      leavesE2EE?: boolean
    }
  | { type: 'edit-document'; doc: DocRef; changes: { label: string; before: string; after: string }[] }
  | { type: 'edit-spreadsheet'; doc: DocRef; cells: { cell: string; before: string; after: string }[] }
  | { type: 'edit-presentation'; doc: DocRef; changes: { label: string; before: string; after: string }[] }
  | { type: 'rename'; doc: DocRef; before: string; after: string }
  | { type: 'move'; doc: DocRef; before: string | null; after: string | null }
  | { type: 'status'; doc: DocRef; before: string; after: string }
  | { type: 'tags'; doc: DocRef; before: string[]; after: string[] }
  | { type: 'folder'; name: string }
  | { type: 'files-move'; target: string | null; count: number; files: { name: string; from: string | null }[]; others?: ForOthers }
  | { type: 'files-trash'; count: number; totalSize: number; days: number; files: { name: string; folder: string | null; size: number }[]; others?: ForOthers }
  | { type: 'files-star'; starred: boolean; count: number; files: { name: string }[] }
  | { type: 'file-rename'; before: string; after: string; others?: ForOthers }
  | { type: 'folder-rename'; before: string; after: string; others?: ForOthers }
  | { type: 'file-folder'; name: string; parent: string | null; others?: ForOthers }
  | { type: 'settings'; changes: { key: string; before: string; after: string }[] }
  | { type: 'files-copy'; target: string | null; count: number; files: { name: string; size: number }[]; others?: ForOthers }
  | {
      type: 'replace-original'; original: string; size: number; before: number; folder: string | null; markdown?: string; rows?: string[][]; slides?: { title: string; body: string }[]
      others?: ForOthers; leavesE2EE?: boolean
    }

export type Interaction =
  | { kind: 'workspace' }
  | { kind: 'files' }
  | { kind: 'settings' }
  | { kind: 'share'; docs: DocRef[] }
  | { kind: 'approve'; preview: ChangePreview }

export type InteractionAnswer =
  | 'allow' | 'allow_all' | 'deny'
  | 'approve' | 'approve_all' | 'decline'
  | 'stopped'
