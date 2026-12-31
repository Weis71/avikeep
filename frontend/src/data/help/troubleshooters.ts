import type { Troubleshooter } from './types'

// Guided troubleshooters: a few questions, then an answer. Every path ends in
// an outcome; where the reader may not be able to solve it (`escalate`), the
// page offers the details to send to the server's administrator, with the
// answers already in them. The unit tests walk every tree to make sure no
// option leads nowhere and no node is unreachable.

export const TROUBLESHOOTERS: Troubleshooter[] = [
  {
    id: 'sign-in',
    topic: 'troubleshooting',
    title: 'I can’t sign in',
    summary: 'Find out why, and get back into your account.',
    start: 'what',
    nodes: {
      what: {
        id: 'what',
        question: 'What happens when you try to sign in?',
        options: [
          { label: 'It says my email address or password is wrong', next: 'password' },
          { label: 'It asks for a code I can’t get', next: 'totp' },
          { label: 'It says there were too many attempts', next: 'locked' },
          { label: 'It says something about the network, a suspended account or an expired password', next: 'rules' },
          { label: 'I’m in, but it says “Enter your password”', next: 'unlock' },
        ],
      },
      password: {
        id: 'password',
        question: 'Are you sure the email address and password are right?',
        hint: 'Check for typos, Caps Lock and the keyboard layout.',
        options: [
          { label: 'Yes, I forgot my password', next: 'recoveryKey' },
          { label: 'It was a typo, it works now', next: 'solved' },
        ],
      },
      recoveryKey: {
        id: 'recoveryKey',
        question: 'Do you have your recovery key?',
        hint: 'You saved it at your first sign-in: on paper, in a file, or in another password manager.',
        options: [
          { label: 'Yes', next: 'recover' },
          { label: 'No', next: 'noKey' },
        ],
      },
      recover: {
        id: 'recover',
        outcome: {
          title: 'Set a new password with your recovery key',
          body: [
            'On the sign-in page, choose **Forgot password?** and enter your email address, your recovery key and a new password.',
            'Nothing is lost. All your devices are signed out, and your recovery key keeps working.',
          ],
          articles: ['forgot-password', 'recovery-key'],
        },
      },
      noKey: {
        id: 'noKey',
        question: 'Is there another way in?',
        options: [
          { label: 'A passkey', next: 'passkeyIn' },
          { label: 'I’m still signed in on another device', next: 'otherDevice' },
          { label: 'Neither', next: 'lost' },
        ],
      },
      passkeyIn: {
        id: 'passkeyIn',
        outcome: {
          title: 'Sign in with the passkey',
          body: [
            'If it is marked **No password needed**, it opens everything. Make a new recovery key right away in **Settings → Security & Auth**, and use that key to set a new password.',
            'If AVIkeep then asks for your password anyway, this passkey can’t open your encrypted things. Your files are open all the same.',
          ],
          articles: ['passkeys', 'recovery-key'],
        },
      },
      otherDevice: {
        id: 'otherDevice',
        outcome: {
          title: 'Save your things there first',
          body: [
            'Don’t sign out on that device. Export your Vault with **Import / Export**, and download the private documents you need.',
            'Then ask your administrator to reset your password. Your files and team folders stay. What was end-to-end encrypted starts empty, and you import your passwords again.',
          ],
          articles: ['vault-import-export', 'forgot-password'],
        },
      },
      lost: {
        id: 'lost',
        outcome: {
          title: 'Ask your administrator to reset your password',
          body: [
            'Your files and team folders stay as they are.',
            'Your Vault, private documents, AI conversations and folder backups can’t be opened without your old password or your recovery key, not by the administrator either. So look for them once more. If you find one of them, enter it at the next sign-in, and everything is there again.',
          ],
          articles: ['forgot-password', 'how-encryption-works'],
          escalate: true,
        },
      },
      totp: {
        id: 'totp',
        question: 'Do you still have one of these?',
        options: [
          { label: 'My authenticator app, but its codes are refused', next: 'clock' },
          { label: 'A backup code', next: 'useBackup' },
          { label: 'A passkey', next: 'usePasskey' },
          { label: 'None of these', next: 'noFactor' },
        ],
      },
      clock: {
        id: 'clock',
        outcome: {
          title: 'Set your phone’s clock',
          body: [
            'The codes depend on the time. Set date and time on your phone to automatic, then enter the newest code from the AVIkeep entry.',
            'Each code works only once. If you have just used one, wait for the next.',
          ],
          articles: ['turn-on-two-factor'],
        },
      },
      useBackup: {
        id: 'useBackup',
        outcome: {
          title: 'Sign in with a backup code',
          body: [
            'Enter it where the sign-in page asks for the code. Each one works once.',
            'Then open **Settings → Security & Auth**, choose **Use another authenticator app** and set up your new phone.',
          ],
          articles: ['backup-codes', 'lost-two-factor-device'],
        },
      },
      usePasskey: {
        id: 'usePasskey',
        outcome: {
          title: 'Sign in with the passkey',
          body: [
            'Choose **Sign in with a passkey** on the sign-in page. It needs no code.',
          ],
          articles: ['passkeys'],
        },
      },
      noFactor: {
        id: 'noFactor',
        outcome: {
          title: 'Use your recovery key',
          body: [
            'Choose **Lost your phone and your backup codes?** where the code is asked for. Your password and your recovery key together turn two-factor off, so that you can set it up again.',
            'No recovery key either? Ask your administrator to reset two-factor for you.',
          ],
          articles: ['lost-two-factor-device'],
          escalate: true,
        },
      },
      locked: {
        id: 'locked',
        outcome: {
          title: 'Wait 15 minutes',
          body: [
            'After 10 wrong tries, signing in is closed for 15 minutes. Then it works again by itself.',
            'If those tries weren’t yours, somebody is guessing. Change your password once you are in, and turn on two-factor authentication.',
          ],
          articles: ['suspicious-sign-in', 'forgot-password'],
        },
      },
      rules: {
        id: 'rules',
        outcome: {
          title: 'Ask your administrator',
          body: [
            'Your company decides from which networks people may come in, and who has an account. Connect to its network or VPN, or ask your administrator.',
            'A first password works for 7 days. If yours has expired, you get a new one.',
          ],
          articles: ['cant-sign-in'],
          escalate: true,
        },
      },
      unlock: {
        id: 'unlock',
        outcome: {
          title: 'Enter your password once',
          body: [
            'This browser doesn’t have the key to your encrypted things yet. Your password opens them, and nothing is lost.',
          ],
          articles: ['vault-locked-screen', 'passkeys'],
        },
      },
      solved: {
        id: 'solved',
        outcome: {
          title: 'Good',
          body: [
            'With a passkey you don’t have to type a password at all next time.',
          ],
          action: { kind: 'route', label: 'Open Security & Auth', to: '/settings?section=security' },
          articles: ['passkeys'],
        },
      },
    },
  },
  {
    id: 'two-factor',
    topic: 'security',
    title: 'Two-factor authentication problems',
    summary: 'Rejected codes, a new phone, or running out of backup codes.',
    start: 'what',
    nodes: {
      what: {
        id: 'what',
        question: 'What’s the problem?',
        options: [
          { label: 'My authenticator codes are rejected', next: 'clock' },
          { label: 'I’m getting a new phone', next: 'newPhone' },
          { label: 'I lost my phone', next: 'lost' },
          { label: 'I’ve used most of my backup codes', next: 'codes' },
        ],
      },
      clock: {
        id: 'clock',
        outcome: {
          title: 'Fix the clock on your phone',
          body: [
            'Codes depend on the time. Set your phone’s date and time to automatic and try the newest code.',
            'Make sure you are reading the AVIkeep entry in your authenticator app.',
          ],
          articles: ['turn-on-two-factor'],
        },
      },
      newPhone: {
        id: 'newPhone',
        outcome: {
          title: 'Move two-factor while you still have the old phone',
          body: [
            'Open **Settings → Security & Auth** and choose **Use another authenticator app**. Confirm with your password and a code from the old phone, then scan the QR code with the new one.',
            'Store the new backup codes: the old ones stop working.',
          ],
          action: { kind: 'route', label: 'Open Security & Auth', to: '/settings?section=security' },
          articles: ['turn-on-two-factor', 'backup-codes'],
        },
      },
      lost: {
        id: 'lost',
        question: 'Can you still sign in with a backup code or a passkey?',
        options: [
          { label: 'Yes', next: 'secure' },
          { label: 'No', next: 'stuck' },
        ],
      },
      secure: {
        id: 'secure',
        outcome: {
          title: 'Set up your new phone',
          body: [
            'Right after signing in, open **Settings → Security & Auth**, choose **Use another authenticator app** and scan the QR code with your new phone.',
            'The codes on the lost phone stop working. Store the new backup codes: the old ones stop working too.',
            'Consider adding a passkey in the same place: it is another way in that doesn’t need the authenticator.',
          ],
          action: { kind: 'route', label: 'Open Security & Auth', to: '/settings?section=security' },
          articles: ['lost-two-factor-device', 'passkeys'],
        },
      },
      stuck: {
        id: 'stuck',
        outcome: {
          title: 'Use your recovery key',
          body: [
            'Where the sign-in page asks for the code, choose **Lost your phone and your backup codes?** Your password and your recovery key together turn two-factor off, so you can sign in and set it up again.',
            'No recovery key either? Ask the administrator of this server to reset two-factor for you.',
          ],
          articles: ['lost-two-factor-device'],
          escalate: true,
        },
      },
      codes: {
        id: 'codes',
        outcome: {
          title: 'Get a fresh set of backup codes',
          body: [
            'Open **Settings → Security & Auth → Backup codes** and choose **Regenerate backup codes**. You confirm with your password and a code from your authenticator app.',
            'The old codes stop working as soon as the new ones are created.',
          ],
          action: { kind: 'route', label: 'Open Security & Auth', to: '/settings?section=security' },
          articles: ['backup-codes'],
        },
      },
    },
  },
  {
    id: 'upload',
    topic: 'files',
    title: 'Upload problems',
    summary: 'Fix a file that won’t upload.',
    start: 'what',
    nodes: {
      what: {
        id: 'what',
        question: 'What does it say?',
        options: [
          { label: 'The file is too large', next: 'tooLarge' },
          { label: 'There is not enough storage left here', next: 'quota' },
          { label: 'The server’s disk is full. Tell your administrator', next: 'diskFull' },
          { label: 'It fails, or stops part-way', next: 'network' },
        ],
      },
      tooLarge: {
        id: 'tooLarge',
        outcome: {
          title: 'The file is over the size limit',
          body: [
            'A file can have up to 10 GB, unless your company has set another limit.',
            'Split a very large archive into several parts, or ask your administrator.',
          ],
          articles: ['upload-files'],
        },
      },
      quota: {
        id: 'quota',
        outcome: {
          title: 'Free up space, then try again',
          body: [
            'Empty the **Trash**: what lies there still counts, and so do earlier versions of files.',
            '**Lens → Clean up** finds duplicates, large files and old files.',
          ],
          action: { kind: 'route', label: 'Open Space Lens', to: '/lens' },
          articles: ['free-up-space', 'storage-quota'],
        },
      },
      diskFull: {
        id: 'diskFull',
        outcome: {
          title: 'Tell your administrator',
          body: [
            'The server has no room left for anybody. Your files are safe.',
            'Once there is room again, start the upload once more.',
          ],
          articles: ['service-status'],
          escalate: true,
        },
      },
      network: {
        id: 'network',
        question: 'Does it fail every time, with any file?',
        options: [
          { label: 'Only sometimes, or with one big file', next: 'retry' },
          { label: 'Every time, even with small files', next: 'always' },
        ],
      },
      retry: {
        id: 'retry',
        outcome: {
          title: 'Try again on a steady connection',
          body: [
            'Keep the tab open until the end, and don’t let the computer go to sleep.',
            'Then choose the same file again, without a VPN or proxy if you can. A large file goes on where it stopped.',
          ],
          articles: ['upload-files'],
        },
      },
      always: {
        id: 'always',
        outcome: {
          title: 'The server may have a problem',
          body: [
            'Look at the status page first. If everything is green there, send the technical details below to your administrator.',
          ],
          action: { kind: 'route', label: 'Open the status page', to: '/support/status' },
          articles: ['service-status'],
          escalate: true,
        },
      },
    },
  },
  {
    id: 'share-link',
    topic: 'sharing',
    title: 'A public link doesn’t work',
    summary: 'For whoever made the link, and for whoever received it.',
    start: 'who',
    nodes: {
      who: {
        id: 'who',
        question: 'What is happening?',
        options: [
          { label: 'Somebody can’t open a link I sent', next: 'state' },
          { label: 'I can’t open a link I received', next: 'received' },
          { label: 'I can’t make a link', next: 'create' },
        ],
      },
      state: {
        id: 'state',
        question: 'What does it say next to the link?',
        hint: 'You find your links in Files, under Shared → Public links.',
        options: [
          { label: 'Open', next: 'address' },
          { label: 'Expired', next: 'renew' },
          { label: 'Used up', next: 'renew' },
          { label: 'Waiting for approval', next: 'pending' },
          { label: 'Something else, or it isn’t there', next: 'closed' },
        ],
      },
      address: {
        id: 'address',
        outcome: {
          title: 'Send the address again',
          body: [
            'Choose **Copy link** and send it again, best in a plain message. Some apps cut long addresses or drop what follows the #, and then the link can’t open.',
            'Does the page ask for a password? Send it too, another way than the link.',
          ],
          articles: ['share-a-secure-link', 'share-link-not-working'],
        },
      },
      renew: {
        id: 'renew',
        outcome: {
          title: 'Give it more time, or more downloads',
          body: [
            'Choose **Change the link’s settings** and set a later end date or a higher number of downloads. The address stays the same.',
          ],
          action: { kind: 'route', label: 'Open Shared Links', to: '/files/shared/links' },
          articles: ['manage-shared-links'],
        },
      },
      pending: {
        id: 'pending',
        outcome: {
          title: 'An administrator has to approve it',
          body: [
            'Your company wants to look at public links before they open. You are told as soon as it is decided.',
          ],
          articles: ['share-a-secure-link'],
        },
      },
      closed: {
        id: 'closed',
        outcome: {
          title: 'Do what the list says',
          body: [
            'It says why a link is closed: for example it needs a password, or its file is in the Trash. Set the password, or put the file back.',
            'A link that was removed can’t be brought back. Make a new one.',
          ],
          articles: ['manage-shared-links', 'delete-and-restore'],
        },
      },
      received: {
        id: 'received',
        outcome: {
          title: 'Ask whoever sent it',
          body: [
            'Copy the whole address once more, up to the last character. Often a part of it is missing.',
            'If the page says that the link has expired or is used up, only the person who made it can change that.',
          ],
          articles: ['share-link-not-working'],
        },
      },
      create: {
        id: 'create',
        outcome: {
          title: 'Your company decides about public links',
          body: [
            'It can turn them off, ask for an administrator’s approval, or require a password and an end date. The window for sharing says what holds for you.',
            'In a team folder, only people with the role **Can manage** can make links.',
          ],
          articles: ['share-a-secure-link', 'team-folders'],
          escalate: true,
        },
      },
    },
  },
  {
    id: 'vault-access',
    topic: 'vault',
    title: 'The Vault won’t open',
    summary: 'A forgotten PIN, too many wrong tries, or items you can’t find.',
    start: 'what',
    nodes: {
      what: {
        id: 'what',
        question: 'What is the problem?',
        options: [
          { label: 'I forgot my PIN', next: 'pin' },
          { label: 'Too many wrong PINs, or the PIN is turned off', next: 'cooldown' },
          { label: 'It wants a code from my authenticator app, and I don’t have it', next: 'code' },
          { label: 'It opens, but items are missing', next: 'missing' },
        ],
      },
      pin: {
        id: 'pin',
        outcome: {
          title: 'Reset the PIN',
          body: [
            'Choose **Forgot PIN?** and confirm with your account password, and with a code from your authenticator app if you use two-factor authentication.',
            'Then you choose a new PIN. Your items stay as they are, and the Vault locks on your other devices.',
          ],
          action: { kind: 'route', label: 'Open the Vault', to: '/vault' },
          articles: ['vault-pin'],
        },
      },
      cooldown: {
        id: 'cooldown',
        outcome: {
          title: 'Wait, or reset the PIN',
          body: [
            'From the 5th wrong PIN on you have to wait: 1 minute at first, then twice as long each time. The message says when you can try again.',
            'After the 10th the PIN no longer works. Choose **Reset with my password** to set a new one. If those tries weren’t yours, change your account password too.',
          ],
          articles: ['vault-pin'],
        },
      },
      code: {
        id: 'code',
        outcome: {
          title: 'Set up your authenticator app again',
          body: [
            'The Vault takes no backup codes. Use one to sign in instead, then set up your new phone in **Settings → Security & Auth**. Its codes open the Vault from then on.',
          ],
          action: { kind: 'route', label: 'Open Security & Auth', to: '/settings?section=security' },
          articles: ['lost-two-factor-device'],
        },
      },
      missing: {
        id: 'missing',
        outcome: {
          title: 'Look in all folders',
          body: [
            'Choose **All folders**, empty the search field and clear the filters.',
            'Deleted items can’t be brought back. If you exported your Vault earlier, you can import that file.',
            'Does the Vault itself warn that something is missing or was changed? Then don’t accept it before you know why.',
          ],
          articles: ['vault-getting-started', 'vault-import-export', 'vault-warnings'],
          escalate: true,
        },
      },
    },
  },
]

export function getTroubleshooter(id: string | undefined): Troubleshooter | undefined {
  return TROUBLESHOOTERS.find((t) => t.id === id)
}
