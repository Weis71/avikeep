// services/ai/attachments.ts — files a person attaches to a message.
//
// Everything is read and converted here, in the browser: a picture or PDF is
// sent as itself (to models that read them), a Word, Excel or PowerPoint file is
// converted to text with the same importer Workspace uses, and a Workspace
// document is decrypted and converted the same way the agent reads it.
// Attaching is the person's explicit choice to share that file with the model
// they picked, which the composer states next to the attachment.

import { importFileToModel } from '../../components/workspace/importFile'
import { decodeText } from '../../utils/decodeText'
import type { DocumentBody, PresentationBody, SpreadsheetBody } from '../../utils/workspace/localProvider'
import { deckToText } from './deck'
import { documentToMarkdown } from './docText'
import { sheetToText } from './sheet'
import type { AttachmentInfo, WireBlock } from './types'
import type { WorkspaceAccess } from './workspace'

export const LIMITS = {
  image: 8 * 1024 * 1024,
  pdf: 20 * 1024 * 1024,
  text: 2 * 1024 * 1024,
  office: 25 * 1024 * 1024,
  perMessage: 10,
}

const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
const OFFICE_EXT = new Set(['docx', 'xlsx', 'pptx'])
const TEXT_EXT = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'yaml', 'yml', 'toml', 'ini', 'log', 'html', 'htm', 'css',
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'py', 'go', 'java', 'kt', 'c', 'h', 'cpp', 'hpp', 'cs', 'rs', 'rb', 'php', 'swift',
  'sql', 'sh', 'ps1', 'bat', 'r', 'scala', 'lua', 'dart', 'vue', 'svelte', 'tex', 'rtf', 'srt', 'vtt',
])

export interface PendingAttachment {
  key: string
  info: AttachmentInfo
  block: WireBlock
}

export type AttachError = 'too_large' | 'unsupported' | 'unreadable' | 'empty' | 'legacy_office'

function ext(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name)
  return m ? m[1].toLowerCase() : ''
}

function key(): string {
  return `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function readAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => {
      const s = String(r.result ?? '')
      const comma = s.indexOf(',')
      resolve(comma >= 0 ? s.slice(comma + 1) : '')
    }
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

/** null when it is no text, whatever its name says. */
async function readText(file: File): Promise<string | null> {
  const text = decodeText(await file.arrayBuffer())
  return text.includes('\u0000') ? null : text
}

export function modelText(model: unknown): string {
  const m = model as { kind?: string }
  if (m?.kind === 'document') return documentToMarkdown((model as DocumentBody).html)
  if (m?.kind === 'spreadsheet') return sheetToText(model as SpreadsheetBody)
  if (m?.kind === 'presentation') return deckToText(model as PresentationBody)
  return ''
}

export async function readAttachment(file: File): Promise<PendingAttachment | { error: AttachError }> {
  const e = ext(file.name)
  const type = file.type.toLowerCase()
  if (file.size === 0) return { error: 'empty' }

  const imageType = IMAGE_TYPES[e] ?? (Object.values(IMAGE_TYPES).includes(type) ? type : '')
  if (imageType) {
    if (file.size > LIMITS.image) return { error: 'too_large' }
    return {
      key: key(),
      info: { name: file.name, size: file.size, kind: 'image' },
      block: { type: 'image', media_type: imageType, data: await readAsBase64(file) },
    }
  }

  if (e === 'pdf' || type === 'application/pdf') {
    if (file.size > LIMITS.pdf) return { error: 'too_large' }
    return {
      key: key(),
      info: { name: file.name, size: file.size, kind: 'pdf' },
      block: { type: 'document', title: file.name, media_type: 'application/pdf', data: await readAsBase64(file) },
    }
  }

  if (OFFICE_EXT.has(e)) {
    if (file.size > LIMITS.office) return { error: 'too_large' }
    const outcome = await importFileToModel(file)
    if (!outcome.ok) return { error: outcome.failure.reason === 'tooLarge' ? 'too_large' : outcome.failure.reason === 'empty' ? 'empty' : 'unreadable' }
    const text = modelText(outcome.result.model)
    if (!text.trim()) return { error: 'empty' }
    return {
      key: key(),
      info: { name: file.name, size: file.size, kind: 'office' },
      block: { type: 'document', title: file.name, text },
    }
  }
  if (e === 'doc' || e === 'xls' || e === 'ppt') return { error: 'legacy_office' }

  if (TEXT_EXT.has(e) || type.startsWith('text/') || type === 'application/json') {
    if (file.size > LIMITS.text) return { error: 'too_large' }
    const text = await readText(file)
    if (text === null) return { error: 'unreadable' }
    if (!text.trim()) return { error: 'empty' }
    return {
      key: key(),
      info: { name: file.name, size: file.size, kind: 'text' },
      block: { type: 'document', title: file.name, text },
    }
  }
  return { error: 'unsupported' }
}

/** How a selected-file note starts: the thread shows such a note as a file chip, not as text. */
export const SELECTED_FILE_PREFIX = '[The person selected this file from Files: '

/**
 * A file the person selected from Files for XWork. Nothing is read here: the
 * message only names the file, and XWork reads it with read_file when the task
 * needs it (selecting it is the person sharing it in this conversation).
 */
export function selectedFileAttachment(file: { id: string; name: string; size: number; category: string; updatedAt: string }, folder: string): PendingAttachment {
  return {
    key: key(),
    info: { name: file.name, size: file.size, kind: 'file', fileId: file.id },
    block: {
      type: 'text',
      text: `${SELECTED_FILE_PREFIX}"${file.name}" (id ${file.id}, ${file.category}, ${file.size} bytes, folder: ${folder || 'top level'}, changed ${file.updatedAt.slice(0, 10)}). Read it with read_file when you need its contents.]`,
    },
  }
}

/** A Workspace document, decrypted here and converted to text. */
export async function workspaceAttachment(access: WorkspaceAccess, id: string): Promise<PendingAttachment> {
  const { doc, model } = await access.read(id)
  const text = modelText(model)
  const title = doc.title.trim() || 'Untitled'
  return {
    key: key(),
    info: { name: title, size: text.length, kind: 'workspace', documentId: doc.id },
    block: { type: 'document', title: `${title} (Workspace ${doc.kind}, id ${doc.id})`, text: text || '(empty)' },
  }
}
