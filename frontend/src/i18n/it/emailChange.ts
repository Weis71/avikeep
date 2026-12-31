import type en from '../en/emailChange'

const emailChange: Record<keyof typeof en, string> = {
  'emailChange.title': 'Conferma il nuovo indirizzo',
  'emailChange.sent': 'Inserisci il codice di 6 cifre inviato a {{email}}.',
  'emailChange.inLog': 'Questo server non invia e-mail. Il codice per {{email}} è nel registro del server: chiedilo all’amministratore.',
  'emailChange.until': 'Fino ad allora non cambia nulla: accedi ancora con {{email}}.',
  'emailChange.expiry': 'Un codice vale 10 minuti. Senza codice, la modifica termina da sola dopo 24 ore.',
  'emailChange.confirm': 'Conferma indirizzo',
  'emailChange.cancel': 'Annulla la modifica',
  'emailChange.resentLog': 'Un nuovo codice è nel registro del server.',
  'emailChange.done': 'Il nuovo indirizzo è confermato. Usalo la prossima volta che accedi.',
  'emailChange.cancelled': 'La modifica è stata annullata. Il tuo indirizzo resta lo stesso.',
  'emailChange.over': 'Questa modifica non è più in attesa. Se la vuoi ancora, inserisci di nuovo il nuovo indirizzo.',
  'emailChange.taken': 'Questa e-mail è già in uso.',
  'emailChange.invalid': 'Inserisci un indirizzo e-mail valido.',
  'emailChange.limit': 'Hai richiesto troppi codici per oggi. Riprova più tardi.',
  'emailChange.same': 'È già il tuo indirizzo.',
  'emailChange.noMail': 'Questo server non può inviare email, quindi un nuovo indirizzo non può essere confermato. Un amministratore può cambiarlo per te.',
  'emailChange.start': 'Cambia indirizzo',
  'emailChange.newAddress': 'Nuovo indirizzo',
}

export default emailChange
