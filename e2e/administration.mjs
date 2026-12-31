// Administration in a real browser: a password reset and what the person keeps
// after it, suspending somebody, deleting an account and handing its files over,
// the company's rules, the audit log and what it notices, and maintenance.
// What the page shows is compared with the database.
//
//   node e2e/administration.mjs            everything
//   node e2e/administration.mjs audit      one part
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createAccount, must, newPassword, ownerApi } from './accounts.mjs'
import { ADMIN_FILE, assertLocalStack, lit, ROOT, sql } from './stack.mjs'
import { suite, T } from './suite.mjs'

assertLocalStack()
const s = suite('administration')
const { TAG, check, same } = s
const js = JSON.stringify

const NAMES = { dana: 'Dana Wolf', emil: 'Emil Novak', ruth: 'Ruth Adler' }
const made = {}
/** One account of this run; made when it is first needed. */
const person = async (who, options) => (made[who] ??= await createAccount(TAG, who, { fullName: NAMES[who], ...options }))
const account = (p) => { const [status, key_check, recovery, sessions] = sql(`select status || '|' || coalesce(master_key_check, '') || '|' || (recovery_verifier is not null) || '|' || (select count(*) from sessions where user_id = users.id) from users where id = ${lit(p.id)}`).split('|'); return { status, key_check, recovery: recovery === 'true', sessions: Number(sessions) } }
const audited = (action, target) => Number(sql(`select count(*) from audit_log where action = ${lit(action)} and target_id = ${lit(target)}`))

let desk = null
/** The owner's browser: one for the whole run. */
async function owner() {
  if (desk) return desk
  desk = await s.browser('owner')
  await desk.signIn(JSON.parse(readFileSync(ADMIN_FILE, 'utf8')))
  return desk
}
/** One entry of the menu on a person's page. */
async function onPerson(o, p, action) {
  await o.go('/administration')
  await o.shows('[data-testid=admin-overview-page]')
  await o.go(`/administration/people/${p.id}`)
  await o.see(p.email)
  await o.tap('#person-actions')
  await o.pick(T(action))
  await o.shows('[role=dialog]')
}
/** Gives somebody a new first password on the page, and returns it as the owner reads it. */
async function resetPassword(o, p) {
  await onPerson(o, p, 'admin.do.password')
  await o.clickInWindow(T('admin.password.confirm'))
  await o.shows('[data-testid=first-password]', 40_000)
  const first = await o.text('[data-testid=first-password]')
  await o.shot(`new-password-${p.fullName.split(' ')[0].toLowerCase()}`)
  check('the server never saw the new first password', !o.sent.some((r) => r.body.includes(first)))
  await o.tap('#handed-over')
  return first
}
/** Types the first password on the sign-in page. */
async function withFirstPassword(u, p, first) {
  await u.open('/login')
  await u.fill('#email', p.email)
  await u.fill('#auth-password', first)
  await u.submit('#auth-password')
}
/** Chooses the own password on the page that asks for it. */
async function chooseOwn(u, p) {
  await u.shows('[data-testid=own-password-gate]')
  p.password = newPassword()
  await u.fill('#own-password', p.password)
  await u.fill('#own-password-again', p.password)
  await u.submit('#own-password')
}
/** Puts a small file into somebody's own files, as the app does. */
async function putFile(p, name, text) {
  const space = sql(`select id from spaces where owner_id = ${lit(p.id)}`)
  const about = Buffer.from(js({ space_id: space, parent_id: null, name, size: Buffer.byteLength(text), mime: 'text/plain', conflict: 'ask' })).toString('base64')
  must('upload', await p.api.send('POST', '/uploads/whole', { type: 'application/octet-stream', headers: { 'X-Upload': about }, body: Buffer.from(text) }))
  return { id: sql(`select id from items where space_id = ${lit(space)} and name = ${lit(name)}`), sha256: createHash('sha256').update(text).digest('hex') }
}

// ── Parts ───────────────────────────────────────────────────────────────────

async function accounts() {
  const dana = await person('dana')
  const emil = await person('emil')
  const report = await putFile(emil, 'Report.txt', `The report of ${TAG}.\n`)
  const o = await owner()

  // A forgotten password, and the person still remembers the old one.
  const before = account(dana)
  const first = await resetPassword(o, dana)
  same('a reset signs the person out everywhere', account(dana).sessions, 0)
  const d = await s.browser('Dana')
  await withFirstPassword(d, dana, first)
  await d.shows('[data-testid=old-key-gate]', 40_000)
  await d.shot('old-key')
  await d.fill('#old-password', 'not the old password')
  await d.submit('#old-password')
  await d.see(T('account.reset.wrongOld'), 40_000)
  await d.fill('#old-password', dana.password)
  await d.submit('#old-password')
  await chooseOwn(d, dana)
  await d.shows('#rail-settings', 40_000)
  same('with the old password everything stays: the same key', account(dana).key_check, before.key_check)
  check('and the recovery key', account(dana).recovery)
  same('the person is told', sql(`select count(*) from notifications where user_id = ${lit(dana.id)} and kind = 'account.password_reset'`), '1')

  // The same without the old password and the recovery key.
  const emilsKey = account(emil).key_check
  const e = await s.browser('Emil')
  await withFirstPassword(e, emil, await resetPassword(o, emil))
  await e.shows('[data-testid=old-key-gate]', 40_000)
  await e.click(T('account.reset.neither'))
  await e.shows('[data-testid=start-over-gate]')
  await e.shot('start-over')
  same('nothing is deleted without a clear yes', await e.b.evaluate(`[...document.querySelectorAll('button')].find((b) => b.innerText.trim() === ${js(T('account.reset.overSubmit'))}).disabled`), true)
  await e.tap('#start-over-sure')
  await e.click(T('account.reset.overSubmit'))
  await chooseOwn(e, emil)
  await e.shows('[data-testid=recovery-save]', 40_000)
  check('without both a new key is made', account(emil).key_check !== emilsKey && account(emil).key_check !== '')
  check('and a new recovery key asked for', !account(emil).recovery)
  same('the files are still there', sql(`select name from items where id = ${lit(report.id)}`), 'Report.txt')

  // Somebody who must not get in for a while.
  await onPerson(o, dana, 'admin.do.suspend')
  await o.fill('#suspend-reason', 'On leave until spring.')
  await o.shot('suspend')
  await o.clickInWindow(T('admin.do.suspend'))
  await o.see(T('admin.suspend.done', { name: dana.fullName }))
  same('she is suspended', account(dana).status, 'suspended')
  await d.see(T('login.signedOut.ended')) // her page notices at once
  await d.shot('suspended')
  await d.fill('#email', dana.email)
  await d.fill('#auth-password', dana.password)
  await d.submit('#auth-password')
  await d.see('On leave until spring.', 40_000)
  same('and does not get in', account(dana).sessions, 0)
  await onPerson(o, dana, 'admin.do.reactivate')
  await o.clickInWindow(T('admin.do.reactivate'))
  await o.see(T('admin.reactivate.done', { name: dana.fullName }))
  await d.signIn(dana)
  await d.shows('#rail-settings')
  same('reactivated, she is back', [account(dana).status, account(dana).sessions], ['active', 1])

  // Somebody leaves, and a colleague takes over the files.
  await onPerson(o, emil, 'admin.do.delete')
  const folder = `Files of ${emil.fullName} ${TAG}`
  await o.fill('#heir-folder', folder)
  await o.pickPerson(T('admin.findPerson'), dana.email)
  await o.see(dana.fullName)
  await o.shot('delete')
  await o.fill('#confirm-typed', emil.email)
  await o.clickInWindow(T('admin.do.delete'))
  await o.see(T('admin.delete.done', { name: emil.fullName }), 40_000)
  same('the account is gone', sql(`select count(*) from users where id = ${lit(emil.id)}`), '0')
  const space = sql(`select id from spaces where name = ${lit(folder)} and kind = 'team'`)
  check('the files are a team folder now', !!space)
  await d.go('/files')
  await d.shows(`#nav-space-${space}`)
  await d.go(`/files/${space}`)
  await d.see('Report.txt')
  await d.shot('taken-over')
  same('and the colleague reads them', (await d.get(`/items/${report.id}/content`)).sha256, report.sha256)
  check('all of it stands in the audit log', audited('password.reset', dana.id) === 1 && audited('person.suspended', dana.id) === 1 && audited('person.deleted', emil.id) === 1)
  must('remove the folder', await (await ownerApi()).req('DELETE', `/admin/spaces/${space}`, { confirm: folder }))
}

async function rules() {
  const o = await owner()
  const api = await ownerApi()
  const { company: { policy } } = must('the rules', await api.req('GET', '/admin/company'))
  const dana = await person('dana')
  const d = await s.browser('Dana')
  await d.signIn(dana)
  try {
    await o.go('/administration/rules')
    await o.shows('#rule-session_idle_minutes')
    await o.fill('#rule-session_idle_minutes', '3')
    await o.tap('#save-rules')
    await o.see(T('admin.rule.range', { least: 5, most: 1440 }))
    await o.fill('#rule-session_idle_minutes', policy.session_idle_minutes === null ? '' : String(policy.session_idle_minutes))
    await o.fill('#rule-ip_allowlist', '203.0.113.0/24')
    await o.tap('#save-rules')
    await o.b.waitFor(`document.body.innerText.includes(${js(T('admin.rule.lockedOut', { address: '§' }).split('§')[0])})`, { label: 'the owner is warned' })
    await o.shot('locked-out')
    same('a rule that would lock its maker out is not saved', sql(`select coalesce(array_length(ip_allowlist, 1), 0) from company`), '0')
    await o.fill('#rule-ip_allowlist', '')

    await o.tap('#rule-require_2fa')
    await o.tap('#save-rules')
    await o.see(T('admin.rules.saved'))
    same('the rule is stored', sql('select require_2fa from company'), 't')
    await d.go('/files')
    await d.shows('[data-testid=two-factor-gate]')
    await d.shot('two-factor-needed')
    same('the server keeps to it', (await d.get('/items/shared-with-me')).status === 200, false)
    await o.tap('#rule-require_2fa')
    await o.tap('#save-rules')
    await o.b.waitFor(`!document.querySelector('#save-rules')`, { label: 'the rule is off again' })
    await d.open('/files')
    await d.shows('[data-testid=files]')
    check('without the rule she goes on', await d.count('[data-testid=two-factor-gate]') === 0)
  } finally {
    must('the rules as before', await api.req('PUT', '/admin/company/policy', policy))
  }

  const ruth = await person('ruth', { role: 'auditor' })
  const r = await s.browser('Ruth')
  await r.signIn(ruth)
  await r.go('/administration/rules')
  await r.see(T('admin.rules.readOnly'))
  await r.shot('auditor')
  check('an auditor reads the rules and changes none', await r.b.evaluate(`[...document.querySelectorAll(':is(button, input, select, textarea)[id^=rule-]')].every((e) => e.disabled || e.getAttribute('aria-disabled') === 'true')`))
  same('nor does the server let them', (await r.put('PUT', '/admin/company/policy', { ...policy, trash_days: 5 })).status, 404)
  await r.go(`/administration/people/${dana.id}`)
  await r.see(dana.email)
  same('and there is nothing to do to a person', await r.count('#person-actions, #open-files'), 0)
}

async function audit() {
  const ruth = await person('ruth', { role: 'auditor' })
  const r = await s.browser('Ruth')
  await r.signIn(ruth)
  await r.go('/administration/audit-log')
  await r.shows('tr[data-seq]')
  const checkNow = async (state) => {
    await r.tap('#audit-check-now')
    await r.see(T('admin.check.running'), 5_000).catch(() => {}) // a short log is checked before anybody could read this
    await r.shows(`[data-testid=audit-check][data-state=${state}]`, 60_000)
    await r.unsee(T('admin.check.running'), 60_000)
  }
  await checkNow('good')
  await r.shot('intact')

  const seen = Number(await r.attr('tr[data-seq]', 'data-seq'))
  const file = join(s.SHOTS, 'audit.jsonl')
  const { data } = await ruth.api.send('GET', '/admin/audit/export?format=jsonl', { raw: true })
  s.file('audit.jsonl', data)
  const outside = spawnSync(process.execPath, [join(ROOT, 'scripts/check-audit-export.mjs'), file], { encoding: 'utf8' })
  same('an exported log is found intact without the server', outside.status, 0)
  if (outside.status !== 0) console.log(outside.stdout, outside.stderr)

  // Somebody with the database changes who did something.
  const change = (label) => sql(`begin; alter table audit_log disable trigger audit_log_only_grows; update audit_log set actor_email = ${lit(label)} where seq = ${seen}; alter table audit_log enable trigger audit_log_only_grows; commit;`)
  const was = sql(`select actor_email from audit_log where seq = ${seen}`)
  try {
    change('somebody-else@example.com')
    await checkNow('bad')
    await r.shot('changed')
    check('it says what is wrong, and where', await r.has(T('admin.check.changed')) && (await r.text('[data-testid=audit-check]')).includes(String(seen)), await r.text('[data-testid=audit-check]'))
    const o = await owner()
    await o.go('/administration/alerts')
    await o.shows('[data-alert=audit_log_not_intact][data-open=true]')
    await o.shot('alert')
  } finally {
    change(was)
  }
  await checkNow('good')
  check('put right, the log is intact again', true)
  const o = await owner()
  await o.go('/administration')
  await o.go('/administration/alerts?show=all')
  await o.shows('[data-alert=audit_log_not_intact]')
  if (await o.count('[data-alert=audit_log_not_intact][data-open=true]')) await o.tap('[data-alert=audit_log_not_intact][data-open=true] button')
  await o.gone('[data-alert=audit_log_not_intact][data-open=true]')
  same('no such alert is open any more', sql(`select count(*) from security_alerts where category = 'audit_log_not_intact' and resolved_at is null`), '0')

  // The log answers a question: what did this person do?
  await r.go(`/administration/audit-log?actor=${ruth.id}`)
  await r.b.waitFor(`(() => { const rows = [...document.querySelectorAll('tr[data-seq]')]; return rows.length > 0 && rows.every((x) => x.innerText.includes(${js(ruth.email)})) })()`, { label: 'only what Ruth did' })
  check('narrowed to one person, it shows only what they did', true)
}

async function maintenance() {
  const o = await owner()
  const dana = await person('dana')
  const d = await s.browser('Dana')
  await d.signIn(dana)
  await d.go('/files')
  await d.shows('[data-testid=files]')
  const NOTE = `Back at noon (${TAG}).`
  try {
    await o.go('/administration/settings')
    await o.tap('#maintenance')
    await o.fill('#maintenance-note', NOTE)
    await o.clickInWindow(T('admin.maintenance.start'))
    await o.see(T('admin.maintenance.isOn'))
    same('the server is closed', sql('select maintenance from company'), 't')
    await d.go('/files/shared')
    await d.shows('[data-testid=maintenance-gate]')
    await d.see(NOTE)
    await d.shot('member')
    const v = await s.browser('visitor')
    await v.open('/login')
    await v.shows('[data-testid=maintenance]')
    await v.see(NOTE)
    await v.shot('sign-in')
    same('a member can’t sign in meanwhile', (await d.get('/items/recent')).status, 503)
    await o.go('/files')
    await o.shows('[data-testid=files]')
    check('the owner goes on working', await o.count('[data-testid=maintenance-gate]') === 0)

    await o.go('/administration/settings')
    await o.tap('#maintenance')
    await o.clickInWindow(T('admin.maintenance.end'))
    await o.see(T('admin.maintenance.isOff'))
  } finally {
    must('open the server', await (await ownerApi()).req('PUT', '/admin/company/maintenance', { on: false, note: '' }))
  }
  await d.click(T('gate.checkAgain'))
  await d.gone('[data-testid=maintenance-gate]')
  same('open again, she is where she was', await d.path(), '/files/shared')
}

await s.run({ accounts, rules, audit, maintenance })
