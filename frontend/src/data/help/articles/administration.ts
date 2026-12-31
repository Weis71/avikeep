import type { HelpArticle } from '../types'

// For the people who look after the server.

export const administrationArticles: HelpArticle[] = [
  {
    id: 'admin-people',
    topic: 'administration',
    title: 'Add people, and what happens when they leave',
    summary: 'Accounts are made here. Nobody can sign up by themselves.',
    keywords: ['add user', 'new account', 'invite employee', 'role', 'auditor', 'owner', 'suspend', 'delete account', 'offboarding', 'leaver'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open **Administration → People** and choose **Add person**.',
          'Enter name, email address and role, and how much they may store.',
          'Give them the first password in person or by phone. It is shown once and works for 7 days. At their first sign-in they choose their own.',
        ],
      },
      { type: 'p', text: 'The roles:' },
      {
        type: 'list',
        items: [
          '**Member**: their own things and what is shared with them.',
          '**Auditor**: also sees people, rules, alerts and the audit log, but changes nothing.',
          '**Administrator**: also manages members, groups, team folders, links and rules.',
          '**Owner**: everything, including backups, the server’s settings and other administrators. Have two.',
        ],
      },
      { type: 'p', text: 'Somebody leaves? **Suspend account** signs them out and keeps everything. **Delete account** asks whether their files stay as a team folder. Their Vault, private documents and folder backups are deleted either way, so let them move out what the company needs first.' },
    ],
    action: { kind: 'route', label: 'Open People', to: '/administration/people' },
    related: ['admin-help-people', 'team-folders', 'admin-rules'],
  },
  {
    id: 'admin-help-people',
    topic: 'administration',
    title: 'Help somebody who can’t get in',
    summary: 'What you can do on a person’s page, and what it costs them.',
    keywords: ['reset password', 'reset 2fa', 'locked out employee', 'lost phone', 'stolen laptop', 'help user'],
    blocks: [
      { type: 'p', text: '**Forgotten password.** With their recovery key they do it themselves, with **Forgot password?** on the sign-in page, and lose nothing. Without it, choose **Reset password**: they get a new first password from you. Their files are all still there. Their Vault, private documents, AI conversations and folder backups open only with the old password or the recovery key; if they find neither, those are deleted.' },
      { type: 'p', text: '**Lost phone.** First a backup code or a passkey. If they have neither, choose **Reset two-factor authentication**.' },
      { type: 'p', text: '**Stolen laptop, or a strange sign-in.** Choose **Sign out everywhere** and let them set a new password.' },
      { type: 'note', tone: 'warning', text: 'Make sure it is really that person who is asking, best in person or by phone. Whoever talks you into a reset gets the account. The person is told about every reset, and it is in the audit log.' },
    ],
    action: { kind: 'route', label: 'Open People', to: '/administration/people' },
    related: ['admin-people', 'forgot-password', 'lost-two-factor-device'],
  },
  {
    id: 'admin-open-files',
    topic: 'administration',
    title: 'Open somebody’s files as an administrator',
    summary: 'For emergencies: with a reason, for a limited time, and recorded.',
    keywords: ['access user files', 'open files', 'emergency', 'reason', 'visit', 'investigation', 'sick colleague'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open the person under **People**, or the team folder under **Team folders**, and choose **Open files**.',
          'Give a reason and say for how long, from 5 minutes to 8 hours.',
        ],
      },
      { type: 'p', text: 'You can look and download, but not change or delete. Everything you open is in the audit log. The visit ends by itself, when you end it, and when you sign out.' },
      { type: 'p', text: 'If they are somebody’s own files, that person is told at once, with your name and your reason. For a team folder it is only recorded.' },
      { type: 'note', tone: 'info', text: 'An owner can switch this off for personal files, under **Rules**. The Vault, confidential spaces, private documents and folder backups can never be opened this way.' },
    ],
    action: { kind: 'route', label: 'See opened files', to: '/administration/audit-log/opened-files' },
    related: ['what-administrators-can-see', 'admin-backups-and-log'],
  },
  {
    id: 'admin-rules',
    topic: 'administration',
    title: 'Rules for everybody',
    summary: 'What everybody on this server has to follow, all in one place.',
    keywords: ['policy', 'settings', 'network', 'ip allowlist', 'require 2fa', 'approval', 'public links off', 'quota', 'retention'],
    blocks: [
      { type: 'p', text: '**Administration → Rules** decides, among other things:' },
      {
        type: 'list',
        items: [
          'whether everybody needs two-factor authentication, and after how long without use people are signed out;',
          'from which networks people may come in;',
          'who may make public links, for how long, and whether they need a password;',
          'whether AI of other companies may be used, and whether administrators may open personal files;',
          'how much each person may store, and how long the Trash, old versions and the audit log are kept.',
        ],
      },
      { type: 'p', text: 'Links that wait for approval are under **Administration → Public links**.' },
      { type: 'note', tone: 'warning', text: 'Think twice about allowed networks: at home or on the road nobody gets in then, not even you.' },
    ],
    action: { kind: 'route', label: 'Open Rules', to: '/administration/rules' },
    related: ['admin-people', 'share-a-secure-link', 'ai-privacy'],
  },
  {
    id: 'admin-backups-and-log',
    topic: 'administration',
    title: 'Backups and the audit log',
    summary: 'Two things to look at before you need them.',
    keywords: ['backup', 'restore', 'backup key', 'disaster recovery', 'audit', 'log', 'export', 'compliance', 'who deleted'],
    blocks: [
      { type: 'p', text: '**Backups.** The server backs itself up every night. Owners find the backups under **Administration → Backups**.' },
      {
        type: 'list',
        items: [
          'Write down the backup key with **Show the key**, and keep it somewhere other than on this server. Without it, no backup can be opened.',
          'Keep the backups on another disk, or at another place. The page warns you if they are on the same disk as the files.',
          'Restoring is done with a command on the server. The page shows it. Try it once on another computer before you need it.',
        ],
      },
      { type: 'p', text: '**Audit log.** It records who signed in, opened, shared, changed and deleted what. Each entry is signed and tied to the one before, so changes stand out: **Check now** checks all of it. **Export** saves it, with signatures if you like.' },
      { type: 'note', tone: 'info', text: 'A backup contains the Vaults and confidential spaces too, but only encrypted. The backup key doesn’t open them.' },
    ],
    action: { kind: 'route', label: 'Open Backups', to: '/administration/backups' },
    related: ['admin-open-files', 'admin-rules'],
  },
]
