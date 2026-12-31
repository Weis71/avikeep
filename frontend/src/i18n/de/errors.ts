import type en from '../en/errors'

const errors: Record<keyof typeof en, string> = {
  'crash.pageTitle': 'Auf dieser Seite ist etwas schiefgelaufen',
  'crash.pageBody': 'AVIkeep ist beim Anzeigen dieser Seite auf ein unerwartetes Problem gestoßen. Ein erneuter Versuch hilft meistens.',
  'crash.panelTitle': 'Dieser Bereich konnte nicht angezeigt werden',
  'crash.panelBody': 'In diesem Teil der Seite ist etwas schiefgelaufen. Alles andere in AVIkeep funktioniert weiterhin.',
  'crash.failedAgain': 'Es ist erneut passiert. Ein Neuladen der Seite behebt das meistens.',
  'crash.safe': 'Ihre Dateien, Passwörter und Einstellungen sind sicher. Ein Anzeigefehler ändert nichts an dem, was in Ihrem Konto gespeichert ist.',
  'crash.updatingTitle': 'AVIkeep wird neu geladen',
  'crash.updatingBody': 'Dieser Tab lädt neu, um die neueste Version von AVIkeep zu holen. Das dauert nur einen Moment.',
  'crash.staleTitle': 'Dieser Teil von AVIkeep wurde nicht geladen',
  'crash.staleBody': 'AVIkeep wurde möglicherweise aktualisiert, während dieser Tab geöffnet war, oder die Verbindung war kurz unterbrochen. Laden Sie die Seite neu, um fortzufahren.',
  'crash.offlineTitle': 'Sie sind offline',
  'crash.offlineBody': 'Dieser Teil von AVIkeep braucht zum Laden eine Verbindung. Stellen Sie die Verbindung wieder her und laden Sie die Seite neu.',
  'crash.tryAgain': 'Erneut versuchen',
  'crash.reload': 'Seite neu laden',
  'crash.home': 'Zurück zu AVIkeep',
  'crash.details': 'Technische Details',
  'crash.detailsHint': 'Wenn das wieder passiert, senden Sie diese Details an den Administrator dieses Servers.',
  'crash.copy': 'Details kopieren',
  'crash.copied': 'Kopiert',
}

export default errors
