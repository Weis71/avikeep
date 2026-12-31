// The part of the server that keeps files, as its tests in Go describe it
// (backend/internal/db/items.go, uploads.go): requests are done as a whole or
// not at all, a taken name gets a number or is refused, going to another space
// ends shares and links, and replaced contents become versions. Tests drive the
// app's own code against it.
import type { Answer, Sent } from './server'

export type Role = 'viewer' | 'editor' | 'manager'

export interface Place { id: string; kind: 'personal' | 'team'; name: string; mine: boolean; role: Role | ''; visit: string | null }

export interface Thing {
  id: string
  space: string
  parent: string | null
  kind: 'file' | 'folder'
  name: string
  mime: string
  content: Uint8Array
  /** What the lists say; a test need not carry three megabytes around. */
  size: number
  version: number
  starred: boolean
  /** Others were given it, by name or by a link. */
  shared: boolean
  at: string
}

const refuse = (status: number, code: string, error: string): Answer => [status, { code, error }]
const GONE = refuse(404, 'NOT_FOUND', 'there is no such item')
const LOOK_ONLY = refuse(403, 'READ_ONLY', 'you may only look at this')
const TAKEN = refuse(409, 'NAME_TAKEN', 'something with this name is there already')
const text = new TextEncoder()

export class Drive {
  readonly places: Place[] = [{ id: 'mine', kind: 'personal', name: '', mine: true, role: 'manager', visit: null }]
  things: Thing[] = []
  trash: { entry: string; thing: Thing }[] = []
  readonly versions = new Map<string, { id: string; version: number; content: Uint8Array }[]>()
  versionsKept = 10
  /** Whatever changed something, in the order it came. */
  readonly log: string[] = []
  private made = 0

  team(id: string, name: string, role: Role, visit: string | null = null): this {
    this.places.push({ id, kind: 'team', name, mine: false, role, visit })
    return this
  }

  folder(id: string, name: string, at: string | null = null, more: Partial<Thing> = {}): this {
    return this.put({ id, kind: 'folder', name, at, more })
  }

  file(id: string, name: string, content: string | Uint8Array | number, at: string | null = null, more: Partial<Thing> = {}): this {
    const bytes = typeof content === 'string' ? text.encode(content) : typeof content === 'number' ? new Uint8Array() : content
    return this.put({ id, kind: 'file', name, at, more: { content: bytes, size: typeof content === 'number' ? content : bytes.length, ...more } })
  }

  /** `at` is the id of a folder or of a space; null is the top of one's own files. */
  private put({ id, kind, name, at, more }: { id: string; kind: Thing['kind']; name: string; at: string | null; more: Partial<Thing> }): this {
    const above = this.things.find((t) => t.id === at)
    this.things.push({
      id, kind, name, space: above?.space ?? at ?? 'mine', parent: above?.id ?? null, mime: MIME[/\.(\w+)$/.exec(name)?.[1] ?? ''] ?? '',
      content: new Uint8Array(), size: 0, version: 1, starred: false, shared: false, at: '2026-06-01T10:00:00Z', ...more,
    })
    return this
  }

  thing(id: string): Thing | undefined { return this.things.find((t) => t.id === id) }
  textOf(id: string): string { return new TextDecoder('utf-8', { ignoreBOM: true }).decode(this.thing(id)?.content) }
  /** "Folder/name", for comparing where things lie. */
  whereIs(id: string): string {
    const t = this.thing(id)
    if (!t) return ''
    const place = this.places.find((p) => p.id === t.space)!
    return [t.parent ? this.whereIs(t.parent) : place.name, t.name].filter(Boolean).join('/')
  }

  private role(space: string): Role | '' { return this.places.find((p) => p.id === space)?.role ?? '' }
  private mayEdit(t: { space: string }) { return ['editor', 'manager'].includes(this.role(t.space)) }
  private beside(space: string, parent: string | null, name: string, but?: string) {
    return this.things.find((t) => t.space === space && t.parent === parent && t.name.toLowerCase() === name.toLowerCase() && t.id !== but)
  }
  private numbered(space: string, parent: string | null, name: string): string {
    const [, stem, ext] = /^(.*?)(\.\w+)?$/.exec(name)!
    let free = name
    for (let n = 2; this.beside(space, parent, free); n++) free = `${stem} (${n})${ext ?? ''}`
    return free
  }
  private wire(t: Thing) {
    return {
      id: t.id, space_id: t.space, parent_id: t.parent, kind: t.kind, name: t.name, mime: t.mime, size: t.size, version: t.version, starred: t.starred,
      shared: t.shared, linked: false, role: this.role(t.space), created_at: t.at, updated_at: t.at, updated_by: '',
    }
  }
  private inside(id: string): Thing[] {
    return this.things.filter((t) => t.parent === id).flatMap((t) => [t, ...this.inside(t.id)])
  }

  answer = (r: Sent): Answer => {
    const [path, search = ''] = r.url.split('?')
    const said = this.serve(`${r.method.toUpperCase()} ${path}`, r, new URLSearchParams(search))
    if (r.method !== 'get' && said && said[0] < 400) this.log.push(`${r.method.toUpperCase()} ${path}`)
    return said
  }

  private serve(what: string, { body, headers }: Sent, query: URLSearchParams): Answer {
    if (what === 'GET /spaces') {
      return [200, { spaces: this.places.map((p) => ({ ...p, created_at: '2026-01-01T00:00:00Z', quota_bytes: null, used_bytes: 0, reserved_bytes: 0 })) }]
    }
    const [, space, view] = /^GET \/spaces\/(\w+)\/(index|insights)$/.exec(what) ?? []
    if (view === 'index') {
      const all = this.things.filter((t) => t.space === space)
        .sort((a, b) => Number(b.kind === 'folder') - Number(a.kind === 'folder') || b.at.localeCompare(a.at))
      const most = Number(query.get('limit') ?? 5000)
      return [200, { items: all.slice(0, most).map((t) => ({ ...this.wire(t), parent_id: t.parent ?? undefined })), truncated: all.length > most }]
    }
    if (view === 'insights') return [200, this.insights(space)]

    if (what === 'POST /folders') {
      if (!this.mayEdit({ space: body.space_id })) return LOOK_ONLY
      const there = this.beside(body.space_id, body.parent_id, body.name)
      if (there) return body.conflict === 'merge' && there.kind === 'folder' ? [200, this.wire(there)] : TAKEN
      return [201, this.wire(this.add('folder', body.space_id, body.parent_id, body.name))]
    }
    if (what === 'POST /items/move') return this.move(body)
    if (what === 'POST /items/copy') {
      const from = this.all(body.ids)
      if (!from) return GONE
      if (!this.mayEdit({ space: body.space_id })) return LOOK_ONLY
      return [201, { ids: from.map((t) => this.add('file', body.space_id, body.parent_id, this.numbered(body.space_id, body.parent_id, t.name), t).id) }]
    }
    if (what === 'POST /items/trash') {
      const going = this.all(body.ids)
      if (!going) return GONE
      if (!going.every((t) => this.mayEdit(t))) return LOOK_ONLY
      this.things = this.things.filter((t) => !going.includes(t))
      const entries = going.map((thing) => ({ entry: `entry-of-${thing.id}`, thing }))
      this.trash.push(...entries)
      return [200, { entries: entries.map((e) => e.entry) }]
    }
    if (what === 'POST /items/restore') {
      const back = (body.ids as string[]).map((id) => this.trash.find((e) => e.entry === id))
      if (back.some((e) => !e)) return GONE
      for (const e of back) {
        this.trash.splice(this.trash.indexOf(e!), 1)
        const { thing } = e!
        this.things.push({ ...thing, name: this.numbered(thing.space, thing.parent, thing.name) })
      }
      return [204]
    }
    if (what === 'POST /uploads/whole') return this.upload(JSON.parse(Buffer.from(headers['X-Upload'], 'base64').toString('utf8')), body)

    const [, method, id, rest = ''] = /^(\w+) \/items\/([\w-]+)(?:\/(.+))?$/.exec(what) ?? []
    const t = this.thing(id)
    if (!t) return GONE
    if (method === 'GET' && !rest) return [200, { item: this.wire(t), path: [] }]
    if (method === 'GET' && rest === 'content') return [200, new Blob([t.content as BlobPart], { type: t.mime })]
    if (rest === 'star') { t.starred = method === 'PUT'; return [204] }
    if (!this.mayEdit(t)) return LOOK_ONLY
    if (method === 'PATCH') {
      if (this.beside(t.space, t.parent, body.name, t.id)) return TAKEN
      t.name = body.name
      return [200, this.wire(t)]
    }
    const kept = this.versions.get(id) ?? []
    if (method === 'GET' && rest === 'versions') return [200, { item: this.wire(t), versions: kept.map((v) => ({ id: v.id, version: v.version, size: v.content.length, by: '', created_at: t.at })) }]
    const old = kept.find((v) => rest === `versions/${v.id}/restore`)
    if (method === 'POST' && old) { this.replace(t, old.content); return [204] }
    return GONE
  }

  private all(ids: string[]): Thing[] | null {
    const found = ids.map((id) => this.thing(id))
    return found.every(Boolean) ? found as Thing[] : null
  }

  private add(kind: Thing['kind'], space: string, parent: string | null, name: string, like?: Partial<Thing>): Thing {
    const id = `new${++this.made}`
    this.put({ id, kind, name, at: parent ?? space, more: { ...(like && { mime: like.mime, content: like.content, size: like.size }) } })
    return this.thing(id)!
  }

  private move({ ids, space_id, parent_id, conflict }: { ids: string[]; space_id: string; parent_id: string | null; conflict: string }): Answer {
    const moving = this.all(ids)
    if (!moving || (parent_id && !this.thing(parent_id))) return GONE
    if (![...moving, { space: space_id }].every((t) => this.mayEdit(t))) return LOOK_ONLY
    if (conflict !== 'rename' && moving.some((t) => this.beside(space_id, parent_id, t.name, t.id))) return TAKEN
    for (const t of moving) {
      if (t.space === space_id && t.parent === parent_id) continue
      const name = this.numbered(space_id, parent_id, t.name)
      for (const one of [t, ...this.inside(t.id)]) if (one.space !== space_id) Object.assign(one, { space: space_id, shared: false })
      Object.assign(t, { parent: parent_id, name })
    }
    return [204]
  }

  private replace(t: Thing, content: Uint8Array) {
    const kept = [{ id: `v${t.version}-of-${t.id}`, version: t.version, content: t.content }, ...(this.versions.get(t.id) ?? [])]
    this.versions.set(t.id, kept.slice(0, this.versionsKept))
    Object.assign(t, { content, size: content.length, version: t.version + 1 })
  }

  private async bytes(blob: Blob) { return new Uint8Array(await blob.arrayBuffer()) }

  private upload(info: { space_id: string; parent_id: string | null; name: string; mime: string; size: number; conflict: string }, body: Blob): Answer {
    if (!this.mayEdit({ space: info.space_id })) return LOOK_ONLY
    const there = this.beside(info.space_id, info.parent_id, info.name)
    // A Blob gives its bytes away only in a while; `size` is known at once.
    const take = (t: Thing) => { this.arriving.push(this.bytes(body).then((b) => { t.content = b })) }
    if (there && info.conflict === 'version' && there.kind === 'file') {
      this.replace(there, new Uint8Array(info.size))
      take(there)
      return [200, this.wire(there)]
    }
    if (there && info.conflict === 'ask') return TAKEN
    const made = this.add('file', info.space_id, info.parent_id, this.numbered(info.space_id, info.parent_id, info.name), { mime: info.mime, size: info.size })
    take(made)
    return [201, this.wire(made)]
  }

  private readonly arriving: Promise<void>[] = []
  /** Uploaded bytes are all there. */
  settled = () => Promise.all(this.arriving)

  private insights(space: string) {
    const files = this.things.filter((t) => t.space === space && t.kind === 'file')
    const used = files.reduce((n, f) => n + f.size, 0)
    const images = files.filter((f) => f.mime.startsWith('image/'))
    const stat = (category: string, of: Thing[]) => ({ category, count: of.length, size_bytes: of.reduce((n, f) => n + f.size, 0) })
    return {
      quota: 10 * 1024 ** 3, used, reserved: 0, file_count: files.length, folder_count: this.things.filter((t) => t.space === space).length - files.length,
      categories: [stat('images', images), stat('documents', files.filter((f) => !images.includes(f)))],
      largest_files: files.sort((a, b) => b.size - a.size).slice(0, 8).map((f) => ({ id: f.id, name: f.name, mime_type: f.mime, size_bytes: f.size, created_at: f.at })),
      growth: [], duplicate_groups: 1, duplicate_extra_copies: 1, duplicate_reclaimable: 3_000_000, stale_count: 0, stale_size: 0,
      trash_count: this.trash.length, trash_size: 0, version_count: 0, version_size: 0, backup_size: 0, document_size: 0, conversation_size: 0,
    }
  }
}

const MIME: Record<string, string> = {
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', jpg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
