// nginx puts this first into every page of the Office editor.
//
// Those pages belong to no address (office-frame.js says why), and a browser
// starts a background program, a Worker, only from a page of the same address.
// The spell checker is one, and without it the editor would not open at all. So
// each is started from a few lines made right here, which then load it.
'use strict'
{
  /** Runs in the worker. What it asks for is meant relative to the program, not to these lines. */
  const start = (address) => {
    const here = new URL(address)
    const full = (a) => new URL(a, here).href
    const { fetch, importScripts } = self
    const { open } = XMLHttpRequest.prototype
    Object.defineProperty(self, 'location', { value: here })
    self.fetch = (what, options) => fetch(typeof what === 'string' ? full(what) : what, options)
    self.importScripts = (...programs) => importScripts(...programs.map(full))
    XMLHttpRequest.prototype.open = function (method, what, ...rest) { return open.call(this, method, full(what), ...rest) }
    self.importScripts(address)
  }
  const Ours = window.Worker
  window.Worker = class extends Ours {
    constructor(address, options) {
      const lines = `(${start})(${JSON.stringify(new URL(address, document.baseURI).href)})`
      super(URL.createObjectURL(new Blob([lines], { type: 'text/javascript' })), options)
    }
  }
  // Shared between pages, which these can't be. The editor does without.
  delete window.SharedWorker
}
