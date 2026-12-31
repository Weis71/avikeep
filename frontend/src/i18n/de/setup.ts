import type en from '../en/setup'

const setup: Record<keyof typeof en, string> = {
  'setup.checking': 'Server wird geprüft…',
  'setup.title': 'Richte deinen Server ein',
  'setup.subtitle': 'Lege das erste Konto dieses AVIkeep-Servers an. Niemand kann sich hier selbst registrieren: Danach entscheidest du, wer ein Konto bekommt.',
  'setup.companySection': 'Deine Firma',
  'setup.company': 'Name der Firma',
  'setup.companyHint': 'Alle sehen ihn auf der Anmeldeseite. Du kannst ihn später ändern.',
  'setup.adminSection': 'Dein Konto',
  'setup.adminHint': 'Du wirst Eigentümer: Du verwaltest den Server und alle Konten. Dein Passwort verlässt diesen Browser nie.',
  'setup.fullName': 'Vollständiger Name',
  'setup.email': 'E-Mail',
  'setup.codeSection': 'Einrichtungscode',
  'setup.code': 'Einmaliger Einrichtungscode',
  'setup.codeHint': 'Das Installationsprogramm hat ihn am Ende angezeigt. Verloren? Starte es noch einmal (es ändert nichts), oder such im Protokoll des Servers nach „Setup code“.',
  'setup.submit': 'Server einrichten',
  'setup.submitting': 'Der Server wird eingerichtet…',

  'setup.closedTitle': 'Dieser Server ist eingerichtet',
  'setup.closedBody': 'Er hat schon einen Eigentümer, deshalb ist diese Seite geschlossen. Melde dich an oder bitte deinen Administrator um ein Konto.',
  'setup.closedMeanwhile': 'Dieser Server wurde gerade eingerichtet, deshalb ist diese Seite jetzt geschlossen.',
  'setup.goSignIn': 'Zur Anmeldung',

  'setup.doneTitle': 'Dein Server ist bereit',
  'setup.doneBody': 'Melde dich mit dem Konto an, das du gerade angelegt hast. Als Erstes bekommst du einen Wiederherstellungsschlüssel: Schreib ihn auf und bewahre ihn sicher auf.',
  'setup.done2fa': 'Für Eigentümer ist die Zwei-Faktor-Authentifizierung Pflicht: Direkt nach deinem Wiederherstellungsschlüssel richtest du sie mit einer Authenticator-App ein.',
  'setup.signIn': 'Anmelden',

  'setup.err.code': 'Dieser Einrichtungscode stimmt nicht. Der Server macht bei jedem Neustart einen neuen: Nimm den letzten.',
  'setup.err.codeFormat': 'Ein Einrichtungscode hat 20 Buchstaben und Ziffern, in vier Fünfergruppen.',
  'setup.err.company': 'Gib einen Firmennamen mit höchstens 80 Zeichen ein.',
  'setup.err.name': 'Gib deinen Namen ein (höchstens 100 Zeichen).',
  'setup.err.email': 'Gib eine gültige E-Mail-Adresse ein.',
  'setup.err.rateLimited': 'Zu viele Versuche. Warte eine Minute und versuche es dann erneut.',
  'setup.err.generic': 'Etwas ist schiefgelaufen. Versuche es erneut.',
}

export default setup
