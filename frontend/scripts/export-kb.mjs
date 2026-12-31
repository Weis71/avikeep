// Writes what the assistant knows about AVIkeep: the articles of the Help
// Center in English (src/data/help/articles/), as JSON that the server carries
// (backend/internal/ai/knowledge/kb.json). There is one source, so what the
// assistant says and what the Help Center shows are the same.
//
// Run it after changing an article, and rebuild the server:
//
//     node scripts/export-kb.mjs
//
// `npm test` notices when it was forgotten.
import { buildSync } from 'esbuild'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const folder = mkdtempSync(path.join(os.tmpdir(), 'avikeep-kb-'))
try {
  const bundle = path.join(folder, 'help.cjs')
  buildSync({
    entryPoints: [path.join(here, '../src/data/help/knowledge.ts')],
    bundle: true, outfile: bundle, format: 'cjs', platform: 'node', target: 'node20',
  })
  const { knowledge } = createRequire(import.meta.url)(bundle)
  const out = path.join(here, '../../backend/internal/ai/knowledge/kb.json')
  const entries = knowledge()
  writeFileSync(out, JSON.stringify(entries, null, 2) + '\n')
  console.log(`${entries.length} articles written to ${path.relative(process.cwd(), out)}`)
} finally {
  rmSync(folder, { recursive: true, force: true })
}
