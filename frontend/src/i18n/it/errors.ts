import type en from '../en/errors'

const errors: Record<keyof typeof en, string> = {
  'crash.pageTitle': 'Qualcosa è andato storto in questa pagina',
  'crash.pageBody': 'AVIkeep ha riscontrato un problema imprevisto durante la visualizzazione di questa pagina. Di solito basta riprovare.',
  'crash.panelTitle': 'Impossibile mostrare questa sezione',
  'crash.panelBody': 'Qualcosa è andato storto in questa parte della pagina. Tutto il resto di AVIkeep funziona ancora.',
  'crash.failedAgain': 'È successo di nuovo. Di solito ricaricare la pagina risolve.',
  'crash.safe': 'I tuoi file, le password e le impostazioni sono al sicuro. Un errore sullo schermo non modifica nulla di ciò che è salvato nel tuo account.',
  'crash.updatingTitle': 'Ricaricamento di AVIkeep',
  'crash.updatingBody': 'Questa scheda si sta ricaricando per ottenere l’ultima versione di AVIkeep. Ci vuole solo un momento.',
  'crash.staleTitle': 'Questa parte di AVIkeep non si è caricata',
  'crash.staleBody': 'AVIkeep potrebbe essere stato aggiornato mentre questa scheda era aperta, oppure la connessione si è interrotta per un attimo. Ricarica la pagina per continuare.',
  'crash.offlineTitle': 'Sei offline',
  'crash.offlineBody': 'Questa parte di AVIkeep ha bisogno di una connessione per caricarsi. Riconnettiti, poi ricarica la pagina.',
  'crash.tryAgain': 'Riprova',
  'crash.reload': 'Ricarica la pagina',
  'crash.home': 'Torna ad AVIkeep',
  'crash.details': 'Dettagli tecnici',
  'crash.detailsHint': 'Se succede di nuovo, invia questi dettagli all’amministratore di questo server.',
  'crash.copy': 'Copia i dettagli',
  'crash.copied': 'Copiato',
}

export default errors
