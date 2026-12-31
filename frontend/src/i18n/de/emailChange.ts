import type en from '../en/emailChange'

const emailChange: Record<keyof typeof en, string> = {
  'emailChange.title': 'Neue Adresse bestätigen',
  'emailChange.sent': 'Gib den 6-stelligen Code ein, der an {{email}} geschickt wurde.',
  'emailChange.inLog': 'Dieser Server verschickt keine E-Mails. Der Code für {{email}} steht im Protokoll des Servers: Frag den Administrator danach.',
  'emailChange.until': 'Bis dahin ändert sich nichts: Du meldest dich weiter mit {{email}} an.',
  'emailChange.expiry': 'Ein Code gilt 10 Minuten. Ohne ihn endet die Änderung nach 24 Stunden von selbst.',
  'emailChange.confirm': 'Adresse bestätigen',
  'emailChange.cancel': 'Änderung abbrechen',
  'emailChange.resentLog': 'Ein neuer Code steht im Protokoll des Servers.',
  'emailChange.done': 'Deine neue Adresse ist bestätigt. Benutze sie bei der nächsten Anmeldung.',
  'emailChange.cancelled': 'Die Änderung wurde abgebrochen. Deine Adresse bleibt, wie sie war.',
  'emailChange.over': 'Diese Änderung wartet nicht mehr. Wenn du sie noch möchtest, gib die neue Adresse noch einmal ein.',
  'emailChange.taken': 'Diese E-Mail-Adresse wird bereits verwendet.',
  'emailChange.invalid': 'Gib eine gültige E-Mail-Adresse ein.',
  'emailChange.limit': 'Das waren zu viele Codes für heute. Versuch es später noch einmal.',
  'emailChange.same': 'Das ist schon deine Adresse.',
  'emailChange.noMail': 'Dieser Server kann keine E-Mails senden, deshalb lässt sich eine neue Adresse nicht bestätigen. Ein Administrator kann sie für dich ändern.',
  'emailChange.start': 'Adresse ändern',
  'emailChange.newAddress': 'Neue Adresse',
}

export default emailChange
