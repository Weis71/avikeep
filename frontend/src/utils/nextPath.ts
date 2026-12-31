/**
 * Where to land after signing in: `/login?next=/files/<space>` brings somebody
 * who followed a link to a folder, or an invitation, back to it.
 *
 * Only paths of this site are honoured. A value beginning with two slashes, or
 * a slash and a backslash, which browsers read as the same, is an address on
 * ANOTHER site: accepting one would lend this sign-in page to phishing. The
 * same goes for characters browsers drop from an address (tabs, line breaks),
 * behind which a second slash could hide.
 *
 * Read it while the address still has the parameter: once a session exists,
 * the visitor is moved off /login and the query is gone.
 */
export function safeNextPath(search: string = typeof window === 'undefined' ? '' : window.location.search): string {
  try {
    const next = new URLSearchParams(search).get('next')
    if (!next || !next.startsWith('/')) return '/'
    // eslint-disable-next-line no-control-regex
    if (/^\/[/\\]/.test(next) || /[\u0000-\u001f\u007f]/.test(next)) return '/'
    return next
  } catch {
    return '/'
  }
}

/** The thing an address points at. Words stand behind the # as well (a search),
 *  and stay out of a query, which servers write into their logs. */
const THING = /^#[0-9a-f-]{36}$/

/** What /login needs to come back to where somebody is; "" for the start page. */
export function nextParam({ pathname, search, hash }: { pathname: string; search: string; hash: string }): string {
  const here = pathname + search + (THING.test(hash) ? hash : '')
  return here === '/' ? '' : `?next=${encodeURIComponent(here)}`
}
