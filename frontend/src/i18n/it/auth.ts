import type en from '../en/auth'

const auth: Record<keyof typeof en, string> = {
  'login.showPassword': 'Mostra password',
  'login.hidePassword': 'Nascondi password',
  'login.capsLock': 'Il blocco maiuscole è attivo',
  'login.ruleMet': 'Rispettata',
  'login.ruleNotMet': 'Non rispettata',
  'login.changeLanguage': 'Cambia lingua',
  'lang.failed': 'Non è stato possibile caricare questa lingua. Controlla la connessione e riprova.',
  'login.signedOut.idle': 'La sessione è stata chiusa perché questa pagina non è stata usata per un po’. Accedi di nuovo per continuare.',
  'login.signedOut.suspended': 'Il tuo account è stato sospeso. Rivolgiti al tuo amministratore.',
  'login.signedOut.ended': 'La tua sessione è terminata. Succede quando la chiudi da un altro dispositivo o cambi la password, quando la termina un amministratore, o dopo molto tempo.',
  'login.suspended': 'Questo account è sospeso. Rivolgiti al tuo amministratore.',
  'login.suspendedReason': 'Questo account è sospeso: {{reason}}',
  'login.networkBlocked': 'Non puoi accedere da questa rete. Collegati tramite la rete o la VPN della tua azienda, oppure chiedi al tuo amministratore.',
  'login.passkeyNeeded': 'La password è corretta, ma questo account richiede anche la passkey. Usa «Accedi con una passkey».',
  'login.passkeyLost': 'Hai perso la passkey?',
  'login.subtitle.company': 'Accedi a {{company}}.',
  'login.side.headline': 'I file della tua azienda, sul tuo server.',
  'login.side.lead': 'Condividi e lavora insieme come sempre. Ciò che è riservato ha una serratura che solo le persone scelte da te possono aprire.',
  'login.side.point1': 'La tua password non lascia mai il browser. Il server riceve solo una prova ricavata da essa.',
  'login.side.point2': 'La Cassaforte e gli spazi riservati vengono chiusi nel tuo browser. Nemmeno un amministratore può aprirli.',
  'login.side.point3': 'Tutti gli altri file sono crittografati sul server e gli amministratori possono gestirli. Ogni apertura di un file viene registrata.',
  'error.pwWeak': 'È troppo facile da indovinare. Nomi, date e parole comuni contano poco: quattro parole senza legame vanno bene.',
  'pwRule.hard': 'Difficile da indovinare',
  'login.sealedAlt': 'Esempio: il file «Salaries-2026.xlsx» in uno spazio riservato e ciò che ne conserva il server: nome e contenuto, entrambi sigillati.',
  'login.sealedDevice': 'In uno spazio riservato',
  'login.sealedServer': 'Cosa conserva il server',
  'login.sealedNote': 'Nome e contenuto sigillati nel tuo browser',
  'login.sealedExample': 'Esempio',
}

export default auth
