// Writes frontend/public/licenses.txt, the page behind "Licences" in the app:
// AVIkeep's own licence, then the software it is built on, each with the notice
// its licence asks to pass along.
//
//   node scripts/third-party-licenses.mjs           writes the file
//   node scripts/third-party-licenses.mjs --check   fails if it is out of date
//
// Run it after adding, removing or updating a package. It reads what is really
// built in: the packages of frontend/package-lock.json that are not for
// development only (from frontend/node_modules, so run `npm ci` there first),
// and the Go modules compiled into the server (in a golang container, so Docker
// must run). It stops when a package comes without a licence text.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'frontend/public/licenses.txt')
const LICENCE_FILE = /^(licen[cs]e|copying|notice|ofl)/i
const tidy = (s) => s.replace(/\r\n?/g, '\n').replace(/[ \t\f]+$/gm, '').replace(/^\n+|\n+$/g, '')

/** The licence texts a package folder carries, or null. */
function textsIn(dir) {
  const files = (d) => readdirSync(d, { withFileTypes: true }).filter((e) => e.isFile() && LICENCE_FILE.test(e.name)).map((e) => join(d, e.name)).sort()
  const found = files(dir)
  if (found.length) return [...new Set(found.map((f) => tidy(readFileSync(f, 'utf8'))))]
  // Some packages have it only in their README.
  const readme = readdirSync(dir).find((f) => /^readme/i.test(f))
  const section = readme && /\n(?:#+ *)?licen[cs]e[^\n]*\n(?:[-=]+\n)?([\s\S]*permission is hereby granted[\s\S]*?)(?=\n#|\n\[|$)/i.exec(tidy(readFileSync(join(dir, readme), 'utf8')))
  return section ? [tidy(section[1])] : null
}

function webPackages() {
  const { packages } = JSON.parse(readFileSync(join(ROOT, 'frontend/package-lock.json'), 'utf8'))
  return Object.entries(packages).filter(([path, p]) => path && !p.dev && !p.devOptional).flatMap(([path, p]) => {
    const dir = join(ROOT, 'frontend', path)
    if (!existsSync(dir)) {
      if (p.optional) return [] // for another system
      throw new Error(`${path} is not installed: run "npm ci" in frontend/ first`)
    }
    return [{ name: `${path.replace(/^.*node_modules\//, '')} ${p.version}`, texts: textsIn(dir) }]
  })
}

function goModules() {
  const inContainer = `
    set -e
    for arch in amd64 arm64; do
      GOARCH=$arch go list -deps -f '{{with .Module}}{{if not .Main}}{{.Path}} {{.Version}} {{.Dir}}{{end}}{{end}}' .
    done | sort -u > /tmp/modules
    { echo "go $(go env GOVERSION | sed 's/^go//') /usr/local/go"; cat /tmp/modules; } | while read -r path version dir; do
      echo "module $path $version"
      find "$dir" -maxdepth 1 -type f | sort | while read -r f; do echo "file $(basename "$f") $f"; done | grep -iE '^file (licen[cs]e|copying|notice)' | while read -r _ _ f; do echo "text $(base64 -w0 "$f")"; done
    done`
  const out = execFileSync('docker', ['run', '--rm', '-e', 'CGO_ENABLED=0', '-v', 'avikeep-gomod:/go/pkg/mod', '-v', `${join(ROOT, 'backend')}:/src:ro`, '-w', '/src',
    'golang:1.27-alpine', 'sh', '-c', inContainer], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'inherit'] })
  const found = []
  for (const line of out.split('\n')) {
    const [kind, a, b] = line.split(' ')
    if (kind === 'module') found.push({ name: a === 'go' ? `Go standard library ${b}` : `${a} ${b}`, texts: null })
    if (kind === 'text') (found.at(-1).texts ??= []).push(tidy(Buffer.from(a, 'base64').toString('utf8')))
  }
  return found
}

/** The packages with the same licence text share one copy of it. */
function section(title, packages) {
  const without = packages.filter((p) => !p.texts)
  if (without.length) throw new Error(`no licence text found for: ${without.map((p) => p.name).join(', ')}`)
  const groups = new Map()
  for (const p of packages) {
    const text = p.texts.join('\n\n')
    const key = text.replace(/\s+/g, ' ')
    if (!groups.has(key)) groups.set(key, { names: new Set(), text })
    groups.get(key).names.add(p.name)
  }
  const line = '='.repeat(80)
  const list = [...groups.values()].map((g) => ({ names: [...g.names].sort(), text: g.text })).sort((a, b) => (a.names[0] < b.names[0] ? -1 : 1))
  return `${line}\n${title}\n${line}\n\n${list.map((g) => `${g.names.join('\n')}\n${'-'.repeat(80)}\n${g.text}\n`).join(`\n${'-'.repeat(80)}\n`)}`
}

const web = webPackages()
const go = goModules()
const line = '='.repeat(80)
const page = `AVIkeep
Copyright (C) 2026 AVIRIC and the AVIkeep contributors

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU Affero General Public License as published by the Free
Software Foundation, either version 3 of the License, or (at your option) any
later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY
WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
PARTICULAR PURPOSE. See the GNU Affero General Public License for more details.

Below: that licence, then the software AVIkeep is built on, with its own licences.

${line}
AVIkeep: GNU Affero General Public License, version 3
${line}

${tidy(readFileSync(join(ROOT, 'LICENSE'), 'utf8'))}

${section('In the web app', web)}
${section('In the server', go)}`

if (process.argv.includes('--check')) {
  const same = existsSync(OUT) && readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') === page
  console.log(same ? 'frontend/public/licenses.txt is up to date' : 'frontend/public/licenses.txt is out of date: run node scripts/third-party-licenses.mjs')
  process.exit(same ? 0 : 1)
}
writeFileSync(OUT, page)
console.log(`frontend/public/licenses.txt: ${web.length} packages in the web app, ${go.length} in the server, ${Math.round(Buffer.byteLength(page) / 1024)} KB`)
