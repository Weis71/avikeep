#!/usr/bin/env node
/**
 * Checks an audit log that was exported from an AVIkeep server, without that
 * server: node scripts/check-audit-export.mjs audit-2026-12-29.jsonl
 *
 * It needs nothing but Node.js 20 or newer. What it proves, and what it can't,
 * is in docs/audit-log.md. Ends with 0 when everything is right, 1 when
 * something is not, 2 when the file can't be read.
 *
 * Copyright and licence: AGPL-3.0-or-later, see LICENSE.
 */
import { createHash, createPublicKey, verify } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'

const [file, ...trusted] = process.argv.slice(2)
if (!file || file === '--help' || file === '-h') {
  console.error('node scripts/check-audit-export.mjs <export.jsonl> [<public key you noted earlier>…]')
  process.exit(2)
}

/** The exact text the server hashed: a JSON array of strings, as Go writes it. */
const canonical = (...parts) =>
  JSON.stringify(parts.map(String)).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029')
const sha256 = (text) => createHash('sha256').update(text).digest('hex')
/** Ed25519 keys are 32 bytes; Node wants them in their usual wrapping. */
const keyFrom = (base64) =>
  createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(base64, 'base64')]), format: 'der', type: 'spki' })

const entries = []
let proof = null
try {
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    if (!line.trim()) continue
    const row = JSON.parse(line)
    if (row.proof) proof = row.proof
    else entries.push(row)
  }
} catch (err) {
  console.error(`${file} can't be read: ${err.message}`)
  process.exit(2)
}
if (!proof) {
  console.error('The last line, with the public keys, is missing: the download was cut off, or this is no JSON Lines export.')
  process.exit(2)
}

const wrong = []
const keys = Object.fromEntries(Object.entries(proof.public_keys).map(([id, key]) => [id, keyFrom(key)]))
for (const [id, key] of Object.entries(proof.public_keys)) {
  if (trusted.length && !trusted.includes(key)) wrong.push(`key ${id} is not one of those you noted`)
}
const signed = (id, text, signature) => Boolean(keys[id]) && verify(null, Buffer.from(text), keys[id], Buffer.from(signature, 'base64'))

const { head } = proof
const headText = canonical('avikeep-audit-head-v1', head.first_seq, head.first_prev, head.last_seq, head.last_hash, head.key_id)
if (!signed(head.key_id, headText, head.signature)) wrong.push('the end of the log is not signed by this server')

entries.sort((a, b) => a.seq - b.seq)
let before = null
let missing = 0
for (const e of entries) {
  const hash = sha256(canonical(
    'avikeep-audit-v1', e.seq, e.at, e.actor_id, e.actor_email, e.actor_role, e.action, e.result, e.target_type, e.target_id,
    e.target_label, e.space_id, e.visit_id, e.ip, e.location, e.user_agent, e.details, e.prev_hash, e.key_id))
  if (hash !== e.hash) wrong.push(`entry ${e.seq} was changed`)
  else if (!signed(e.key_id, `avikeep-audit-v1\n${e.hash}`, e.signature)) wrong.push(`entry ${e.seq} is not signed by this server`)
  if (before && e.seq === before.seq + 1 && e.prev_hash !== before.hash) wrong.push(`entry ${e.seq} does not follow the one before it`)
  if (before && e.seq === before.seq) wrong.push(`entry ${e.seq} is there twice`)
  if (before) missing += Math.max(0, e.seq - before.seq - 1)
  before = e
}
const last = entries.at(-1)
if (last?.seq === head.last_seq && last.hash !== head.last_hash) wrong.push('the last entry is not the one the server signed as the last')

console.log(`Entries: ${entries.length}${entries.length ? ` (${entries[0].seq} to ${last.seq})` : ''}`)
if (missing) console.log(`MISSING IN BETWEEN: ${missing}. Normal if a filter was set for the export; if none was, somebody removed them.`)
if (last && last.seq < head.last_seq) console.log(`The log went on when this was exported: its last entry is ${head.last_seq}`)
console.log(`Public keys: ${Object.entries(proof.public_keys).map(([id, key]) => `${id} ${key}`).join(', ')}`)
if (wrong.length) {
  console.log(`NOT INTACT:\n  ${wrong.slice(0, 50).join('\n  ')}${wrong.length > 50 ? `\n  and ${wrong.length - 50} more` : ''}`)
  process.exit(1)
}
console.log('Every entry in this file is what the server wrote.')
