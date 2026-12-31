// Runs the tests in frontend/tests with nothing but what is already installed.
//
// There is no test framework in this project, and the logic worth testing
// (encryption, signatures, saving, spreadsheets, the texts) is plain TypeScript
// with no browser in it. So: bundle each *.test.ts with esbuild (a
// dependency of Vite, already present) and run the result with Node's built-in
// test runner. `npm test` does exactly this.
//
// What needs a browser is tried in a real one against a real server instead:
// see e2e/README.md.
import { build } from 'esbuild'
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const testsDir = join(root, 'tests')
const outDir = join(root, 'node_modules', '.cache', 'avikeep-tests')

rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

const sources = readdirSync(testsDir).filter((f) => f.endsWith('.test.ts'))
if (sources.length === 0) {
  console.error('No *.test.ts files found in', testsDir)
  process.exit(1)
}

await build({
  entryPoints: sources.map((f) => join(testsDir, f)),
  outdir: outDir,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outExtension: { '.js': '.mjs' },
  logLevel: 'warning',
})

const files = sources.map((f) => join(outDir, f.replace(/\.ts$/, '.mjs')))
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' })
process.exit(result.status ?? 1)
