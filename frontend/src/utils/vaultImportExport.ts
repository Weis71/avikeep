// vaultImportExport.ts — bring-your-own-backup for the Password Vault.
//
// Both directions are dependency-free (no npm CSV/zip libraries), consistent
// with the other hand-rolled vault utils (vaultCrypto.ts, passwordGen.ts,
// totp.ts). Everything here operates on already-decrypted data in memory —
// import re-encrypts each item exactly like a normal save; export never
// leaves the browser except as a file the user explicitly downloads.

import type { VaultItemType, VaultPayload, DecryptedItem, DecryptedFolder } from '../components/VaultDashboard'

// ─── CSV parsing (RFC4180-ish) ──────────────────────────────────────────────

/** Parses CSV text into rows of string cells. Handles quoted fields, embedded
 * commas/newlines, doubled `""` escapes, and both CRLF and LF line endings. */
export function parseCSV(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let i = 0
  const n = text.length

  const pushField = () => { row.push(field); field = '' }
  const pushRow = () => { pushField(); rows.push(row); row = [] }

  while (i < n) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue }
        inQuotes = false; i++; continue
      }
      field += c; i++; continue
    }
    if (c === '"') { inQuotes = true; i++; continue }
    if (c === ',') { pushField(); i++; continue }
    if (c === '\r') { i++; continue }
    if (c === '\n') { pushRow(); i++; continue }
    field += c; i++
  }
  // Final field/row, if the file doesn't end on a newline.
  if (field.length > 0 || row.length > 0) pushRow()
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''))
}

// Case-insensitive header → VaultPayload field mapping. Covers Chrome,
// Bitwarden ("login_*" prefixed columns) and 1Password's Simple CSV export
// without vendor-specific branches — anything unrecognized is ignored.
const HEADER_ALIASES: Record<string, keyof VaultPayload | 'folder' | 'type'> = {
  name: 'name', title: 'name', account: 'name', 'item name': 'name',
  url: 'url', uri: 'url', website: 'url', link: 'url', 'login_uri': 'url',
  username: 'username', login: 'username', user: 'username', 'login_username': 'username',
  email: 'email', 'e-mail': 'email',
  password: 'password', pass: 'password', 'login_password': 'password',
  notes: 'notes', note: 'notes', comments: 'notes', memo: 'notes', extra: 'notes',
  totp: 'totp', 'login_totp': 'totp', 'otp secret': 'totp', otpauth: 'totp',
  folder: 'folder', grouping: 'folder', group: 'folder',
  type: 'type',
}

export interface ImportedItem {
  itemType: VaultItemType
  payload: VaultPayload
  folderName?: string
}

/** Converts parsed CSV rows (first row = headers) into vault items ready to
 * encrypt and save. Rows whose `type` column names something other than
 * "login" (Bitwarden exports cards/identities/notes the same way) are
 * skipped — this importer only handles the login item shape. */
export function csvRowsToItems(rows: string[][]): ImportedItem[] {
  if (rows.length < 2) return []
  const headers = rows[0].map((h) => HEADER_ALIASES[h.trim().toLowerCase()])
  const items: ImportedItem[] = []

  for (const row of rows.slice(1)) {
    const record: Partial<Record<keyof VaultPayload | 'folder' | 'type', string>> = {}
    headers.forEach((field, i) => {
      if (!field) return
      const value = (row[i] ?? '').trim()
      if (value) record[field] = value
    })
    if (record.type && record.type.toLowerCase() !== 'login') continue
    if (!record.name && !record.url && !record.username) continue

    const payload: VaultPayload = {
      name: record.name || record.url || record.username || 'Imported item',
      username: record.username,
      email: record.email,
      url: record.url,
      password: record.password,
      totp: record.totp,
      notes: record.notes,
    }
    if (payload.password) payload.passwordUpdatedAt = new Date().toISOString()
    items.push({ itemType: 'login', payload, folderName: record.folder })
  }
  return items
}

// ─── Native JSON export/import (AVIkeep's own round-trippable backup) ───────

const EXPORT_FORMAT = 'avikeep-vault-export-v1'

interface VaultExportFile {
  format: typeof EXPORT_FORMAT
  exportedAt: string
  folders: string[]
  items: { itemType: VaultItemType; favorite: boolean; folder: string | null; payload: VaultPayload }[]
}

export function exportVaultJSON(items: DecryptedItem[], folders: DecryptedFolder[]): string {
  const folderNameById = new Map(folders.map((f) => [f.id, f.name]))
  const file: VaultExportFile = {
    format: EXPORT_FORMAT,
    exportedAt: new Date().toISOString(),
    folders: folders.map((f) => f.name),
    items: items.map((it) => ({
      itemType: it.itemType,
      favorite: it.favorite,
      folder: it.folderId ? folderNameById.get(it.folderId) ?? null : null,
      payload: it.payload,
    })),
  }
  return JSON.stringify(file, null, 2)
}

export function parseVaultExportJSON(text: string): ImportedItem[] {
  const parsed = JSON.parse(text) as Partial<VaultExportFile>
  if (parsed.format !== EXPORT_FORMAT || !Array.isArray(parsed.items)) {
    throw new Error('not an AVIkeep vault export file')
  }
  return parsed.items.map((it) => ({
    itemType: it.itemType,
    payload: it.payload,
    folderName: it.folder ?? undefined,
  }))
}

/** Triggers a browser download of `content` as `filename` — used for the
 * export flow. Revokes the object URL immediately after the click. */
export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
