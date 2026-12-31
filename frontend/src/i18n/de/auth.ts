import type en from '../en/auth'

const auth: Record<keyof typeof en, string> = {
  'login.showPassword': 'Passwort anzeigen',
  'login.hidePassword': 'Passwort verbergen',
  'login.capsLock': 'Die Feststelltaste ist aktiv',
  'login.ruleMet': 'Erfüllt',
  'login.ruleNotMet': 'Nicht erfüllt',
  'login.changeLanguage': 'Sprache ändern',
  'lang.failed': 'Diese Sprache konnte nicht geladen werden. Prüfe deine Verbindung und versuche es noch einmal.',
  'login.signedOut.idle': 'Du wurdest abgemeldet, weil diese Seite eine Weile nicht benutzt wurde. Melde dich wieder an, um weiterzumachen.',
  'login.signedOut.suspended': 'Dein Konto wurde gesperrt. Frag deinen Administrator.',
  'login.signedOut.ended': 'Deine Sitzung ist zu Ende. Das passiert, wenn du dich auf einem anderen Gerät abmeldest oder dein Passwort änderst, wenn ein Administrator sie beendet oder nach langer Zeit.',
  'login.suspended': 'Dieses Konto ist gesperrt. Frag deinen Administrator.',
  'login.suspendedReason': 'Dieses Konto ist gesperrt: {{reason}}',
  'login.networkBlocked': 'Aus diesem Netzwerk kannst du dich nicht anmelden. Verbinde dich über das Netzwerk oder VPN deiner Firma oder frag deinen Administrator.',
  'login.passkeyNeeded': 'Das Passwort stimmt, aber für dieses Konto ist auch der Passkey nötig. Nutze „Mit einem Passkey anmelden“.',
  'login.passkeyLost': 'Passkey verloren?',
  'login.subtitle.company': 'Melde dich bei {{company}} an.',
  'login.side.headline': 'Die Dateien deiner Firma, auf dem eigenen Server.',
  'login.side.lead': 'Teile und arbeite zusammen wie gewohnt. Vertrauliches bekommt ein Schloss, das nur die Menschen öffnen können, die du auswählst.',
  'login.side.point1': 'Dein Passwort verlässt deinen Browser nie. Der Server bekommt nur einen Beweis, der daraus gemacht wird.',
  'login.side.point2': 'Der Tresor und vertrauliche Bereiche werden in deinem Browser verschlossen. Nicht einmal ein Administrator kann sie öffnen.',
  'login.side.point3': 'Alle anderen Dateien sind auf dem Server verschlüsselt, und Administratoren können sie verwalten. Jedes Öffnen einer Datei wird festgehalten.',
  'error.pwWeak': 'Das ist zu leicht zu erraten. Namen, Daten und gängige Wörter zählen wenig: Vier Wörter ohne Zusammenhang sind gut.',
  'pwRule.hard': 'Schwer zu erraten',
  'login.sealedAlt': 'Beispiel: die Datei „Salaries-2026.xlsx“ in einem vertraulichen Bereich und was der Server davon aufbewahrt: Name und Inhalt, beides versiegelt.',
  'login.sealedDevice': 'In einem vertraulichen Bereich',
  'login.sealedServer': 'Was der Server aufbewahrt',
  'login.sealedNote': 'Name und Inhalt in deinem Browser versiegelt',
  'login.sealedExample': 'Beispiel',
}

export default auth
