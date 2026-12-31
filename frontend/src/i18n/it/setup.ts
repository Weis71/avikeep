import type en from '../en/setup'

const setup: Record<keyof typeof en, string> = {
  'setup.checking': 'Verifica del server…',
  'setup.title': 'Configura il tuo server',
  'setup.subtitle': 'Crea il primo account di questo server AVIkeep. Qui nessuno può registrarsi da solo: dopo, decidi tu chi riceve un account.',
  'setup.companySection': 'La tua azienda',
  'setup.company': 'Nome dell’azienda',
  'setup.companyHint': 'Tutti lo vedono nella pagina di accesso. Puoi cambiarlo in seguito.',
  'setup.adminSection': 'Il tuo account',
  'setup.adminHint': 'Sarai il proprietario: gestisci il server e tutti gli account. La tua password non lascia mai questo browser.',
  'setup.fullName': 'Nome completo',
  'setup.email': 'Email',
  'setup.codeSection': 'Codice di configurazione',
  'setup.code': 'Codice di configurazione monouso',
  'setup.codeHint': 'Il programma di installazione l’ha mostrato alla fine. L’hai perso? Eseguilo di nuovo (non modifica nulla), oppure cerca «Setup code» nel registro del server.',
  'setup.submit': 'Configura il server',
  'setup.submitting': 'Configurazione del server…',

  'setup.closedTitle': 'Questo server è configurato',
  'setup.closedBody': 'Ha già un proprietario, quindi questa pagina è chiusa. Accedi, oppure chiedi un account al tuo amministratore.',
  'setup.closedMeanwhile': 'Questo server è stato appena configurato, quindi questa pagina ora è chiusa.',
  'setup.goSignIn': 'Vai all’accesso',

  'setup.doneTitle': 'Il tuo server è pronto',
  'setup.doneBody': 'Accedi con l’account che hai appena creato. Per prima cosa ricevi una chiave di recupero: annotala e conservala in un luogo sicuro.',
  'setup.done2fa': 'Per i proprietari l’autenticazione a due fattori è obbligatoria: subito dopo la chiave di recupero, la configuri con un’app di autenticazione.',
  'setup.signIn': 'Accedi',

  'setup.err.code': 'Questo codice di configurazione non è corretto. Il server ne crea uno nuovo a ogni riavvio: usa l’ultimo.',
  'setup.err.codeFormat': 'Un codice di configurazione ha 20 lettere e cifre, in quattro gruppi da cinque.',
  'setup.err.company': 'Inserisci un nome dell’azienda di massimo 80 caratteri.',
  'setup.err.name': 'Inserisci il tuo nome (massimo 100 caratteri).',
  'setup.err.email': 'Inserisci un indirizzo email valido.',
  'setup.err.rateLimited': 'Troppi tentativi. Attendi un minuto e riprova.',
  'setup.err.generic': 'Qualcosa è andato storto. Riprova.',
}

export default setup
