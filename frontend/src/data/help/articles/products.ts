import type { HelpArticle } from '../types'

// The Vault, Workspace, Backup and AVIkeep AI.

export const productArticles: HelpArticle[] = [
  // ── Vault ──
  {
    id: 'vault-getting-started',
    topic: 'vault',
    title: 'Get started with the Vault',
    summary: 'A locked place for passwords, notes and codes that only you can read.',
    popular: true,
    keywords: ['password manager', 'vault', 'save password', 'secure note', 'api key', 'folders', 'favorites', 'authenticator'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open **Vault** and choose a PIN of 6 to 12 digits.',
          'Choose **Add item**: a **Login**, a **Secure note**, an **API key**, an **OTP code**, a **Secure File** with free text, or a **Recovery Key**.',
          'Choose **Lock** when you are done. The Vault also locks itself after a while without use.',
        ],
      },
      { type: 'p', text: 'Sort things with folders, and mark what you need often as a favorite. The tab **Authenticator** shows your one-time codes, the tab **Confidential spaces** the spaces you share with a few people.' },
      { type: 'note', tone: 'info', text: 'Everything is encrypted in your browser, the names of the items too. If you lose your password and your recovery key, nobody can open the Vault again.' },
    ],
    action: { kind: 'route', label: 'Open the Vault', to: '/vault' },
    related: ['vault-pin', 'confidential-spaces', 'vault-health'],
  },
  {
    id: 'vault-pin',
    topic: 'vault',
    title: 'Your Vault PIN, and when the Vault locks',
    summary: 'What happens after wrong PINs, and how to set a new one.',
    keywords: ['pin', 'forgot pin', 'change pin', 'vault locked', 'auto lock', 'wrong pin', 'reset pin'],
    blocks: [
      { type: 'p', text: 'The server counts wrong PINs. After 5 in a row you have to wait, a little longer each time. After 10 the PIN stops working until you set a new one. Nothing is deleted.' },
      { type: 'p', text: 'To set a new PIN, choose **Forgot PIN?** and confirm with your account password, and a code from your authenticator app if two-factor is on.' },
      { type: 'p', text: '**Vault security** in the Vault has more:' },
      {
        type: 'list',
        items: [
          '**Lock after inactivity**: after how many minutes the Vault locks by itself.',
          '**Ask for an authenticator code**: opening the Vault then needs a code from your app as well as the PIN.',
          '**Lock on all devices**: closes the Vault everywhere, for example after you lost a laptop.',
        ],
      },
      { type: 'note', tone: 'tip', text: 'A longer PIN is much harder to guess. Dates and rows of digits such as 123456 are refused.' },
    ],
    action: { kind: 'route', label: 'Open the Vault', to: '/vault' },
    related: ['vault-getting-started', 'vault-locked-screen', 'vault-warnings'],
  },
  {
    id: 'vault-health',
    topic: 'vault',
    title: 'Vault Health and the Security Assistant',
    summary: 'Find weak, reused and old passwords, and fix them.',
    keywords: ['health', 'score', 'weak password', 'reused password', 'old password', 'generator', 'strong password', 'audit'],
    blocks: [
      { type: 'p', text: '**Vault Health** gives your logins a score out of 100 and flags passwords that are **Weak**, **Reused** or **Old**. Select a flag to see the items behind it.' },
      { type: 'p', text: 'The **Security Assistant** turns this into a short list of what to fix first. It runs entirely on your device: nothing from your vault is sent anywhere to compute it.' },
      { type: 'p', text: 'Use the **Generator** to create strong, unique passwords when you update them.' },
    ],
    action: { kind: 'route', label: 'Open the Vault', to: '/vault' },
    related: ['vault-getting-started', 'vault-copy-safely'],
  },
  {
    id: 'vault-import-export',
    topic: 'vault',
    title: 'Bring passwords in, or take them out',
    summary: 'Import from another password manager, or save your own copy.',
    keywords: ['import passwords', 'export passwords', 'bitwarden', '1password', 'chrome', 'csv', 'backup vault'],
    blocks: [
      { type: 'p', text: 'Choose **Import / Export** in the Vault. You can import a CSV file from Chrome, Bitwarden or 1Password, or a file exported from AVIkeep. It is read on your device.' },
      { type: 'note', tone: 'warning', text: 'Exported files are plain text: whoever opens one can read every password. Delete it as soon as you no longer need it.' },
    ],
    action: { kind: 'route', label: 'Open the Vault', to: '/vault' },
    related: ['vault-getting-started', 'download-your-data'],
  },
  {
    id: 'vault-copy-safely',
    topic: 'vault',
    title: 'Copy passwords and one-time codes safely',
    summary: 'Copied secrets are cleared from your clipboard automatically.',
    keywords: ['copy', 'clipboard', 'paste', 'otp', 'totp code', 'one time code', 'qr'],
    blocks: [
      { type: 'p', text: 'When you copy a password or a code from the vault, AVIkeep clears your clipboard 25 seconds later, so it doesn’t linger where other apps can read it.' },
      { type: 'p', text: 'For an **OTP code** item, add the secret by pasting it or with **Import QR code image**, and the vault shows the current code, ready to copy.' },
    ],
    action: { kind: 'route', label: 'Open the Vault', to: '/vault' },
    related: ['vault-getting-started', 'vault-health'],
  },
  {
    id: 'confidential-spaces',
    topic: 'vault',
    title: 'Confidential spaces for salaries, contracts and personnel files',
    summary: 'Folders that only the people you name can open. Administrators can’t.',
    popular: true,
    keywords: ['salary', 'payroll', 'hr', 'contracts', 'confidential', 'secret files', 'finance', 'private folder', 'personnel'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open **Vault**, unlock it and choose **Confidential spaces**.',
          'Choose **New confidential space** and give it a name. Only members can read the name.',
          'Upload files there and add the people who may see them.',
        ],
      },
      { type: 'p', text: 'Files, names and folders are encrypted in the browser. The server and its administrators only see that a space exists, how big it is and who its members are. The space has its own Trash, versions and a history of who opened what.' },
      { type: 'note', tone: 'warning', text: 'If every member loses access, nobody can recover what is in the space. Name at least two managers.' },
      { type: 'note', tone: 'info', text: 'Something confidential already lies in your files? Download it, upload it into the space, and delete the original for good. Copies in the server’s backups disappear only when those backups expire.' },
    ],
    action: { kind: 'route', label: 'Open the Vault', to: '/vault' },
    related: ['confidential-space-members', 'how-encryption-works', 'vault-warnings'],
  },
  {
    id: 'confidential-space-members',
    topic: 'vault',
    title: 'Give people access to a confidential space',
    summary: 'Add members, make sure it is really them, and take access away again.',
    keywords: ['member', 'add', 'remove', 'security number', 'safety number', 'verify', 'manager', 'access'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open the space, choose **Members**, then **Add person**.',
          'Choose the person. They need to have opened their own Vault once.',
          'Compare the security number with them, in person or by phone. If both of you see the same one, nobody is in between.',
          'Choose what they may do: **Can view**, **Can edit** or **Can manage**.',
        ],
      },
      { type: 'p', text: 'New members can open everything in the space, earlier versions included. If you remove somebody, they lose access at once and the space gets a new key. What they opened or downloaded before may still be with them.' },
      { type: 'note', tone: 'warning', text: 'The number of somebody you know has changed? They may have started over after a lost password, or somebody is trying to read along. Ask them before you accept it.' },
    ],
    action: { kind: 'route', label: 'Open the Vault', to: '/vault' },
    related: ['confidential-spaces', 'vault-warnings'],
  },
  {
    id: 'vault-warnings',
    topic: 'vault',
    title: 'A warning in the Vault or a confidential space',
    summary: 'AVIkeep checks that nobody changed anything behind your back. This is what the messages mean.',
    keywords: ['warning', 'tampering', 'changed outside', 'older version', 'signature', 'integrity', 'restored from backup'],
    blocks: [
      {
        type: 'list',
        items: [
          '**Your Vault was changed outside AVIkeep**, or **What is in this space does not fit its signature**: something was changed, removed or put back that no device of yours, or of a member, has signed.',
          '**Your Vault was turned back to an older version**, or **This space is older than when you last saw it**: the server holds an older state than you have seen before.',
        ],
      },
      { type: 'p', text: 'Has your server just been restored from a backup? Ask the administrator. Then this is the usual reason, and you can accept the state after you have looked through it. What was added since that backup is missing.' },
      { type: 'note', tone: 'warning', text: 'Nobody restored anything? Don’t accept it. Don’t rely on the items named in the message, and tell your administrator.' },
    ],
    action: { kind: 'route', label: 'Open the Vault', to: '/vault' },
    related: ['vault-pin', 'confidential-spaces'],
  },
  // ── Workspace ──
  {
    id: 'workspace-create',
    topic: 'workspace',
    title: 'Write documents, spreadsheets and presentations',
    summary: 'Private by default: only you can read them until you share.',
    popular: true,
    keywords: ['document', 'spreadsheet', 'presentation', 'slides', 'write', 'create', 'template', 'powerpoint', 'present', 'version'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open **Workspace** and choose **Blank document**, **Blank spreadsheet** or **Blank presentation**, or a template.',
          'Give it a name and start writing. It saves by itself.',
        ],
      },
      { type: 'p', text: 'Earlier versions are kept, and you can go back to one. In presentations, **Present** shows the slides full screen, and you can download them as a PowerPoint file.' },
      { type: 'note', tone: 'warning', text: 'The Workspace has no Trash: a deleted document is gone for good, with all its versions.' },
    ],
    action: { kind: 'route', label: 'Open Workspace', to: '/workspace' },
    related: ['workspace-share', 'workspace-import-office'],
  },
  {
    id: 'workspace-share',
    topic: 'workspace',
    title: 'Share a private document',
    summary: 'The person gets a key of their own, made in your browser.',
    keywords: ['share document', 'collaborate', 'editor', 'viewer', 'security number', 'co-edit'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open the document’s menu and choose **Share**.',
          'Enter the name or address of a colleague, and choose **Can view** or **Can edit**.',
          'The first time, compare the security number with them, by phone or in person. If both of you see the same one, nobody is in between.',
        ],
      },
      { type: 'p', text: 'They find the document under **Shared**. It stays end-to-end encrypted: the server can’t read it now either.' },
    ],
    action: { kind: 'route', label: 'Open Workspace', to: '/workspace' },
    related: ['workspace-invitations', 'workspace-remove-access', 'workspace-conflicts'],
  },
  {
    id: 'workspace-remove-access',
    topic: 'workspace',
    title: 'Remove someone’s access to a document',
    summary: 'Choose between removing access and also changing the key.',
    keywords: ['remove access', 'unshare', 'revoke', 'key rotation', 'stop sharing document'],
    blocks: [
      { type: 'p', text: 'In **Share**, remove the person and choose one of two options:' },
      {
        type: 'list',
        items: [
          '**Remove and change the key**: they cannot read this document or any future change to it. Everyone still on the list gets the new key automatically.',
          '**Just remove access**: faster, but they keep the key to what is in the document now.',
        ],
      },
      { type: 'note', tone: 'tip', text: 'If the person may have kept a copy you are worried about, use **Remove and change the key**.' },
    ],
    action: { kind: 'route', label: 'Open Workspace', to: '/workspace' },
    related: ['workspace-share'],
  },
  {
    id: 'workspace-invitations',
    topic: 'workspace',
    title: 'Share with somebody who isn’t ready yet',
    summary: 'An invitation link works for one person, once, for 7 days.',
    keywords: ['invite', 'invitation', 'link', 'external', 'new colleague', 'no account', 'expired invitation'],
    blocks: [
      { type: 'p', text: 'Somebody who has never opened the Workspace, or has no account yet, has no key you could share with. Then the window for sharing offers **Create an invitation link**.' },
      {
        type: 'list',
        items: [
          'Copy the link at once: it is shown only this time. The key to the document is in it, so send it only to the person it is meant for.',
          'It works only with an account for exactly that email address. Accounts are made by the administrator.',
          '**Cancel invitation** in the same window makes it useless.',
        ],
      },
    ],
    action: { kind: 'route', label: 'Open Workspace', to: '/workspace' },
    related: ['workspace-share', 'admin-people'],
  },
  {
    id: 'workspace-import-office',
    topic: 'workspace',
    title: 'Open Word, Excel and PowerPoint files',
    summary: 'Choose the private editor or an exact copy in the Office editor.',
    keywords: ['import', 'docx', 'xlsx', 'pptx', 'word', 'excel', 'powerpoint', 'office', 'onlyoffice', 'convert'],
    blocks: [
      { type: 'p', text: 'In Workspace, choose **Import** and pick a Word, Excel, PowerPoint, text, Markdown or CSV file. For Office files you choose how it is edited:' },
      {
        type: 'list',
        items: [
          '**Private editor** (recommended): end-to-end encrypted. The file is read in your browser and only encrypted data reaches the server. Layout, pictures, shapes, tables and notes are kept; animations, charts, video and macros are not.',
          '**Office editor, exact copy**: your original file opens exactly as in Office, but the server can read this document. You can return it to end-to-end encryption later.',
        ],
      },
      { type: 'p', text: 'Older formats (.doc, .xls, .ppt) can’t be imported: save them as .docx, .xlsx or .pptx first.' },
    ],
    action: { kind: 'route', label: 'Open Workspace', to: '/workspace' },
    related: ['workspace-create'],
  },
  {
    id: 'workspace-conflicts',
    topic: 'workspace',
    title: '“Someone else saved first”',
    summary: 'What to do when two people change a document at the same time.',
    keywords: ['conflict', 'someone else saved', 'overwrite', 'lost changes', 'version'],
    blocks: [
      { type: 'p', text: 'Your changes are still there: nothing was lost. Choose **Keep my changes** to make your version the current one, or **Load their version**. The other version is kept in the document’s history either way.' },
    ],
    action: { kind: 'route', label: 'Open Workspace', to: '/workspace' },
    related: ['workspace-share'],
  },
  // ── Backup ──
  {
    id: 'backup-create-plan',
    topic: 'backup',
    title: 'Back up a folder from your computer',
    summary: 'Encrypted, versioned backups that run on a schedule.',
    popular: true,
    keywords: ['backup', 'back up', 'schedule', 'folder backup', 'automatic backup', 'sync'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open **Backup** in the rail and choose **Create a backup plan**.',
          'Choose the folder to back up.',
          'Choose when it runs: manually, hourly, daily or weekly.',
        ],
      },
      { type: 'p', text: 'Every version is encrypted on your device before it is uploaded. After each run, a sample of files is test-restored and checked, so you know the backup works before you need it.' },
      { type: 'note', tone: 'info', text: 'Scheduled backups need Chrome, Edge or Opera on a computer, with AVIkeep open in a tab. In other browsers a backup runs only when you start it and choose the folder.' },
    ],
    action: { kind: 'route', label: 'Open Backup', to: '/backup' },
    related: ['backup-restore', 'backup-protection'],
  },
  {
    id: 'backup-restore',
    topic: 'backup',
    title: 'Restore files from a backup',
    summary: 'Get back one file, a whole folder, or an older version.',
    keywords: ['restore', 'recover files', 'previous version', 'old version', 'zip', 'another computer'],
    blocks: [
      { type: 'p', text: 'Open the plan, pick a version and restore it **Into a folder on this device**, **As a ZIP file**, or one file at a time. A new folder is always created, so a restore never overwrites the files you have now.' },
      { type: 'p', text: 'From another computer you can browse and restore a plan’s versions. To move the plan there, choose **Back up a folder from this device instead**: it then stops running on the first computer.' },
    ],
    action: { kind: 'route', label: 'Open Backup', to: '/backup' },
    related: ['backup-create-plan', 'backup-protection'],
  },
  {
    id: 'backup-protection',
    topic: 'backup',
    title: 'Ransomware guard, locks and versions',
    summary: 'How Backup keeps a good copy even when something goes wrong.',
    keywords: ['ransomware', 'guard', 'lock', 'retention', 'versions to keep', 'immutable'],
    blocks: [
      {
        type: 'list',
        items: [
          '**Ransomware guard**: if files suddenly look encrypted or vanish, the run stops before anything is saved and your last good backup is pinned. If the changes were yours, choose **These changes are mine: save them**.',
          '**Backup lock**: each new version can be locked for a period. Nobody can delete it during that time, not even with your password. Locked versions keep using storage until the lock ends.',
          '**Versions to keep**: older versions are thinned out over time; the newest and locked versions are always kept.',
        ],
      },
    ],
    action: { kind: 'route', label: 'Open Backup', to: '/backup' },
    related: ['backup-create-plan', 'free-up-space'],
  },
  // ── AVIkeep AI ──
  {
    id: 'ai-getting-started',
    topic: 'ai',
    title: 'Work with the assistant',
    summary: 'Ask questions, or let it work on your files and documents.',
    keywords: ['ai', 'assistant', 'agent', 'xwork', 'chat', 'model', 'claude', 'gpt', 'gemini', 'ollama', 'no model available'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open **AI**, choose a model and write what you need.',
          'For questions, use **Chat**. With **Agent** it can also find, sort, write and change things in your files and documents.',
          'It asks before it sees your files or documents, and shows each change before you approve it. Many changes can be undone afterwards.',
        ],
      },
      { type: 'p', text: '**XWork** is a second agent for larger work with documents. It makes small changes at once, each with **Undo**, and asks before anything bigger.' },
      { type: 'note', tone: 'warning', text: 'An assistant can be wrong. Check what matters.' },
      { type: 'note', tone: 'info', text: 'The list of models is empty? Then none is set up on this server, or your company doesn’t allow AI of other companies. Ask your administrator.' },
    ],
    action: { kind: 'route', label: 'Open AVIkeep AI', to: '/assistant' },
    related: ['ai-privacy'],
  },
  {
    id: 'ai-privacy',
    topic: 'ai',
    title: 'What the assistant sees, and where it goes',
    summary: 'You decide what a model gets to read.',
    popular: true,
    keywords: ['ai privacy', 'data', 'third party', 'anthropic', 'openai', 'google', 'training', 'local model', 'who sees my chats'],
    blocks: [
      {
        type: 'list',
        items: [
          'A model on this server keeps everything on this server. The model’s name says so.',
          'A model of another company, such as Claude, GPT or Gemini, gets your messages and what you share in the conversation. That works only if your company allows it; on a new server it is off.',
          'Before your files or documents are read, you are asked, in every conversation.',
          'It never sees your Vault or a confidential space.',
        ],
      },
      { type: 'p', text: 'Saved conversations are end-to-end encrypted. Deleting one removes it for good.' },
    ],
    action: { kind: 'route', label: 'Open AVIkeep AI', to: '/assistant' },
    related: ['ai-getting-started', 'how-encryption-works', 'what-administrators-can-see'],
  },
]
