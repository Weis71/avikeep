/** Whether something can be an email address, before the server is asked. The
 *  server has the last word (EMAIL_INVALID). A name without a dot is fine: a
 *  company's own network may use such addresses. */
export function looksLikeEmail(text: string): boolean {
  return text.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(text)
}
