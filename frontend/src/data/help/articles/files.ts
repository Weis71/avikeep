import type { HelpArticle } from '../types'

// Files, sharing and storage.

export const filesArticles: HelpArticle[] = [
  // ── Files ──
  {
    id: 'upload-files',
    topic: 'files',
    title: 'Upload files and folders',
    summary: 'Drop them on the page, or use the Upload button.',
    popular: true,
    keywords: ['upload', 'add files', 'drag and drop', 'folder', 'large file', 'pause', 'resume'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open **Files** and go to the folder where they belong.',
          'Drop files or folders on the page, or choose **Upload** and then **Upload files** or **Upload a folder**.',
          'If a name is already taken, choose **Keep both**, **Replace** or **Skip**. With **Replace**, the old file is kept as an earlier version.',
        ],
      },
      { type: 'p', text: 'If the connection breaks, the upload goes on where it stopped. A file can have up to 10 GB, unless your company has set another limit.' },
      { type: 'note', tone: 'info', text: 'Salaries, contracts and other confidential things belong in a confidential space in the **Vault**, not here.' },
    ],
    action: { kind: 'route', label: 'Go to Files', to: '/files' },
    related: ['import-from-another-cloud', 'share-with-colleagues', 'upload-failed'],
  },
  {
    id: 'organize-files',
    topic: 'files',
    title: 'Keep your files in order',
    summary: 'Folders, moving, copying, renaming and favorites.',
    keywords: ['move', 'copy', 'rename', 'folder', 'star', 'favorite', 'organize', 'select several'],
    blocks: [
      {
        type: 'list',
        items: [
          '**New folder** makes a folder where you are.',
          'The menu of a file or folder has **Move to**, **Copy to** and **Rename**. To do this for several at once, select them first.',
          '**Star** puts something into **Favorites**, so you find it quickly.',
        ],
      },
      { type: 'note', tone: 'warning', text: 'Moving something into another place, for example from your own files into a team folder, ends its sharing and its public links. From then on, the people of the new place have access.' },
    ],
    action: { kind: 'route', label: 'Go to Files', to: '/files' },
    related: ['find-files', 'delete-and-restore', 'share-with-colleagues'],
  },
  {
    id: 'find-files',
    topic: 'files',
    title: 'Find a file',
    summary: 'Search by name, or look through one kind of file.',
    keywords: ['search', 'find', 'filter', 'type', 'documents', 'photos', 'videos', 'lost file'],
    blocks: [
      { type: 'p', text: 'Type part of the name into the search field at the top. It looks in your own files, your team folders and what is shared with you.' },
      { type: 'p', text: 'On the left you can also list all documents, images, videos or audio files. **Favorites** holds what you starred.' },
      { type: 'note', tone: 'info', text: 'The search looks at names only, not at what is written inside a file.' },
    ],
    action: { kind: 'route', label: 'Go to Files', to: '/files' },
    related: ['organize-files', 'space-lens'],
  },
  {
    id: 'preview-and-download',
    topic: 'files',
    title: 'Look at a file or download it',
    summary: 'Open it here, or save it on your computer.',
    keywords: ['preview', 'open', 'view', 'download', 'save', 'zip', 'details', 'play video', 'pdf'],
    blocks: [
      { type: 'p', text: 'Click a file to look at it. Pictures, videos, sound, PDF and text files open here; others you can download.' },
      { type: 'p', text: '**Download** in the menu of a file or folder saves it on your computer. A folder, or several selected files, comes as one ZIP file.' },
      { type: 'p', text: '**Details** shows size, place, who changed it last, its earlier versions and what happened to it.' },
    ],
    action: { kind: 'route', label: 'Go to Files', to: '/files' },
    related: ['file-versions', 'organize-files'],
  },
  {
    id: 'delete-and-restore',
    topic: 'files',
    title: 'Delete files and get them back',
    summary: 'Deleted files wait in the Trash before they are gone for good.',
    popular: true,
    keywords: ['delete', 'trash', 'restore', 'recover', 'undelete', 'bin', 'empty trash', 'deleted by mistake'],
    blocks: [
      { type: 'p', text: '**Move to Trash** puts a file or folder into the **Trash**. Nobody can open it there, and its public links stop working.' },
      { type: 'p', text: 'To get it back, open the Trash and choose **Restore**. It returns to its place, with its sharing and its links.' },
      { type: 'p', text: 'Things stay in the Trash for 30 days unless your company chose another time, and use storage until then. **Delete for good** frees the space now.' },
      { type: 'note', tone: 'warning', text: 'What is deleted for good can’t be brought back here. Only a backup of the whole server might still have it.' },
      { type: 'note', tone: 'info', text: 'A team folder has a Trash of its own. Choose it at the top, under **Trash of**.' },
    ],
    action: { kind: 'route', label: 'Open Trash', to: '/files/trash' },
    related: ['file-versions', 'free-up-space'],
  },
  {
    id: 'import-from-another-cloud',
    topic: 'files',
    title: 'Bring your files from another cloud',
    summary: 'Import a whole folder or a ZIP file, with everything in it.',
    keywords: ['google drive', 'dropbox', 'onedrive', 'mega', 'nextcloud', 'migrate', 'import', 'zip', 'move from another cloud'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Download your files from Google Drive, Dropbox or another service, or use the folder that service keeps on your computer.',
          'Go to the folder where they belong and choose **Import**.',
          'Choose **A folder** or **A ZIP file**, look at what was found, and choose **Start import**.',
        ],
      },
      { type: 'p', text: 'Folders inside stay as they are. At the end a report lists every file that couldn’t be imported, and why. Nothing is deleted at the old place.' },
    ],
    action: { kind: 'route', label: 'Go to Files', to: '/files' },
    related: ['upload-files', 'storage-quota'],
  },
  {
    id: 'file-versions',
    topic: 'files',
    title: 'Go back to an earlier version of a file',
    summary: 'When a file is replaced, the one before is kept.',
    keywords: ['version', 'previous version', 'old version', 'history', 'overwritten', 'undo', 'replaced'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open the menu of the file and choose **Details**, then **Versions**.',
          'Download an earlier version, or bring it back. The one you have now then becomes an earlier version itself.',
        ],
      },
      { type: 'p', text: 'Usually the last 10 versions are kept; your company can set another number. They count towards storage, and you can delete single ones for good.' },
    ],
    action: { kind: 'route', label: 'Go to Files', to: '/files' },
    related: ['upload-files', 'delete-and-restore', 'storage-quota'],
  },
  {
    id: 'team-folders',
    topic: 'files',
    title: 'Team folders',
    summary: 'Folders that belong to the company, not to one person.',
    keywords: ['team', 'shared folder', 'group folder', 'department', 'company folder', 'roles', 'permissions'],
    blocks: [
      { type: 'p', text: 'You find yours on the left, under **Team folders**. What is in them stays when somebody leaves, and has its own storage limit.' },
      {
        type: 'list',
        items: [
          '**Can view**: open and download.',
          '**Can edit**: also upload, change and move to the Trash.',
          '**Can manage**: also give access, make public links and delete for good.',
        ],
      },
      { type: 'p', text: 'A new team folder is made by an administrator, who also names its managers. The managers then decide who gets in, with **Share**.' },
      { type: 'note', tone: 'info', text: 'Administrators can open team folders with a reason. For salaries and other confidential things, use a confidential space in the **Vault**.' },
    ],
    action: { kind: 'route', label: 'Go to Files', to: '/files' },
    related: ['share-with-colleagues', 'admin-people', 'what-administrators-can-see'],
  },
  // ── Sharing ──
  {
    id: 'share-a-secure-link',
    topic: 'sharing',
    title: 'Send a public link to somebody outside',
    summary: 'Whoever has the link can open the file or folder, without an account.',
    popular: true,
    keywords: ['public link', 'share link', 'external', 'send file', 'password', 'expiry', 'download limit', 'customer', 'guest'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open the menu of the file or folder and choose **Share**, then **Public links**.',
          'Choose **New link**. You can set a password, an end date and a number of downloads, or allow viewing only.',
          'Choose **Make link**, copy the address and send it.',
        ],
      },
      { type: 'note', tone: 'warning', text: 'A link works for everybody it is passed on to. Set a password and an end date, and send the password another way than the link.' },
      { type: 'note', tone: 'info', text: 'Your company can require a password or an end date, ask for an administrator’s approval first, or turn public links off. For colleagues, share with them directly instead.' },
    ],
    action: { kind: 'route', label: 'Go to Files', to: '/files' },
    related: ['manage-shared-links', 'share-link-not-working', 'share-with-colleagues'],
  },
  {
    id: 'manage-shared-links',
    topic: 'sharing',
    title: 'See, change or remove your public links',
    summary: 'All links you made are in one list.',
    keywords: ['revoke link', 'delete link', 'stop sharing', 'statistics', 'downloads', 'link password', 'change expiry'],
    blocks: [
      { type: 'p', text: 'Open **Shared → Public links** in Files. There you can copy the address of a link again at any time.' },
      {
        type: 'list',
        items: [
          '**Change the link’s settings**: another password, end date or number of downloads.',
          '**Who used the link**: when it was opened, and what was downloaded.',
          '**Remove link**: it stops working at once and can’t be brought back.',
        ],
      },
      { type: 'note', tone: 'info', text: 'Administrators see which links exist and can remove them.' },
    ],
    action: { kind: 'route', label: 'Open Shared Links', to: '/files/shared/links' },
    related: ['share-a-secure-link', 'share-link-not-working', 'share-with-colleagues'],
  },
  {
    id: 'share-link-not-working',
    topic: 'sharing',
    title: 'A public link doesn’t open',
    summary: 'What the page says, and what to do about it.',
    keywords: ['link broken', 'expired', 'not found', 'invalid link', 'link password', 'can\'t open link'],
    blocks: [
      {
        type: 'list',
        items: [
          '**This link has expired**: its end date has passed.',
          '**This link is used up**: all allowed downloads were used.',
          '**This link isn’t open yet**: an administrator still has to approve it.',
          '**This link doesn’t work**: part of the address is missing, the link was removed, or the file is in the Trash.',
        ],
      },
      { type: 'p', text: 'You received the link? Ask whoever sent it for a new one. You made it? Find it under **Shared → Public links** and change its end date or number of downloads, or make a new one.' },
    ],
    action: { kind: 'troubleshoot', label: 'Get guided help', id: 'share-link' },
    related: ['manage-shared-links', 'share-a-secure-link'],
  },
  {
    id: 'share-with-colleagues',
    topic: 'sharing',
    title: 'Share with colleagues',
    summary: 'Give a person, a group or everybody at your company access to a file or folder.',
    popular: true,
    keywords: ['share', 'colleague', 'access', 'permission', 'group', 'give access', 'collaborate', 'stop sharing'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open the menu of the file or folder and choose **Share**, then **People**.',
          'Find people or groups under **Add people or groups**.',
          'Choose what they may do: **Can view**, **Can edit** or **Can manage**.',
        ],
      },
      { type: 'p', text: 'They get a message and find it under **Shared**. What you share yourself is listed there under **By me**. In the same window you can change the access or take it away at any time.' },
      { type: 'p', text: 'Whoever has access to a folder also has it to everything inside, including what is added later.' },
    ],
    action: { kind: 'route', label: 'Go to Files', to: '/files' },
    related: ['team-folders', 'share-a-secure-link', 'manage-shared-links'],
  },
  // ── Storage ──
  {
    id: 'storage-quota',
    topic: 'storage',
    title: 'What counts towards your storage',
    summary: 'The bar on the left shows how much of your storage is used.',
    keywords: ['storage', 'quota', 'limit', 'full', 'space used', 'how much', 'more storage'],
    blocks: [
      {
        type: 'list',
        items: [
          'Your files, also those in the Trash, and their earlier versions.',
          'The backups of folders on your computer.',
          'Your Workspace documents and your AI conversations.',
        ],
      },
      { type: 'p', text: 'Not counted: your Vault, what others share with you, and team folders. Team folders and confidential spaces have limits of their own.' },
      { type: 'p', text: 'If it is full, uploads stop until there is room again. An administrator can give you more.' },
    ],
    action: { kind: 'route', label: 'Open Space Lens', to: '/lens' },
    related: ['free-up-space', 'space-lens'],
  },
  {
    id: 'space-lens',
    topic: 'storage',
    title: 'See what uses your storage',
    summary: 'Space Lens shows where the space goes.',
    keywords: ['space lens', 'insights', 'analytics', 'treemap', 'storage map', 'forecast', 'csv', 'largest files'],
    blocks: [
      {
        type: 'list',
        items: [
          '**Overview**: kinds of files, how fast it grows and when it will be full.',
          '**Map**: folders and files as tiles. The bigger the tile, the more space it uses.',
          '**Clean up**: the Trash, duplicates, large files and files nobody has changed for long.',
        ],
      },
      { type: 'p', text: '**Export CSV** saves the numbers as a table.' },
    ],
    action: { kind: 'route', label: 'Open Space Lens', to: '/lens' },
    related: ['free-up-space', 'storage-quota'],
  },
  {
    id: 'free-up-space',
    topic: 'storage',
    title: 'Free up space',
    summary: 'Find what can go, and get the space back.',
    keywords: ['clean up', 'delete large files', 'duplicates', 'storage full', 'empty trash', 'make room'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open **Lens** and go to **Clean up**.',
          'Look through **Duplicates**, **Large files** and **Old files**. For duplicates, **Select suggested** marks the extra copies.',
          'Choose **Move to Trash**. The space is free once the files have left the Trash: choose **Empty Trash** if you need it now.',
        ],
      },
      { type: 'note', tone: 'info', text: 'Space Lens never selects starred or shared files for you, and removes nothing by itself. Files count as duplicates when name and size are the same, so look before you delete.' },
    ],
    action: { kind: 'route', label: 'Open Space Lens', to: '/lens' },
    related: ['space-lens', 'delete-and-restore', 'storage-quota'],
  },
]
