/** Pages for people who are not signed in. /s is compared whole: /settings and
 *  /support begin the same way. */
export function isPublicPage(pathname: string): boolean {
  return ['/login', '/setup', '/s'].includes(pathname) || pathname.startsWith('/i/')
}
