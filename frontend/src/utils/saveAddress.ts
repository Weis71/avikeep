/** Lets the browser fetch and save an address. The name comes with the answer;
 *  a refusal does not replace the page. */
export function saveAddress(address: string): void {
  const a = document.createElement('a')
  a.href = address
  a.download = ''
  document.body.append(a)
  a.click()
  a.remove()
}
