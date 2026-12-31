// Starts the Office editor for the page around this frame
// (src/components/workspace/editors/OfficeEditor.tsx).
//
// The editor is another program, and what it shows was made by other people. The
// web server therefore tells the browser to treat this page and the editor as
// strangers (`sandbox` in nginx.conf): they belong to no address, so nothing in
// here can read what the app keeps, its keys least of all. The two only send
// each other the few words below. Every session gets a new frame, and with it
// the editor's program as the service has it now: its address changes with
// every restart.
'use strict'

const say = (what) => window.parent.postMessage({ office: what }, '*')

let started = false
window.addEventListener('message', ({ source, data }) => {
  if (source !== window.parent || started || typeof data?.api !== 'string') return
  started = true
  const program = document.createElement('script')
  program.src = data.api
  program.onerror = () => say('unavailable')
  program.onload = () => {
    if (!window.DocsAPI) return say('unavailable')
    const outdated = () => say('outdated')
    const editor = {}
    window.DocsAPI.DocEditor.call(editor, 'editor', {
      ...data.config,
      width: '100%',
      height: '100%',
      events: {
        onAppReady: () => say('shown'),
        onDocumentReady: () => say('open'),
        onDocumentStateChange: (e) => { if (e?.data) say('edited') },
        // -18: the connection is lost, and nothing that is typed is kept.
        onWarning: (e) => { if (e?.data?.warningCode === -18) say('lost') },
        onError: () => say('broken'),
        onOutdatedVersion: outdated,
        onRequestRefreshFile: outdated,
      },
    })
    // Its two halves, one on this page and one in a frame of its own, listen to
    // each other by address. Here that is "null", the word for none.
    editor.frameOrigin = 'null'
    const half = document.querySelector('iframe')
    half.src = half.src.replace(/([?&]parentOrigin=)[^&]*/, '$1null')
  }
  document.head.append(program)
})

say('waiting')
