// Documents. Every one is sealed in the browser under a key of its own; titles
// and texts are ciphertext here, and so are the keys (utils/workspace/*). The
// exception is a document its owner put into the Office editor: that one the
// server has to read, and the app says so.
import { api, writeHeaders } from './http'

export type DocumentKind = 'document' | 'spreadsheet' | 'presentation'
export type WorkspaceStatus = 'draft' | 'in_review' | 'final' | 'archived'
export type WorkspaceFolderColor = 'slate' | 'blue' | 'green' | 'amber' | 'violet' | 'rose'
export type EditMode = 'e2ee' | 'collaborative'

export interface WorkspaceDocumentWire {
  id: string
  kind: DocumentKind
  title_enc: string
  starred: boolean
  size_bytes: number
  folder_id?: string | null
  status: WorkspaceStatus
  tags_enc?: string | null
  opened_at?: string | null
  created_at: string
  updated_at: string
  /** When the content key was changed last. */
  key_rotated_at?: string | null
  edit_mode: EditMode
  share_count: number
}
export interface WorkspaceFolderWire { id: string; name_enc: string; color: WorkspaceFolderColor; created_at: string }

export type WorkspaceActivityAction =
  | 'created' | 'edited' | 'renamed' | 'moved' | 'starred' | 'unstarred' | 'status_changed' | 'restored' | 'deleted' | 'imported'
  | 'converted' | 'returned' | 'shared' | 'unshared'
export interface WorkspaceActivityWire {
  id: number
  document_id?: string | null
  kind?: DocumentKind | null
  action: WorkspaceActivityAction
  created_at: string
}
export interface WorkspaceVersionWire { id: number; revision: number; size_bytes: number; created_at: string }
/** A document's content key, wrapped under its owner's workspace key. */
export interface WorkspaceKeyWire { document_id: string; epoch: number; alg: number; wrapped_cek: string }

/** The document's key sealed for one person, and signed (utils/workspace/grant.ts). */
export interface SealedForPerson { role: number; ephemeral_pub: string; wrapped_cek: string; signature: string }

/** A line in the owner's list of who has access. */
export interface GrantRecipientWire {
  recipient_id: string
  recipient_email: string
  recipient_name: string
  role: number
  epoch: number
  accepted_at?: string | null
  created_at: string
}
export interface GrantWire {
  document_id: string
  epoch: number
  principal_type: number
  role: number
  alg: number
  recipient_id: string
  /** Oneself, when the document came through an invitation link. */
  sender_id: string
  ephemeral_pub: string
  wrapped_cek: string
  signature: string
  accepted_at?: string | null
  created_at: string
}
export interface SharedDocumentWire {
  grant: GrantWire
  kind: DocumentKind
  title_enc: string
  size_bytes: number
  updated_at: string
  owner_id: string
  owner_email: string
  owner_name: string
  sender_public_kem: string
  sender_public_sig: string
  edit_mode: EditMode
}

export type AccessEventKind = 'shared' | 'role_changed' | 'revoked' | 'accepted' | 'invited' | 'invite_claimed' | 'invite_revoked' | 'key_rotated'
export interface AccessEventWire {
  id: number
  event: AccessEventKind
  actor_id?: string | null
  subject_id?: string | null
  /** As it was then: also readable when the account is gone. */
  subject_label?: string | null
  role?: number | null
  epoch?: number | null
  created_at: string
}

/** The Office copy as it is now. unsaved: somebody typed after the last save. */
export interface OfficeState { key: string; revision: number; format: string; size_bytes: number; unsaved: boolean }
/** What the page hands to the Office editor. The editor believes only the
 *  signed `token`. */
export interface CollabSessionWire {
  config: Record<string, unknown>
  token: string
  api_path: string
  can_write: boolean
  /** The owner's storage is full: it opens for reading. */
  storage_full: boolean
  is_owner: boolean
  revision: number
  /** docx, xlsx, csv or pptx. */
  format: string
  document_id: string
}

const doc = (id: string) => `/workspace/documents/${id}`

export const workspaceApi = {
  list: () => api.get<{ documents: WorkspaceDocumentWire[]; folders: WorkspaceFolderWire[] }>('/workspace/documents'),
  /** The id comes from the browser: what is sealed is bound to it. */
  create: (data: { id: string; kind: string; title_enc: string; content: string; wrapped_cek: string; folder_id?: string | null; imported?: boolean }) =>
    api.post<WorkspaceDocumentWire>('/workspace/documents', data),
  getContent: (id: string, signal?: AbortSignal) => api.get<{ content: string; revision: number }>(`${doc(id)}/content`, { signal }),
  /** `revision` is that of the text it was made from: when somebody else saved
   *  meanwhile the answer is REVISION_CONFLICT and nothing is overwritten.
   *  `restored`: an earlier version is put back. */
  saveContent: (id: string, content: string, revision: number, restored = false) =>
    api.put<{ revision: number }>(`${doc(id)}/content`, { content, revision, restored }),
  rename: (id: string, title_enc: string) => api.put<void>(doc(id), { title_enc }),
  toggleStar: (id: string, starred: boolean) => api.patch<void>(`${doc(id)}/star`, { starred }),
  /** Without set_folder the folder stays as it is: a null means "no folder". */
  updateMeta: (id: string, data: { set_folder?: boolean; folder_id?: string | null; status?: WorkspaceStatus; tags_enc?: string }) =>
    api.patch<void>(`${doc(id)}/meta`, data),
  remove: (id: string) => api.delete<void>(doc(id)),

  createFolder: (id: string, name_enc: string, color: WorkspaceFolderColor) => api.post<WorkspaceFolderWire>('/workspace/folders', { id, name_enc, color }),
  updateFolder: (id: string, name_enc: string, color: WorkspaceFolderColor) => api.put<void>(`/workspace/folders/${id}`, { name_enc, color }),
  deleteFolder: (id: string) => api.delete<void>(`/workspace/folders/${id}`),

  activity: (limit = 30) => api.get<{ activity: WorkspaceActivityWire[] }>('/workspace/activity', { params: { limit } }),
  versions: (id: string) => api.get<{ versions: WorkspaceVersionWire[] }>(`${doc(id)}/versions`),
  versionContent: (id: string, version: number) => api.get<{ content: string }>(`${doc(id)}/versions/${version}`),
  keys: () => api.get<{ keys: WorkspaceKeyWire[] }>('/workspace/keys'),

  // ── Sharing ───────────────────────────────────────────────────────────────
  createGrant: (id: string, data: { recipient_id: string; epoch: number } & SealedForPerson) => api.post<void>(`${doc(id)}/grants`, data),
  listGrants: (id: string) => api.get<{ grants: GrantRecipientWire[] }>(`${doc(id)}/grants`),
  /** The role is inside what is sealed and signed: changing it means sealing
   *  the key once more. */
  replaceGrant: (id: string, person: string, data: { epoch: number } & SealedForPerson) => api.put<void>(`${doc(id)}/grants/${person}`, data),
  revokeGrant: (id: string, person: string) => api.delete<void>(`${doc(id)}/grants/${person}`),
  /** The document under a new key, sealed for whoever stays: all of it or
   *  nothing. `revision` is that of the text in `content`. */
  rotate: (id: string, data: {
    epoch: number; revision: number; wrapped_cek: string; title_enc: string; content: string
    grants: ({ recipient_id: string } & SealedForPerson)[]
  }, signal?: AbortSignal) => api.post<{ revision: number; epoch: number }>(`${doc(id)}/rotate`, data, { signal }),
  listShared: () => api.get<{ shared: SharedDocumentWire[] }>('/workspace/shared'),
  acceptShared: (id: string) => api.post<void>(`/workspace/shared/${id}/accept`),
  history: (id: string, limit = 60) => api.get<{ events: AccessEventWire[] }>(`${doc(id)}/history`, { params: { limit } }),

  // For an address without an account. What opens the invitation is in the
  // link, behind the #, and never in a request.
  createInvitation: (id: string, data: { id: string; email: string; epoch: number; recipient_pub: string } & SealedForPerson) =>
    api.post<{ id: string; expires_at: string }>(`${doc(id)}/invitations`, data),
  listInvitations: (id: string) => api.get<{ invitations: InvitationWire[] }>(`${doc(id)}/invitations`),
  revokeInvitation: (id: string, invitation: string) => api.delete<void>(`${doc(id)}/invitations/${invitation}`),

  // ── The Office editor ─────────────────────────────────────────────────────
  officeState: (id: string) => api.get<OfficeState>(`${doc(id)}/collab`),
  /** The owner hands over the Office file made in the browser from the text at
   *  `revision`; from then on the server can read the document. */
  convertToCollaborative: (id: string, file: Blob, format: string, revision: number) =>
    api.post<void>(`${doc(id)}/collab/convert`, file, { params: { format, revision }, headers: { 'Content-Type': 'application/octet-stream' } }),
  collabSession: (id: string, language: string) => api.post<CollabSessionWire>(`${doc(id)}/collab/session`, { language }),
  /** The editor closed. Also while the page itself is closing. */
  leaveOffice: (id: string) => {
    void fetch(`/api${doc(id)}/collab/session`, { method: 'DELETE', headers: writeHeaders(), keepalive: true }).catch(() => {})
  },
  /** Takes the document out of everybody's editor and waits for the last save.
   *  complete: nothing is missing in what is stored. */
  closeOffice: (id: string, lose_open_edits = false) =>
    api.post<{ complete: boolean; revision: number; format: string }>(`${doc(id)}/collab/close`, { lose_open_edits }),
  officeContent: async (id: string) => {
    const res = await api.get<ArrayBuffer>(`${doc(id)}/collab/content`, { responseType: 'arraybuffer' })
    return { data: res.data, revision: Number(res.headers['x-document-revision']) }
  },
  /** Back to end-to-end encryption: the text, sealed again in the browser, takes
   *  the place of the copy the server could read. */
  returnToE2EE: (id: string, data: { content: string; revision: number; lose_open_edits?: boolean }) =>
    api.post<{ revision: number }>(`${doc(id)}/collab/return`, data),
}

// ── Invitation links ────────────────────────────────────────────────────────

export interface InvitationWire {
  id: string
  email: string
  role: number
  epoch: number
  expires_at: string
  claimed_at?: string | null
  revoked_at?: string | null
  created_at: string
}
export interface InvitationPreviewWire {
  id: string
  inviter_name: string
  kind: DocumentKind
  role: number
  email: string
  expires_at: string
  status: 'usable' | 'expired' | 'claimed' | 'revoked'
}
export interface InvitationMaterialWire {
  id: string
  document_id: string
  epoch: number
  role: number
  alg: number
  inviter_id: string
  email: string
  recipient_pub: string
  ephemeral_pub: string
  wrapped_cek: string
  signature: string
  expires_at: string
  inviter_public_sig: string
  inviter_public_kem: string
  inviter_name: string
  inviter_email: string
}

export const invitationApi = {
  /** For anybody with the link: they may have no account yet. */
  preview: (id: string) => api.get<InvitationPreviewWire>(`/invitations/${id}`),
  material: (id: string) => api.get<InvitationMaterialWire>(`/invitations/${id}/material`),
  /** Hands back the document's key, sealed and signed again for oneself. */
  claim: (id: string, data: { ephemeral_pub: string; wrapped_cek: string; signature: string }) =>
    api.post<{ document_id: string }>(`/invitations/${id}/claim`, data),
}

// ── Keys for sharing ────────────────────────────────────────────────────────

export interface IdentityKeysWire { alg: number; public_kem: string; public_sig: string; wrapped_private: string; created_at: string }
export interface PublicIdentityWire { user_id: string; email: string; full_name: string; alg: number; public_kem: string; public_sig: string }

export const identityApi = {
  get: () => api.get<IdentityKeysWire>('/identity/keys'),
  /** Answers with the keys that count, also when another tab was faster. */
  create: (data: { public_kem: string; public_sig: string; wrapped_private: string }) => api.post<IdentityKeysWire>('/identity/keys', data),
  lookupByAccountId: (account_id: string) => api.get<PublicIdentityWire>('/identity/lookup', { params: { account_id } }),
  // The keys one saw of somebody else, sealed so that the server can neither
  // read nor swap them.
  pins: () => api.get<{ pins: { person_id: string; pinned_enc: string }[] }>('/identity/pins'),
  putPin: (person: string, pinned_enc: string) => api.put<void>(`/identity/pins/${person}`, { pinned_enc }),
}
