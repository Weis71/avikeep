// ─── Help Center in Italian ───────────────────────────────────────────────────
// Text only, laid over the English articles and guides (see ../locale.ts): one
// entry per English article and guide, block by block and node by node, with
// the same numbers, limits and steps. Labels in **bold** are what this
// language's UI shows; screens that are still English-only keep the English
// label. `npm test` (tests/help-translations.test.ts) checks the shape.

import type { HelpTranslation } from '../locale'

const it: HelpTranslation = {
  articles: {
    // ── Per iniziare ──
    'tour-of-avikeep': {
      title: 'Un giro veloce di AVIkeep',
      summary: 'A cosa serve ogni parte di AVIkeep e dove trovarla.',
      blocks: [
        'AVIkeep funziona sul server della tua azienda. Le sue parti sono nella barra a sinistra, o in fondo allo schermo su un telefono.',
        [
          '**File**: i tuoi file, le cartelle del team e ciò che gli altri condividono con te.',
          '**Spazio**: documenti, fogli di calcolo e presentazioni privati, con crittografia end-to-end.',
          '**Cassaforte**: le tue password, le note e i codici monouso, e gli spazi riservati di cui fai parte.',
          '**Lens**: che cosa occupa il tuo spazio e che cosa si può togliere.',
          '**IA**: un assistente che può lavorare sui tuoi file e documenti quando glielo permetti.',
          '**Backup**: backup crittografati di cartelle del tuo computer.',
        ],
        'La tua foto, in alto, apre un menu con **Impostazioni** e **Aiuto**. Chi si occupa del server vi trova anche **Amministrazione**.',
      ],
      action: 'Vai ai file',
      keywords: ['panoramica', 'iniziare', 'nuovo', 'prodotti', 'navigazione', 'menu'],
    },
    'first-steps': {
      title: 'Da dove cominciare',
      summary: 'Pochi minuti per non perdere mai l’accesso.',
      blocks: [
        [
          'Scegli la tua password al primo accesso. Nessun altro deve conoscerla, nemmeno l’amministratore che ha creato il tuo account.',
          'Conserva la tua chiave di recupero su carta o in un altro gestore di password. Se dimentichi la password, solo questa chiave può aprire la tua Cassaforte e i tuoi documenti privati.',
          'Attiva l’autenticazione a due fattori in **Impostazioni → Sicurezza e accesso** e tieni i 10 codici di backup in un posto sicuro.',
          'Aggiungi una passkey nella stessa pagina. Così accedi con l’impronta, il volto o il PIN del tuo dispositivo.',
          'Scegli la lingua e come si scrivono le date in **Impostazioni → Lingua** e **Impostazioni → Regione e ora**.',
          'Apri una volta la **Cassaforte** e imposta un PIN. È il posto per ciò che solo tu, o poche persone, potete leggere.',
        ],
      ],
      action: 'Apri le impostazioni di sicurezza',
      keywords: ['elenco', 'configurazione', 'proteggere', 'primi passi', 'iniziare', 'primo accesso', 'nuovo account'],
    },
    // ── Account ──
    'update-your-profile': {
      title: 'Cambiare nome, foto o indirizzo e-mail',
      summary: 'È tutto nel tuo profilo.',
      blocks: [
        [
          'Apri **Impostazioni → Profilo account**.',
          'Correggi il **Nome completo** e salva.',
          'Scegli **Carica foto** per un’immagine, o **Rimuovi immagine del profilo** per tornare alle iniziali.',
          'Per un nuovo indirizzo e-mail scegli **Cambia indirizzo**. Lo confermi con un codice.',
        ],
        'La pagina mostra anche il tuo ruolo, l’ID del tuo account e che cosa è successo di recente al tuo account.',
      ],
      action: 'Apri il profilo account',
      keywords: ['avatar', 'immagine', 'foto', 'nome', 'rinominare', 'profilo', 'cambiare e-mail'],
    },
    'change-your-password': {
      title: 'Cambiare la password',
      summary: 'Impostarne una nuova mentre hai effettuato l’accesso.',
      blocks: [
        [
          'Apri **Impostazioni → Sicurezza e accesso** e trova **Cambia password**.',
          'Inserisci la password attuale, un codice della tua app di autenticazione se i due fattori sono attivi, e la nuova password.',
          'Scegli **Aggiorna password**. Gli altri dispositivi vengono disconnessi. Tutto ciò che hai salvato e la tua chiave di recupero restano come sono.',
        ],
        'Una password deve avere almeno 12 caratteri ed essere difficile da indovinare. Quattro o cinque parole senza legame tra loro sono meglio di una corta con caratteri speciali.',
        'Hai dimenticato quella attuale? Usa **Password dimenticata?** nella pagina di accesso, con la tua chiave di recupero.',
      ],
      action: 'Apri la sicurezza',
      keywords: ['cambiare password', 'nuova password', 'password sicura', 'regole'],
    },
    'forgot-password': {
      title: 'Ho dimenticato la password',
      summary: 'Impostane una nuova con la tua chiave di recupero. Non si perde nulla.',
      blocks: [
        [
          'Nella pagina di accesso scegli **Password dimenticata?**.',
          'Inserisci il tuo indirizzo e-mail, la chiave di recupero e una nuova password.',
          'Accedi con la nuova password.',
        ],
        'I tuoi file, la tua Cassaforte e i tuoi documenti restano come sono. Tutti i tuoi dispositivi vengono disconnessi. La chiave di recupero continua a funzionare: rimettila al sicuro. L’autenticazione a due fattori resta attiva.',
        'Non hai né l’una né l’altra? Aiuta anche una passkey con l’indicazione **Senza password**: accedi con quella e crea subito una nuova chiave di recupero in **Impostazioni → Sicurezza e accesso**.',
        'Senza password, chiave di recupero o una passkey di questo tipo, chiedi a un amministratore di reimpostare la tua password. I tuoi file e le cartelle del team ci saranno ancora. Ma nessuno potrà più aprire la tua Cassaforte, i tuoi documenti privati, le tue conversazioni con l’IA e i backup delle tue cartelle, e ricomincerai da zero con quelli.',
      ],
      action: 'Aiuto guidato per accedere',
      keywords: ['dimenticata', 'password persa', 'reimpostare', 'recuperare', 'bloccato', 'password reimpostata dall’amministratore'],
    },
    'verify-your-email': {
      title: 'Usare un nuovo indirizzo e-mail',
      summary: 'Il nuovo indirizzo vale appena inserisci il codice inviato lì.',
      blocks: [
        [
          'Apri **Impostazioni → Profilo account**, scegli **Cambia indirizzo** e inserisci il nuovo indirizzo.',
          'Inserisci nella stessa pagina il codice di 6 cifre inviato lì.',
        ],
        'Fino ad allora non cambia nulla: accedi con il vecchio indirizzo. Un codice vale 10 minuti, e **Invia di nuovo il codice** ne invia un altro. Una modifica che nessuno conferma finisce da sola dopo 24 ore.',
        'Se questo server non può inviare e-mail, il codice si trova solo nel suo registro. Chiedilo all’amministratore. Un amministratore può anche cambiare l’indirizzo per te.',
      ],
      action: 'Apri il profilo account',
      keywords: ['verifica', 'verificare', 'codice', 'confermare e-mail', 'cambiare e-mail', 'nuova e-mail'],
    },
    'download-your-data': {
      title: 'Vedere che cosa è salvato su di te, o andartene',
      summary: 'Scarica ciò che il server sa di te, e che cosa succede quando il tuo account viene chiuso.',
      blocks: [
        '**Impostazioni → Dati e privacy → Scarica i miei dati** salva un file con il tuo account, i tuoi accessi e le sessioni, il tuo spazio e quanti elementi ha la tua Cassaforte. Non contiene file né segreti: scarica i file da **File** e le password con **Importa / Esporta** nella Cassaforte.',
        'Non puoi eliminare da solo il tuo account, perché appartiene alla tua azienda. Chiedi a un amministratore. Decide se i tuoi file vengono eliminati o restano come cartella del team. La tua Cassaforte, i documenti privati, le conversazioni con l’IA e i backup delle cartelle vengono sempre eliminati con l’account: salva prima ciò che ti serve ancora.',
      ],
      action: 'Apri Dati e privacy',
      keywords: ['esportare', 'gdpr', 'copia dei dati', 'eliminare account', 'chiudere account', 'lasciare l’azienda'],
    },
    'login-history': {
      title: 'Vedere dove è stato usato il tuo account',
      summary: 'Controlla gli accessi recenti per individuare qualcosa che non riconosci.',
      blocks: [
        '**Impostazioni → Dati e privacy → Cronologia accessi** elenca gli accessi al tuo account, con il momento in cui ciascuno è stato visto l’ultima volta.',
        'Se qualcosa non ti torna: cambia la password, disconnetti le sessioni che non riconosci in **Impostazioni → Sicurezza e accesso → Sessioni attive** e attiva l’autenticazione a due fattori.',
      ],
      action: 'Apri Dati e privacy',
      keywords: ['cronologia', 'attività', 'accessi', 'registro accessi', 'dispositivi', 'sospetto'],
    },
    // ── Sicurezza e accesso ──
    'how-encryption-works': {
      title: 'Due tipi di archiviazione, e chi può leggere che cosa',
      summary: 'La tua azienda può gestire i file normali. Ciò che è riservato non lo apre nessuno senza una chiave.',
      blocks: [
        [
          '**File e cartelle del team**: sono crittografati sui dischi del server, con chiavi che il server possiede. Così la tua azienda può gestirli, recuperarli e farne copie. Un amministratore può aprirli, ma solo con un motivo, per un tempo limitato, e viene registrato.',
          '**La Cassaforte, gli spazi riservati, i documenti dello Spazio di lavoro, le conversazioni con l’IA e i backup delle cartelle** vengono chiusi nel tuo browser prima dell’invio (crittografia end-to-end). Il server li conserva ma non può leggerli, e nemmeno un amministratore.',
        ],
        'Ciò che solo tu o poche persone potete leggere, come stipendi, contratti o fascicoli del personale, va nella Cassaforte o in uno spazio riservato.',
        'Se perdi la password, la chiave di recupero e tutte le passkey con l’indicazione **Senza password**, nessuno potrà più aprire ciò che è crittografato end-to-end. Non c’è una porta di servizio, nemmeno per l’amministratore.',
        'Resta un limite: il server fornisce anche questa app. Chi controlla il server potrebbe modificarla, quindi usa solo un server gestito da persone di cui ti fidi.',
      ],
      action: 'Vedi che cosa possono vedere gli amministratori',
      keywords: ['crittografia', 'end-to-end', 'privacy', 'sicurezza', 'chiavi', 'chi può vedere i miei file'],
    },
    'turn-on-two-factor': {
      title: 'Attivare l’autenticazione a due fattori',
      summary: 'Chiedi un codice dal telefono oltre alla password quando accedi.',
      blocks: [
        [
          'Apri **Impostazioni → Sicurezza e accesso**.',
          'In **Autenticazione a due fattori**, scegli **Configura 2FA**. AVIkeep potrebbe chiederti di nuovo la password.',
          'Scansiona il codice QR con un’app di autenticazione, oppure inserisci al suo interno la chiave segreta.',
          'Per finire, inserisci il codice di 6 cifre mostrato dall’app.',
          'Conserva i tuoi 10 codici di backup in un luogo sicuro, lontano dal telefono.',
        ],
        'Per disattivarla in seguito, confermi con la password e un codice dell’app o di backup. Per un nuovo telefono scegli invece **Usa un’altra app di autenticazione**.',
      ],
      action: 'Apri Sicurezza e accesso',
      keywords: ['2fa', 'due fattori', 'verifica in due passaggi', 'mfa', 'autenticatore', 'totp', 'google authenticator', 'otp', 'codice', 'configurare', 'configurare 2FA'],
    },
    'backup-codes': {
      title: 'Usare e rinnovare i codici di backup',
      summary: 'Codici monouso per accedere quando l’app di autenticazione non è disponibile.',
      blocks: [
        'Quando attivi l’autenticazione a due fattori ricevi 10 codici di backup. Ognuno funziona una volta, al posto di un codice dell’app.',
        '**Impostazioni → Sicurezza e accesso → Codici di backup** mostra quanti te ne restano. Scegli **Rigenera codici di backup** per ottenere una nuova serie: confermi con la password e un codice, e i vecchi codici smettono subito di funzionare.',
      ],
      action: 'Apri Sicurezza e accesso',
      keywords: ['codici di backup', 'codici di recupero', 'telefono perso', 'codici 2fa', 'monouso'],
    },
    'lost-two-factor-device': {
      title: 'Ho perso il telefono con l’app di autenticazione',
      summary: 'Rientra con un codice di backup, una passkey o la chiave di recupero, poi configura il nuovo telefono.',
      blocks: [
        [
          'Nella pagina di accesso inserisci un codice di backup al posto del codice dell’app. Ognuno vale una volta. Oppure accedi con una passkey.',
          'Né codice di backup né passkey? Scegli **Hai perso il telefono e i codici di backup?** nella pagina di accesso. La tua password e la tua chiave di recupero insieme disattivano i due fattori e rimuovono le tue passkey.',
          'Dopo l’accesso apri **Impostazioni → Sicurezza e accesso** e configura i due fattori sul nuovo telefono, con **Usa un’altra app di autenticazione** se sono ancora attivi. I codici del vecchio telefono smettono di funzionare.',
        ],
        'La chiave di recupero sostituisce una cosa persa, non due. Se non ce l’hai, o l’hai appena usata per una password dimenticata, chiedi a un amministratore di reimpostare i due fattori. Questo non apre nulla di ciò che è crittografato end-to-end.',
      ],
      action: 'Aiuto guidato',
      keywords: ['telefono perso', 'nuovo telefono', 'telefono rubato', 'codice', 'reimpostare'],
    },
    'passkeys': {
      title: 'Accedere con una passkey',
      summary: 'L’impronta, il volto o una chiave di sicurezza al posto della password.',
      blocks: [
        [
          'Apri **Impostazioni → Sicurezza e accesso → Passkey** e scegli **Aggiungi una passkey**.',
          'Conferma con la password se ti viene chiesta, poi segui le indicazioni del dispositivo.',
          'La prossima volta scegli **Accedi con una passkey** nella pagina di accesso. Non servono né l’e-mail né un codice.',
        ],
        'Puoi avere fino a 10 passkey, per esempio una per dispositivo. Una passkey con l’indicazione **Senza password** apre anche i tuoi documenti privati, senza la password.',
        'Rimuovi una passkey quando dai via un dispositivo. Le sessioni aperte con quella passkey finiscono subito.',
      ],
      action: 'Apri la sicurezza',
      keywords: ['passkey', 'impronta', 'volto', 'chiave di sicurezza', 'senza password', 'windows hello', 'configurare passkey'],
    },
    'recovery-key': {
      title: 'La tua chiave di recupero',
      summary: 'Apre la tua Cassaforte e i tuoi documenti privati se dimentichi la password.',
      blocks: [
        [
          'Viene creata nel tuo browser al primo accesso. Il server non la vede mai, quindi nessuno può inviartela di nuovo.',
          'Tienila su carta o in un altro gestore di password, lontano dalla password.',
          'Sostituisce una sola cosa persa: una password dimenticata o, insieme alla password, un telefono perso. Dopo continua a funzionare.',
        ],
        'L’hai persa ma conosci ancora la password? Scegli **Crea una nuova chiave di recupero** in **Impostazioni → Sicurezza e accesso**. La vecchia chiave funziona finché non hai salvato quella nuova.',
      ],
      action: 'Apri la sicurezza',
      keywords: ['chiave di recupero', 'chiave persa', 'nuova chiave'],
    },
    'active-sessions': {
      title: 'Disconnettere gli altri dispositivi',
      summary: 'Vedi dove hai effettuato l’accesso, e chiudi ciò che non riconosci.',
      blocks: [
        '**Impostazioni → Sicurezza e accesso → Sessioni attive** mostra i dispositivi collegati al tuo account, e dove si trovano se il server lo sa.',
        'Chiudine una con **Revoca sessione**, o tutte le altre insieme con **Disconnetti gli altri dispositivi**. Se non ne riconosci una, cambia anche la password.',
      ],
      action: 'Apri la sicurezza',
      keywords: ['sessioni', 'dispositivi', 'disconnetti ovunque', 'revocare', 'portatile perso'],
    },
    'suspicious-sign-in': {
      title: 'Password sbagliate e accesso bloccato',
      summary: 'Che cosa succede dopo i tentativi falliti, e che cosa fare quando non erano tuoi.',
      blocks: [
        [
          'Dopo 5 tentativi sbagliati di fila ricevi un’e-mail, se questo server può inviarne.',
          'Dopo 10 l’accesso resta chiuso per 15 minuti.',
          'Dove hai effettuato l’accesso di recente, i tentativi sbagliati di altri non possono bloccarti.',
        ],
        'Non erano tuoi? Allora qualcuno conosce il tuo indirizzo e-mail e sta indovinando. Cambia la password, disconnetti gli altri dispositivi e attiva l’autenticazione a due fattori.',
      ],
      action: 'Apri la sicurezza',
      keywords: ['bloccato', 'troppi tentativi', 'e-mail di avviso', 'hackerato', 'forza bruta', 'attività sospetta'],
    },
    'stay-safe-from-phishing': {
      title: 'Riconoscere truffe e messaggi falsi',
      summary: 'Ciò che nessuno ha bisogno di sapere per aiutarti.',
      blocks: [
        'Nessuno ha bisogno della tua password, della chiave di recupero, dei codici di backup, dei codici a due fattori o del PIN della cassaforte per aiutarti: né l’amministratore di questo server, né chi dice di lavorare ad AVIkeep. Non condividerli mai.',
        [
          'Accedi solo dall’indirizzo di AVIkeep che usi di solito. Controllalo prima di digitare la password.',
          'Diffida dei messaggi che ti mettono fretta.',
          'Non sei sicuro che un messaggio sia autentico? Chiedi all’amministratore di questo server di persona o per telefono, senza rispondere al messaggio.',
        ],
      ],
      action: 'Apri Sicurezza e accesso',
      keywords: ['phishing', 'truffa', 'frode', 'email falsa', 'furto d’identità', 'ingegneria sociale'],
    },
    'what-administrators-can-see': {
      title: 'Che cosa possono vedere gli amministratori e che cosa no',
      summary: 'Ciò che può leggere chi si occupa di questo server, e ciò che per loro resta chiuso.',
      blocks: [
        'Chiuso per loro:',
        [
          'La tua Cassaforte, e i nomi di ciò che contiene.',
          'Gli spazi riservati di cui non sono membri: nomi, file e note.',
          'I tuoi documenti privati dello Spazio di lavoro, le tue conversazioni con l’IA e i backup delle tue cartelle.',
          'La tua password, il tuo PIN e la tua chiave di recupero. Non lasciano mai il tuo browser.',
        ],
        'Aperto per loro:',
        [
          'I file e le cartelle del team, dopo averli aperti con un motivo. Se sono i tuoi file, vieni subito a sapere chi è stato e perché. La tua azienda può anche impedirlo per i file personali.',
          'Il registro di audit: chi ha effettuato l’accesso e da dove, e chi ha caricato, aperto, condiviso o eliminato che cosa.',
          'Il tuo nome, indirizzo, ruolo e gruppi, quanto spazio usi e quanti spazi riservati esistono.',
          'I documenti che apri nell’editor di Office: quelli può leggerli il server stesso.',
        ],
        'Un amministratore può reimpostare la tua password e poi accedere come te. Te ne accorgi: ricevi un messaggio, la tua password non funziona più ed è scritto nel registro di audit. Anche allora ciò che è crittografato end-to-end resta chiuso.',
      ],
      keywords: ['privacy', 'amministratore', 'accesso', 'l’amministratore può vedere i miei file', 'nomi dei file', 'fiducia', 'spiare'],
    },
    // ── File ──
    'upload-files': {
      title: 'Caricare file e cartelle',
      summary: 'Trascinali sulla pagina o usa il pulsante Carica.',
      blocks: [
        [
          'Apri **File** e vai nella cartella giusta.',
          'Trascina file o cartelle sulla pagina, oppure scegli **Carica** e poi **Carica file** o **Carica una cartella**.',
          'Se un nome esiste già, scegli **Tieni entrambi**, **Sostituisci** o **Salta**. Con **Sostituisci** il vecchio file resta come versione precedente.',
        ],
        'Se la connessione si interrompe, il caricamento riprende da dove si era fermato. Un file può arrivare a 10 GB, salvo un limite diverso della tua azienda.',
        'Stipendi, contratti e altre cose riservate vanno in uno spazio riservato della **Cassaforte**, non qui.',
      ],
      action: 'Vai ai file',
      keywords: ['caricare', 'aggiungere file', 'trascinare', 'cartella', 'file grande', 'riprendere'],
    },
    'organize-files': {
      title: 'Tenere in ordine i tuoi file',
      summary: 'Cartelle, spostare, copiare, rinominare e preferiti.',
      blocks: [
        [
          '**Nuova cartella** crea una cartella dove ti trovi.',
          'Il menu di un file o di una cartella contiene **Sposta in**, **Copia in** e **Rinomina**. Per farlo con più elementi insieme, selezionali prima.',
          '**Aggiungi ai preferiti** mette un elemento in **Preferiti**, così lo trovi in fretta.',
        ],
        'Spostare qualcosa in un altro posto, per esempio dai tuoi file a una cartella del team, mette fine alla sua condivisione e ai suoi link pubblici. Da quel momento hanno accesso le persone del nuovo posto.',
      ],
      action: 'Vai ai file',
      keywords: ['spostare', 'copiare', 'rinominare', 'cartella', 'preferito', 'organizzare', 'selezionare'],
    },
    'find-files': {
      title: 'Trovare un file',
      summary: 'Cerca per nome, o guarda un solo tipo di file.',
      blocks: [
        'Scrivi una parte del nome nel campo di ricerca in alto. Cerca nei tuoi file, nelle cartelle del team e in ciò che è condiviso con te.',
        'A sinistra puoi anche elencare tutti i documenti, le immagini, i video o i file audio. In **Preferiti** c’è ciò che hai contrassegnato.',
        'La ricerca guarda solo i nomi, non ciò che è scritto dentro un file.',
      ],
      action: 'Vai ai file',
      keywords: ['cercare', 'trovare', 'filtrare', 'tipo', 'documenti', 'foto', 'video', 'file perso'],
    },
    'preview-and-download': {
      title: 'Vedere un file o scaricarlo',
      summary: 'Aprilo qui, o salvalo sul tuo computer.',
      blocks: [
        'Fai clic su un file per vederlo. Immagini, video, audio, PDF e file di testo si aprono qui; gli altri puoi scaricarli.',
        '**Scarica**, nel menu di un file o di una cartella, lo salva sul tuo computer. Una cartella, o più file selezionati, arriva come un unico file ZIP.',
        '**Dettagli** mostra dimensione, posizione, chi l’ha modificato per ultimo, le versioni precedenti e che cosa gli è successo.',
      ],
      action: 'Vai ai file',
      keywords: ['anteprima', 'aprire', 'vedere', 'scaricare', 'salvare', 'zip', 'dettagli', 'video', 'pdf'],
    },
    'delete-and-restore': {
      title: 'Eliminare i file e recuperarli',
      summary: 'I file eliminati aspettano nel cestino prima di sparire per sempre.',
      blocks: [
        '**Sposta nel cestino** mette un file o una cartella nel **Cestino**. Lì nessuno può aprirlo, e i suoi link pubblici smettono di funzionare.',
        'Per recuperarlo, apri il cestino e scegli **Ripristina**. Torna al suo posto, con la condivisione e i link.',
        'Gli elementi restano nel cestino 30 giorni, se la tua azienda non ha scelto un altro tempo, e fino ad allora occupano spazio. **Elimina definitivamente** libera subito lo spazio.',
        'Ciò che viene eliminato definitivamente non si può recuperare qui. Solo un backup dell’intero server potrebbe ancora averlo.',
        'Una cartella del team ha un cestino proprio. Sceglilo in alto, sotto **Cestino di**.',
      ],
      action: 'Apri il cestino',
      keywords: ['eliminare', 'cestino', 'ripristinare', 'recuperare', 'svuotare il cestino', 'eliminato per errore'],
    },
    'import-from-another-cloud': {
      title: 'Portare i tuoi file da un altro cloud',
      summary: 'Importa una cartella intera o un file ZIP, con tutto ciò che contiene.',
      blocks: [
        [
          'Scarica i tuoi file da Google Drive, Dropbox o un altro servizio, o usa la cartella che quel servizio tiene sul tuo computer.',
          'Vai nella cartella giusta e scegli **Importa**.',
          'Scegli **Una cartella** o **Un file ZIP**, guarda che cosa è stato trovato e scegli **Avvia importazione**.',
        ],
        'Le cartelle all’interno restano come sono. Alla fine un rapporto elenca ogni file che non è stato possibile importare, e perché. Nel vecchio posto non viene eliminato nulla.',
      ],
      action: 'Vai ai file',
      keywords: ['google drive', 'dropbox', 'onedrive', 'mega', 'nextcloud', 'migrare', 'importare', 'zip'],
    },
    'file-versions': {
      title: 'Tornare a una versione precedente di un file',
      summary: 'Quando un file viene sostituito, quello di prima resta.',
      blocks: [
        [
          'Apri il menu del file e scegli **Dettagli**, poi **Versioni**.',
          'Scarica una versione precedente, o ripristinala. Quella attuale diventa allora una versione precedente.',
        ],
        'Di solito si conservano le ultime 10 versioni; la tua azienda può fissare un altro numero. Contano nello spazio, e puoi eliminarne definitivamente singole.',
      ],
      action: 'Vai ai file',
      keywords: ['versione', 'versione precedente', 'cronologia', 'sovrascritto', 'sostituito', 'annullare'],
    },
    'team-folders': {
      title: 'Le cartelle del team',
      summary: 'Cartelle che appartengono all’azienda, non a una sola persona.',
      blocks: [
        'Le tue sono a sinistra, sotto **Cartelle del team**. Ciò che contengono resta quando qualcuno se ne va, e hanno un limite di spazio proprio.',
        [
          '**Può vedere**: aprire e scaricare.',
          '**Può modificare**: anche caricare, modificare e spostare nel cestino.',
          '**Può gestire**: anche dare accesso, creare link pubblici ed eliminare definitivamente.',
        ],
        'Una nuova cartella del team viene creata da un amministratore, che ne nomina anche i gestori. Sono poi loro a decidere chi entra, con **Condividi**.',
        'Gli amministratori possono aprire le cartelle del team con un motivo. Per stipendi e altre cose riservate usa uno spazio riservato della **Cassaforte**.',
      ],
      action: 'Vai ai file',
      keywords: ['team', 'cartella condivisa', 'cartella di gruppo', 'reparto', 'ruoli', 'permessi'],
    },
    // ── Condivisione ──
    'share-a-secure-link': {
      title: 'Inviare un link pubblico a qualcuno di esterno',
      summary: 'Chi ha il link può aprire il file o la cartella, senza account.',
      blocks: [
        [
          'Apri il menu del file o della cartella e scegli **Condividi**, poi **Link pubblici**.',
          'Scegli **Nuovo link**. Puoi impostare una password, una scadenza e un numero di download, o consentire solo la visualizzazione.',
          'Scegli **Crea link**, copia l’indirizzo e invialo.',
        ],
        'Un link funziona per chiunque lo riceva. Imposta una password e una scadenza, e invia la password per una via diversa dal link.',
        'La tua azienda può richiedere una password o una scadenza, chiedere prima l’approvazione di un amministratore, o disattivare i link pubblici. Con i colleghi condividi invece direttamente.',
      ],
      action: 'Vai ai file',
      keywords: ['link pubblico', 'condividere link', 'esterno', 'inviare file', 'password', 'scadenza', 'cliente', 'ospite'],
    },
    'manage-shared-links': {
      title: 'Vedere, cambiare o rimuovere i tuoi link pubblici',
      summary: 'Tutti i link che hai creato sono in un unico elenco.',
      blocks: [
        'Apri **Condivisi → Link pubblici** in File. Lì puoi copiare di nuovo l’indirizzo di un link in ogni momento.',
        [
          '**Modifica le impostazioni del link**: un’altra password, scadenza o numero di download.',
          '**Chi ha usato il link**: quando è stato aperto e che cosa è stato scaricato.',
          '**Rimuovi link**: smette subito di funzionare e non si può recuperare.',
        ],
        'Gli amministratori vedono quali link esistono e possono rimuoverli.',
      ],
      action: 'Apri i link condivisi',
      keywords: ['revocare', 'eliminare link', 'smettere di condividere', 'statistiche', 'download', 'scadenza'],
    },
    'share-link-not-working': {
      title: 'Un link pubblico non si apre',
      summary: 'Che cosa dice la pagina e che cosa fare.',
      blocks: [
        [
          '**Questo link è scaduto**: la sua scadenza è passata.',
          '**Questo link è esaurito**: tutti i download consentiti sono stati usati.',
          '**Questo link non è ancora aperto**: un amministratore deve ancora approvarlo.',
          '**Questo link non funziona**: manca una parte dell’indirizzo, il link è stato rimosso, o il file è nel cestino.',
        ],
        'Hai ricevuto il link? Chiedine uno nuovo a chi te l’ha inviato. L’hai creato tu? Cercalo sotto **Condivisi → Link pubblici** e cambia la scadenza o il numero di download, o creane uno nuovo.',
      ],
      action: 'Aiuto guidato',
      keywords: ['link rotto', 'scaduto', 'non trovato', 'link non valido', 'password del link'],
    },
    'share-with-colleagues': {
      title: 'Condividere con i colleghi',
      summary: 'Dai a una persona, a un gruppo o a tutta l’azienda l’accesso a un file o a una cartella.',
      blocks: [
        [
          'Apri il menu del file o della cartella e scegli **Condividi**, poi **Persone**.',
          'Cerca persone o gruppi sotto **Aggiungi persone o gruppi**.',
          'Scegli che cosa possono fare: **Può vedere**, **Può modificare** o **Può gestire**.',
        ],
        'Ricevono un messaggio e lo trovano sotto **Condivisi**. Ciò che condividi tu è elencato lì sotto **Da me**. Nella stessa finestra puoi cambiare l’accesso o toglierlo in ogni momento.',
        'Chi ha accesso a una cartella lo ha anche a tutto ciò che contiene, compreso quello che si aggiunge dopo.',
      ],
      action: 'Vai ai file',
      keywords: ['condividere', 'collega', 'accesso', 'permesso', 'gruppo', 'dare accesso', 'smettere di condividere'],
    },
    // ── Spazio di archiviazione ──
    'storage-quota': {
      title: 'Che cosa conta nel tuo spazio',
      summary: 'La barra a sinistra mostra quanto spazio hai usato.',
      blocks: [
        [
          'I tuoi file, anche quelli nel cestino, e le loro versioni precedenti.',
          'I backup di cartelle del tuo computer.',
          'I tuoi documenti dello Spazio di lavoro e le tue conversazioni con l’IA.',
        ],
        'Non contano: la tua Cassaforte, ciò che altri condividono con te e le cartelle del team. Le cartelle del team e gli spazi riservati hanno limiti propri.',
        'Quando è pieno, i caricamenti si fermano finché non c’è di nuovo posto. Un amministratore può dartene di più.',
      ],
      action: 'Apri Space Lens',
      keywords: ['spazio', 'quota', 'limite', 'pieno', 'spazio usato', 'più spazio'],
    },
    'space-lens': {
      title: 'Vedere che cosa usa il tuo spazio',
      summary: 'Space Lens mostra dove va lo spazio.',
      blocks: [
        [
          '**Panoramica**: i tipi di file, quanto cresce in fretta e quando sarà pieno.',
          '**Mappa**: cartelle e file come riquadri. Più grande è il riquadro, più spazio occupa.',
          '**Pulizia**: il cestino, i duplicati, i file grandi e quelli che nessuno modifica da tempo.',
        ],
        '**Esporta CSV** salva i numeri come tabella.',
      ],
      action: 'Apri Space Lens',
      keywords: ['space lens', 'analisi', 'mappa dello spazio', 'previsione', 'csv', 'file più grandi'],
    },
    'free-up-space': {
      title: 'Liberare spazio',
      summary: 'Trova ciò che si può togliere e recupera lo spazio.',
      blocks: [
        [
          'Apri **Lens** e vai a **Pulizia**.',
          'Guarda **Duplicati**, **File grandi** e **File vecchi**. Per i duplicati, **Seleziona i suggeriti** segna le copie in più.',
          'Scegli **Sposta nel cestino**. Lo spazio è libero quando i file hanno lasciato il cestino: scegli **Svuota il cestino** se ti serve subito.',
        ],
        'Space Lens non seleziona mai al posto tuo file preferiti o condivisi, e non elimina nulla da solo. I file contano come duplicati quando nome e dimensione sono uguali: guarda prima di eliminare.',
      ],
      action: 'Apri Space Lens',
      keywords: ['pulire', 'eliminare file grandi', 'duplicati', 'spazio pieno', 'svuotare il cestino'],
    },
    // ── Cassaforte ──
    'vault-getting-started': {
      title: 'Iniziare con la Cassaforte',
      summary: 'Un posto chiuso per password, note e codici che solo tu puoi leggere.',
      blocks: [
        [
          'Apri la **Cassaforte** e scegli un PIN da 6 a 12 cifre.',
          'Scegli **Aggiungi**: **Credenziali**, **Nota sicura**, **Chiave API**, **Codice OTP**, **File sicuro** con testo libero, o **Chiave di recupero**.',
          'Scegli **Blocca** quando hai finito. La Cassaforte si blocca anche da sola dopo un po’ di inattività.',
        ],
        'Ordina gli elementi in cartelle e segna come preferito ciò che ti serve spesso. La scheda **Autenticatore** mostra i tuoi codici monouso, la scheda **Spazi riservati** gli spazi che condividi con poche persone.',
        'Tutto viene crittografato nel tuo browser, anche i nomi degli elementi. Se perdi la password e la chiave di recupero, nessuno potrà più aprire la Cassaforte.',
      ],
      action: 'Apri la Cassaforte',
      keywords: ['gestore di password', 'cassaforte', 'nota sicura', 'chiave api', 'cartelle', 'preferiti'],
    },
    'vault-pin': {
      title: 'Il PIN della Cassaforte, e quando si blocca',
      summary: 'Che cosa succede dopo PIN sbagliati, e come impostarne uno nuovo.',
      blocks: [
        'Il server conta i PIN sbagliati. Dopo 5 di fila devi aspettare, ogni volta un po’ di più. Dopo 10 il PIN non funziona più finché non ne imposti uno nuovo. Non viene eliminato nulla.',
        'Per impostare un nuovo PIN scegli **PIN dimenticato?** e conferma con la password del tuo account, e un codice della tua app se i due fattori sono attivi.',
        '**Sicurezza della cassaforte**, nella Cassaforte, offre di più:',
        [
          '**Blocca dopo inattività**: dopo quanti minuti la Cassaforte si blocca da sola.',
          '**Chiedi un codice di autenticazione**: per aprire la Cassaforte serve allora anche un codice della tua app, oltre al PIN.',
          '**Blocca su tutti i dispositivi**: chiude la Cassaforte ovunque, per esempio dopo aver perso un portatile.',
        ],
        'Un PIN più lungo è molto più difficile da indovinare. Date e sequenze come 123456 vengono rifiutate.',
      ],
      action: 'Apri la Cassaforte',
      keywords: ['pin', 'pin dimenticato', 'cambiare pin', 'cassaforte bloccata', 'blocco automatico', 'reimpostare PIN', 'cambiare PIN'],
    },
    'vault-health': {
      title: 'Salute della cassaforte e Assistente di sicurezza',
      summary: 'Trova le password deboli, riutilizzate e vecchie, e correggile.',
      blocks: [
        '**Salute del portachiavi** assegna alle tue credenziali un punteggio su 100 e segnala le password **Debole**, **Riutilizzata** o **Vecchia**. Seleziona una segnalazione per vedere gli elementi che riguarda.',
        'L’**Assistente di sicurezza** trasforma tutto questo in un breve elenco di cosa correggere per primo. Funziona interamente sul tuo dispositivo: per calcolarlo non viene inviato nulla della tua cassaforte.',
        'Usa il **Generatore** per creare password forti e uniche quando le aggiorni.',
      ],
      action: 'Apri la Cassaforte',
      keywords: ['salute', 'punteggio', 'password debole', 'password riutilizzata', 'password vecchia', 'generatore', 'password sicura', 'verifica'],
    },
    'vault-import-export': {
      title: 'Portare dentro le password, o portarle via',
      summary: 'Importa da un altro gestore di password, o salva una tua copia.',
      blocks: [
        'Scegli **Importa / Esporta** nella Cassaforte. Puoi importare un file CSV di Chrome, Bitwarden o 1Password, o un file esportato da AVIkeep. Viene letto sul tuo dispositivo.',
        'I file esportati sono testo in chiaro: chi ne apre uno può leggere tutte le password. Eliminalo appena non ti serve più.',
      ],
      action: 'Apri la Cassaforte',
      keywords: ['importare password', 'esportare', 'bitwarden', '1password', 'chrome', 'csv'],
    },
    'vault-copy-safely': {
      title: 'Copiare password e codici monouso in sicurezza',
      summary: 'I segreti copiati vengono cancellati automaticamente dagli appunti.',
      blocks: [
        'Quando copi una password o un codice dalla cassaforte, AVIkeep svuota gli appunti 25 secondi dopo, così non restano dove altre app potrebbero leggerli.',
        'Per un elemento **Codice OTP**, aggiungi il segreto incollandolo o con **Importa immagine del codice QR**: la cassaforte mostra il codice attuale, pronto da copiare.',
      ],
      action: 'Apri la Cassaforte',
      keywords: ['copiare', 'appunti', 'incollare', 'otp', 'codice totp', 'codice monouso', 'qr'],
    },
    'confidential-spaces': {
      title: 'Spazi riservati per stipendi, contratti e fascicoli del personale',
      summary: 'Cartelle che solo le persone che nomini possono aprire. Gli amministratori no.',
      blocks: [
        [
          'Apri la **Cassaforte**, sbloccala e scegli **Spazi riservati**.',
          'Scegli **Nuovo spazio riservato** e dagli un nome. Solo i membri possono leggerlo.',
          'Carica lì i file e aggiungi le persone che possono vederli.',
        ],
        'File, nomi e cartelle vengono crittografati nel browser. Il server e i suoi amministratori vedono solo che lo spazio esiste, quanto è grande e chi sono i membri. Lo spazio ha un cestino proprio, le versioni e una cronologia di chi ha aperto che cosa.',
        'Se tutti i membri perdono l’accesso, nessuno può recuperare ciò che c’è nello spazio. Nomina almeno due gestori.',
        'C’è già qualcosa di riservato nei tuoi file? Scaricalo, caricalo nello spazio ed elimina definitivamente l’originale. Le copie nei backup del server spariscono solo quando questi scadono.',
      ],
      action: 'Apri la Cassaforte',
      keywords: ['stipendi', 'buste paga', 'risorse umane', 'contratti', 'riservato', 'file segreti', 'finanza', 'personale'],
    },
    'confidential-space-members': {
      title: 'Dare accesso a uno spazio riservato',
      summary: 'Aggiungi membri, assicurati che siano davvero loro, e togli l’accesso.',
      blocks: [
        [
          'Apri lo spazio, scegli **Membri**, poi **Aggiungi persona**.',
          'Scegli la persona. Deve aver aperto una volta la propria Cassaforte.',
          'Confronta con lei il numero di sicurezza, di persona o per telefono. Se vedete entrambi lo stesso, non c’è nessuno in mezzo.',
          'Scegli che cosa può fare: **Può vedere**, **Può modificare** o **Può gestire**.',
        ],
        'I nuovi membri possono aprire tutto ciò che c’è nello spazio, anche le versioni precedenti. Se rimuovi qualcuno, perde subito l’accesso e lo spazio riceve una nuova chiave. Ciò che ha aperto o scaricato prima può averlo ancora.',
        'Il numero di una persona che conosci è cambiato? Forse ha ricominciato da capo dopo aver perso la password, o qualcuno cerca di leggere. Chiediglielo prima di accettarlo.',
      ],
      action: 'Apri la Cassaforte',
      keywords: ['membro', 'aggiungere', 'rimuovere', 'numero di sicurezza', 'verificare', 'gestore', 'accesso'],
    },
    'vault-warnings': {
      title: 'Un avviso nella Cassaforte o in uno spazio riservato',
      summary: 'AVIkeep controlla che nessuno abbia cambiato qualcosa alle tue spalle. Ecco che cosa significano i messaggi.',
      blocks: [
        [
          '**La tua cassaforte è stata modificata fuori da AVIkeep**, o **Il contenuto di questo spazio non corrisponde alla sua firma**: qualcosa è stato modificato, tolto o rimesso senza la firma di un tuo dispositivo o di un membro.',
          '**La tua cassaforte è stata riportata a una versione precedente**, o **Questo spazio è più vecchio di quando l’hai visto l’ultima volta**: il server ha uno stato più vecchio di quello che avevi già visto.',
        ],
        'Il server è appena stato ripristinato da un backup? Chiedi all’amministratore. In quel caso è il motivo abituale, e puoi accettare lo stato dopo averlo controllato. Ciò che è stato aggiunto dopo quel backup manca.',
        'Nessuno ha ripristinato nulla? Non accettarlo. Non fidarti degli elementi citati nel messaggio, e avvisa il tuo amministratore.',
      ],
      action: 'Apri la Cassaforte',
      keywords: ['avviso', 'manomissione', 'modificato', 'versione precedente', 'firma', 'integrità', 'ripristinato'],
    },
    // ── Workspace ──
    'workspace-create': {
      title: 'Scrivere documenti, fogli di calcolo e presentazioni',
      summary: 'Privati fin dall’inizio: solo tu puoi leggerli finché non li condividi.',
      blocks: [
        [
          'Apri lo **Spazio** e scegli **Documento vuoto**, **Foglio di calcolo vuoto** o **Presentazione vuota**, o un modello.',
          'Dagli un nome e comincia a scrivere. Si salva da solo.',
        ],
        'Le versioni precedenti restano, e puoi tornare a una di esse. Nelle presentazioni **Presenta** mostra le diapositive a schermo intero, e puoi scaricarle come file PowerPoint.',
        'Lo Spazio di lavoro non ha un cestino: un documento eliminato sparisce per sempre, con tutte le sue versioni.',
      ],
      action: 'Apri lo Spazio di lavoro',
      keywords: ['documento', 'foglio di calcolo', 'presentazione', 'diapositive', 'scrivere', 'creare', 'modello', 'powerpoint'],
    },
    'workspace-share': {
      title: 'Condividere un documento privato',
      summary: 'La persona riceve una chiave propria, creata nel tuo browser.',
      blocks: [
        [
          'Apri il menu del documento e scegli **Condividi**.',
          'Inserisci il nome o l’indirizzo di un collega e scegli **Può vedere** o **Può modificare**.',
          'La prima volta confrontate il numero di sicurezza, per telefono o di persona. Se vedete entrambi lo stesso, non c’è nessuno in mezzo.',
        ],
        'Troverà il documento sotto **Condivisi**. Resta crittografato end-to-end: il server non può leggerlo nemmeno ora.',
      ],
      action: 'Apri lo Spazio di lavoro',
      keywords: ['condividere documento', 'collaborare', 'editor', 'lettore', 'numero di sicurezza'],
    },
    'workspace-remove-access': {
      title: 'Togliere a qualcuno l’accesso a un documento',
      summary: 'Scegli tra togliere l’accesso e cambiare anche la chiave.',
      blocks: [
        'In **Condividi**, rimuovi la persona e scegli una delle due opzioni:',
        [
          '**Rimuovi e cambia la chiave**: non potrà leggere questo documento né alcuna modifica futura. Chi resta nell’elenco riceve automaticamente la nuova chiave.',
          '**Rimuovi solo l’accesso**: più veloce, ma conserva la chiave di ciò che il documento contiene ora.',
        ],
        'Se la persona potrebbe aver conservato una copia che ti preoccupa, usa **Rimuovi e cambia la chiave**.',
      ],
      action: 'Apri il Workspace',
      keywords: ['togliere accesso', 'smettere di condividere', 'revocare', 'rotazione della chiave', 'interrompere condivisione documento'],
    },
    'workspace-invitations': {
      title: 'Condividere con chi non è ancora pronto',
      summary: 'Un link di invito vale per una persona, una sola volta, per 7 giorni.',
      blocks: [
        'Chi non ha mai aperto lo Spazio di lavoro, o non ha ancora un account, non ha una chiave con cui condividere. Allora la finestra di condivisione propone **Crea un link di invito**.',
        [
          'Copia subito il link: viene mostrato solo questa volta. Contiene la chiave del documento, quindi invialo solo alla persona a cui è destinato.',
          'Funziona solo con un account per quell’esatto indirizzo e-mail. Gli account li crea l’amministratore.',
          '**Annulla invito**, nella stessa finestra, lo rende inutilizzabile.',
        ],
      ],
      action: 'Apri lo Spazio di lavoro',
      keywords: ['invitare', 'invito', 'link', 'esterno', 'nuovo collega', 'senza account', 'invito scaduto'],
    },
    'workspace-import-office': {
      title: 'Aprire file Word, Excel e PowerPoint',
      summary: 'Scegli l’editor privato o una copia esatta nell’editor Office.',
      blocks: [
        'Nel Workspace, scegli **Importa** e seleziona un file Word, Excel, PowerPoint, di testo, Markdown o CSV. Per i file Office scegli come modificarlo:',
        [
          '**Editor privato** (consigliato): cifrato end-to-end. Il file viene letto nel tuo browser e al server arrivano solo dati cifrati. Impaginazione, immagini, forme, tabelle e note vengono mantenute; animazioni, grafici, video e macro no.',
          '**Editor Office, copia esatta**: il file originale si apre esattamente come in Office, ma il server può leggere questo documento. In seguito puoi riportarlo alla crittografia end-to-end.',
        ],
        'I formati più vecchi (.doc, .xls, .ppt) non si possono importare: salvali prima come .docx, .xlsx o .pptx.',
      ],
      action: 'Apri il Workspace',
      keywords: ['importare', 'docx', 'xlsx', 'pptx', 'word', 'excel', 'powerpoint', 'office', 'onlyoffice', 'convertire'],
    },
    'workspace-conflicts': {
      title: '«Qualcun altro ha salvato prima»',
      summary: 'Cosa fare quando due persone modificano un documento nello stesso momento.',
      blocks: [
        'Le tue modifiche sono ancora lì: non è andato perso nulla. Scegli **Mantieni le mie modifiche** per rendere attuale la tua versione, oppure **Carica la loro versione**. In entrambi i casi l’altra versione resta nella cronologia del documento.',
      ],
      action: 'Apri il Workspace',
      keywords: ['conflitto', 'qualcun altro ha salvato prima', 'sovrascrivere', 'modifiche perse', 'versione'],
    },
    // ── Backup ──
    'backup-create-plan': {
      title: 'Eseguire il backup di una cartella del computer',
      summary: 'Backup cifrati e con versioni, eseguiti secondo una pianificazione.',
      blocks: [
        [
          'Apri **Backup** nella barra laterale e scegli **Crea un piano di backup**.',
          'Scegli la cartella di cui fare il backup.',
          'Scegli quando viene eseguito: manualmente, ogni ora, ogni giorno o ogni settimana.',
        ],
        'Ogni versione viene cifrata sul tuo dispositivo prima di essere caricata. Dopo ogni esecuzione, un campione di file viene ripristinato per prova e verificato, così sai che il backup funziona prima di averne bisogno.',
        'I backup pianificati richiedono Chrome, Edge o Opera su un computer, con AVIkeep aperto in una scheda. Negli altri browser un backup viene eseguito solo quando lo avvii tu e scegli la cartella.',
      ],
      action: 'Apri Backup',
      keywords: ['backup', 'copia di sicurezza', 'pianificazione', 'backup cartella', 'backup automatico', 'sincronizzare'],
    },
    'backup-restore': {
      title: 'Ripristinare file da un backup',
      summary: 'Recupera un file, un’intera cartella o una versione precedente.',
      blocks: [
        'Apri il piano, scegli una versione e ripristinala **In una cartella di questo dispositivo**, **Come file ZIP** o un file alla volta. Viene sempre creata una nuova cartella, quindi un ripristino non sovrascrive mai i file che hai ora.',
        'Da un altro computer puoi sfogliare e ripristinare le versioni di un piano. Per spostare lì il piano, scegli **Esegui invece il backup di una cartella di questo dispositivo**: smetterà di essere eseguito sul primo computer.',
      ],
      action: 'Apri Backup',
      keywords: ['ripristinare', 'recuperare file', 'versione precedente', 'vecchia versione', 'zip', 'altro computer'],
    },
    'backup-protection': {
      title: 'Protezione dai ransomware, blocchi e versioni',
      summary: 'Come Backup conserva una copia valida anche quando qualcosa va storto.',
      blocks: [
        [
          '**Protezione dai ransomware**: se all’improvviso i file sembrano cifrati o spariscono, l’esecuzione si ferma prima di salvare qualsiasi cosa e il tuo ultimo backup valido viene fissato. Se le modifiche erano tue, scegli **Queste modifiche sono mie: salvale**.',
          '**Blocco del backup**: ogni nuova versione può essere bloccata per un periodo. In quel periodo nessuno può eliminarla, nemmeno con la tua password. Le versioni bloccate continuano a occupare spazio finché il blocco non termina.',
          '**Versioni da conservare**: le versioni più vecchie vengono diradate nel tempo; le più recenti e quelle bloccate vengono sempre conservate.',
        ],
      ],
      action: 'Apri Backup',
      keywords: ['ransomware', 'protezione', 'blocco', 'conservazione', 'versioni da conservare', 'immutabile'],
    },
    // ── IA di AVIkeep ──
    'ai-getting-started': {
      title: 'Lavorare con l’assistente',
      summary: 'Fai domande, o lascialo lavorare sui tuoi file e documenti.',
      blocks: [
        [
          'Apri **IA**, scegli un modello e scrivi che cosa ti serve.',
          'Per le domande usa **Chat**. Con **Agente** può anche cercare, ordinare, scrivere e modificare nei tuoi file e documenti.',
          'Chiede prima di vedere i tuoi file o documenti, e mostra ogni modifica prima che tu la approvi. Molte si possono annullare dopo.',
        ],
        '**XWork** è un secondo agente per lavori più grandi sui documenti. Fa subito le piccole modifiche, ognuna con **Annulla**, e chiede prima di qualcosa di più grande.',
        'Un assistente può sbagliare. Controlla ciò che conta.',
        'L’elenco dei modelli è vuoto? Allora su questo server non ne è configurato nessuno, o la tua azienda non consente l’IA di altre società. Chiedi al tuo amministratore.',
      ],
      action: 'Apri AVIkeep AI',
      keywords: ['ia', 'assistente', 'agente', 'xwork', 'chat', 'modello', 'claude', 'gpt', 'gemini', 'ollama'],
    },
    'ai-privacy': {
      title: 'Che cosa vede l’assistente, e dove va',
      summary: 'Decidi tu che cosa può leggere un modello.',
      blocks: [
        [
          'Un modello su questo server tiene tutto su questo server. Lo dice il nome del modello.',
          'Un modello di un’altra società, come Claude, GPT o Gemini, riceve i tuoi messaggi e ciò che condividi nella conversazione. Funziona solo se la tua azienda lo consente; su un nuovo server è disattivato.',
          'Prima che i tuoi file o documenti vengano letti, ti viene chiesto, in ogni conversazione.',
          'Non vede mai la tua Cassaforte né uno spazio riservato.',
        ],
        'Le conversazioni salvate sono crittografate end-to-end. Eliminarne una la cancella per sempre.',
      ],
      action: 'Apri AVIkeep AI',
      keywords: ['privacy ia', 'dati', 'terzi', 'anthropic', 'openai', 'google', 'modello locale'],
    },
    // ── administration ──
    'admin-people': {
      title: 'Aggiungere persone, e che cosa succede quando se ne vanno',
      summary: 'Gli account si creano qui. Nessuno può registrarsi da solo.',
      blocks: [
        [
          'Apri **Amministrazione → Persone** e scegli **Aggiungi persona**.',
          'Inserisci nome, indirizzo e-mail e ruolo, e quanto può archiviare.',
          'Consegna la prima password di persona o per telefono. Viene mostrata una volta e vale 7 giorni. Al primo accesso la persona sceglie la propria.',
        ],
        'I ruoli:',
        [
          '**Membro**: le proprie cose e ciò che è condiviso con lui.',
          '**Revisore**: vede anche persone, regole, avvisi e registro di audit, ma non cambia nulla.',
          '**Amministratore**: gestisce anche membri, gruppi, cartelle del team, link e regole.',
          '**Proprietario**: tutto, compresi i backup, le impostazioni del server e gli altri amministratori. È bene averne due.',
        ],
        'Qualcuno se ne va? **Sospendi account** lo disconnette e conserva tutto. **Elimina account** chiede se i suoi file restano come cartella del team. La sua Cassaforte, i documenti privati e i backup delle cartelle vengono eliminati in ogni caso: prima fagli portare fuori ciò che serve all’azienda.',
      ],
      action: 'Apri Persone',
      keywords: ['aggiungere utente', 'nuovo account', 'dipendente', 'ruolo', 'revisore', 'proprietario', 'sospendere', 'uscita'],
    },
    'admin-help-people': {
      title: 'Aiutare qualcuno che non riesce a entrare',
      summary: 'Che cosa puoi fare nella pagina di una persona, e che cosa le costa.',
      blocks: [
        '**Password dimenticata.** Con la chiave di recupero fa da sé, con **Password dimenticata?** nella pagina di accesso, e non perde nulla. Senza, scegli **Reimposta password**: riceve da te una nuova prima password. I suoi file ci sono ancora tutti. La sua Cassaforte, i documenti privati, le conversazioni con l’IA e i backup delle cartelle si aprono solo con la vecchia password o la chiave di recupero; se non trova né l’una né l’altra, vengono eliminati.',
        '**Telefono perso.** Prima un codice di backup o una passkey. Se non ha né l’uno né l’altra, scegli **Reimposta i due fattori**.',
        '**Portatile rubato, o un accesso strano.** Scegli **Disconnetti ovunque** e falle impostare una nuova password.',
        'Assicurati che sia davvero quella persona a chiedere, meglio di persona o per telefono. Chi ti convince a reimpostare ottiene l’account. La persona viene avvisata di ogni reimpostazione, ed è scritto nel registro di audit.',
      ],
      action: 'Apri Persone',
      keywords: ['reimpostare password', 'reimpostare 2fa', 'dipendente bloccato', 'telefono perso', 'portatile rubato'],
    },
    'admin-open-files': {
      title: 'Aprire i file di qualcuno come amministratore',
      summary: 'Per le emergenze: con un motivo, per un tempo limitato, e viene registrato.',
      blocks: [
        [
          'Apri la persona sotto **Persone**, o la cartella del team sotto **Cartelle del team**, e scegli **Apri i file**.',
          'Indica un motivo e per quanto tempo, da 5 minuti a 8 ore.',
        ],
        'Puoi guardare e scaricare, ma non modificare né eliminare. Tutto ciò che apri è nel registro di audit. L’accesso finisce da solo, quando lo chiudi tu e quando esci.',
        'Se sono i file personali di qualcuno, quella persona viene avvisata subito, con il tuo nome e il tuo motivo. Per una cartella del team viene solo registrato.',
        'Un proprietario può impedirlo per i file personali, sotto **Regole**. La Cassaforte, gli spazi riservati, i documenti privati e i backup delle cartelle non si possono mai aprire così.',
      ],
      action: 'Vedi i file aperti',
      keywords: ['accedere ai file', 'emergenza', 'motivo', 'indagine', 'collega malato'],
    },
    'admin-rules': {
      title: 'Regole per tutti',
      summary: 'Ciò che tutti devono rispettare su questo server, in un unico posto.',
      blocks: [
        '**Amministrazione → Regole** decide, tra l’altro:',
        [
          'se tutti hanno bisogno dei due fattori, e dopo quanto tempo senza attività si viene disconnessi;',
          'da quali reti si può entrare;',
          'chi può creare link pubblici, per quanto tempo, e se serve una password;',
          'se si può usare l’IA di altre società, e se gli amministratori possono aprire i file personali;',
          'quanto può archiviare ogni persona, e per quanto si conservano cestino, vecchie versioni e registro di audit.',
        ],
        'I link in attesa di approvazione sono sotto **Amministrazione → Link pubblici**.',
        'Pensaci bene prima di limitare le reti: da casa o in viaggio non entra più nessuno, nemmeno tu.',
      ],
      action: 'Apri le regole',
      keywords: ['politica', 'impostazioni', 'rete', 'indirizzi ip', 'richiedere 2fa', 'approvazione', 'quota', 'conservazione'],
    },
    'admin-backups-and-log': {
      title: 'Backup e registro di audit',
      summary: 'Due cose da guardare prima di averne bisogno.',
      blocks: [
        '**Backup.** Il server fa un backup di sé ogni notte. I proprietari trovano i backup sotto **Amministrazione → Backup**.',
        [
          'Annota la chiave dei backup con **Mostra la chiave** e tienila altrove, non su questo server. Senza di essa non si apre nessun backup.',
          'Tieni i backup su un altro disco, o in un altro posto. La pagina ti avvisa se sono sullo stesso disco dei file.',
          'Il ripristino si fa con un comando sul server. La pagina lo mostra. Provalo una volta su un altro computer prima di averne bisogno.',
        ],
        '**Registro di audit.** Annota chi ha effettuato l’accesso e chi ha aperto, condiviso, modificato o eliminato che cosa. Ogni voce è firmata e legata alla precedente, quindi le modifiche si notano: **Controlla ora** controlla tutto. **Esporta** lo salva, con le firme se vuoi.',
        'Un backup contiene anche le Casseforti e gli spazi riservati, ma solo crittografati. La chiave dei backup non li apre.',
      ],
      action: 'Apri i backup',
      keywords: ['backup', 'ripristinare', 'chiave', 'emergenza', 'audit', 'registro', 'esportare', 'conformità'],
    },
    // ── Impostazioni ──
    'language-and-region': {
      title: 'Cambiare lingua, fuso orario e formato della data',
      summary: 'Usa AVIkeep nella tua lingua, con date e ore scritte come preferisci.',
      blocks: [
        '**Impostazioni → Lingua** passa AVIkeep da una lingua all’altra tra English, Français, Español, Deutsch, Italiano, Português, Türkçe e Русский.',
        '**Impostazioni → Regione e ora** imposta il **Fuso orario** (automatico o scelto da te), la **Regione**, il **Formato data**, il **Formato ora** e il **Primo giorno della settimana**. Un’anteprima mostra il risultato prima di salvare.',
      ],
      action: 'Apri le impostazioni della lingua',
      keywords: ['lingua', 'tradurre', 'traduzione', 'italiano', 'inglese', 'francese', 'spagnolo', 'tedesco', 'portoghese', 'turco', 'russo', 'fuso orario', 'formato data', '24 ore', 'settimana', 'ora'],
    },
    'appearance': {
      title: 'Cambiare l’aspetto di AVIkeep',
      summary: 'Modalità chiara o scura, colore di accento, dimensione del testo e animazioni.',
      blocks: [
        'Apri **Impostazioni → Aspetto** per scegliere:',
        [
          '**Display Mode** (modalità di visualizzazione): Light (chiara), Dark (scura), Midnight (nero puro) o System, che segue il tuo dispositivo.',
          '**Accent Color** (colore di accento) per pulsanti, link e selezioni, oppure una combinazione predefinita.',
          '**Font Size** (dimensione del testo): Small, Default o Large.',
          '**Border Radius** (arrotondamento degli angoli): da Sharp a Pill.',
          '**Rimuovi animazioni**, se il movimento ti distrae o il dispositivo è lento.',
        ],
      ],
      action: 'Apri Aspetto',
      keywords: ['tema', 'modalità scura', 'modalità chiara', 'colore', 'dimensione carattere', 'dimensione testo', 'animazioni', 'accessibilità', 'contrasto'],
    },
    'notification-settings': {
      title: 'Scegliere quali messaggi ricevere',
      summary: 'Tre interruttori, e alcuni messaggi che arrivano sempre.',
      blocks: [
        '**Impostazioni → Notifiche** ha un interruttore per gli accessi da un nuovo dispositivo, per ciò che altri condividono con te e per lo spazio quasi pieno.',
        'I messaggi su password, due fattori, passkey, chiave di recupero e Cassaforte arrivano sempre. Anche quelli su un amministratore che ha aperto i tuoi file. Così noti ciò che non hai fatto tu.',
        'Le e-mail arrivano solo se questo server può inviarle. Nell’app trovi i messaggi sotto la campanella.',
      ],
      action: 'Apri Notifiche',
      keywords: ['notifiche', 'e-mail', 'avvisi', 'disiscriversi', 'silenziare', 'campanella'],
    },
    // ── Risoluzione dei problemi ──
    'ask-your-administrator': {
      title: 'Chiedi aiuto al tuo amministratore',
      summary: 'Chi può aiutarti con questo server e cosa inviargli.',
      blocks: [
        'AVIkeep funziona su un server privato, senza un servizio di assistenza dietro. Chi gestisce il server, di solito la persona che ti ha dato l’account, è chi può aiutarti.',
        [
          'Alla fine di un articolo o di una soluzione guidata, scegli **Copia i dettagli tecnici**.',
          'Incollali in un messaggio al tuo amministratore e spiega cosa stavi facendo e cosa è successo invece.',
          'Aggiungi uno screenshot dell’errore, se c’è.',
        ],
        'I dettagli indicano la versione dell’app, il tuo browser e il tuo dispositivo. Non contengono mai una password, una chiave o un file. Scegli **Vedi cosa viene copiato** per leggerli prima.',
        'Non inviare password, chiavi di recupero, codici di backup o elementi della cassaforte. Nessuno ne ha bisogno per aiutarti.',
      ],
      action: 'Apri la pagina di stato',
      keywords: ['contatto', 'assistenza', 'supporto', 'segnalare un problema', 'bug', 'amministratore', 'chi gestisce questo server', 'parlare con qualcuno', 'dettagli tecnici'],
    },
    'service-status': {
      title: 'Verificare se AVIkeep funziona normalmente',
      summary: 'La pagina di stato mostra controlli in tempo reale e la cronologia della disponibilità.',
      blocks: [
        'La pagina **Stato** del Centro assistenza mostra se il database, l’archiviazione dei file e (quando è attivo) l’editor Office rispondono, e con quale rapidità.',
        [
          'Il server si controlla da solo ogni 5 minuti e conserva 90 giorni di cronologia.',
          'Un giorno grigio significa che non è stato registrato alcun controllo, per esempio mentre il server stesso era offline o si stava riavviando.',
          'Le manutenzioni programmate e gli avvisi dell’amministratore compaiono in alto.',
        ],
      ],
      action: 'Apri la pagina di stato',
      keywords: ['stato', 'non funziona', 'disservizio', 'guasto', 'lento', 'disponibilità', 'uptime', 'manutenzione', 'incidente'],
    },
    'cant-sign-in': {
      title: 'Non riesco ad accedere',
      summary: 'Password sbagliata, un codice che manca o una porta chiusa: che cosa fare in ogni caso.',
      blocks: [
        [
          '**Indirizzo e-mail o password sbagliati**: controlla errori di battitura e il blocco maiuscole. Password dimenticata? Usa **Password dimenticata?** con la tua chiave di recupero.',
          '**Un codice che non hai**: usa un codice di backup o una passkey, o scegli **Hai perso il telefono e i codici di backup?**.',
          '**Troppi tentativi**: aspetta 15 minuti, poi riprova.',
          '**Prima password scaduta**: vale 7 giorni. Chiedine una nuova all’amministratore.',
          '**Non da questa rete, o account sospeso**: solo il tuo amministratore può cambiarlo.',
        ],
      ],
      action: 'Avvia l’aiuto per l’accesso',
      keywords: ['accesso', 'non riesco ad accedere', 'bloccato', 'password sbagliata', 'sospeso', 'rete', 'vpn'],
    },
    'upload-failed': {
      title: 'Un file non si carica',
      summary: 'Che cosa dice il messaggio e che cosa aiuta.',
      blocks: [
        [
          '**Troppo grande**: un file può arrivare a 10 GB, salvo un limite diverso della tua azienda. Dividilo, o chiedi al tuo amministratore.',
          '**Qui non c’è più spazio sufficiente.**: libera spazio, o chiedine di più al tuo amministratore.',
          '**Il disco del server è pieno. Avvisa l’amministratore.**: da solo non puoi farci nulla. I tuoi file sono al sicuro.',
          '**Si ferma a metà**: lascia aperta la scheda e controlla la connessione. Riprende da solo, o avvialo di nuovo: ciò che è già arrivato non viene inviato due volte.',
        ],
      ],
      action: 'Avvia l’aiuto per il caricamento',
      keywords: ['errore', 'caricamento bloccato', 'troppo grande', 'spazio pieno', 'rete', 'riprovare'],
    },
    'page-didnt-load': {
      title: '«Questa parte di AVIkeep non si è caricata»',
      summary: 'Di solito è arrivato un aggiornamento mentre la scheda era aperta. Ricarica la pagina.',
      blocks: [
        'Quando AVIkeep viene aggiornato mentre una scheda è aperta, quella scheda non riesce più a caricare le parti che non ha ancora usato. Si ricarica da sola una volta; se il messaggio resta, scegli **Ricarica la pagina**.',
        'Lo stesso messaggio compare quando la connessione si interrompe. Riconnettiti, poi ricarica. I tuoi dati non sono toccati: un errore sullo schermo non cambia nulla di ciò che è salvato nel tuo account.',
        'Se continua a succedere, apri **Dettagli tecnici** nella schermata di errore, copiali e inviali al tuo amministratore.',
      ],
      action: 'Apri la pagina di stato',
      keywords: ['pagina di errore', 'qualcosa è andato storto', 'pagina vuota', 'non si è caricata', 'ricarica', 'crash', 'schermata bianca', 'aggiornamento'],
    },
    'vault-locked-screen': {
      title: 'Perché AVIkeep chiede di nuovo la password o il PIN',
      summary: 'È la serratura davanti a ciò che solo tu puoi leggere.',
      blocks: [
        '**Inserisci la tua password**: questo browser non ha ancora la chiave delle tue cose crittografate, per esempio dopo due settimane, in un nuovo browser, o dopo un accesso con una passkey che non può aprirle. La tua password le apre qui. Non si è perso nulla.',
        '**La Cassaforte chiede il suo PIN** ogni volta che si è bloccata: dopo un po’ di inattività, dopo l’uscita, e in ogni nuova scheda.',
        'Una passkey con l’indicazione **Senza password** ti fa accedere e apre tutto in una volta, tranne la Cassaforte.',
      ],
      action: 'Apri la Cassaforte',
      keywords: ['sbloccare', 'bloccato', 'chiede di nuovo la password', 'pin', 'chiave mancante', 'nuovo browser'],
    },
    'email-code-not-arriving': {
      title: 'Il codice via e-mail non è arrivato',
      summary: 'Guarda nello spam, aspetta un momento, poi chiedi un nuovo codice.',
      blocks: [
        [
          'Guarda nella cartella dello spam o della posta indesiderata, e nelle altre schede della tua casella.',
          'Aspetta un minuto: alcuni fornitori consegnano in ritardo.',
          'Scegli **Invia di nuovo il codice**. Vale solo il codice più recente, per 10 minuti.',
          'L’indirizzo è giusto? Se no, scegli **Annulla la modifica** e inserisci quello giusto. Il tuo vecchio indirizzo continua a funzionare finché quello nuovo non è confermato.',
          'Ancora niente? Chiedi al tuo amministratore. Se il server non può inviare e-mail, il codice è nel suo log.',
        ],
      ],
      keywords: ['nessuna e-mail', 'codice non ricevuto', 'e-mail di verifica', 'spam', 'reinvia'],
    },
  },
  guides: {
    'sign-in': {
      title: 'Non riesco ad accedere',
      summary: 'Scopri perché, e rientra nel tuo account.',
      nodes: {
        what: {
          question: 'Che cosa succede quando provi ad accedere?',
          options: [
            'Dice che l’e-mail o la password è sbagliata',
            'Chiede un codice che non ho',
            'Dice che ci sono stati troppi tentativi',
            'Dice qualcosa sulla rete, su un account sospeso o su una password scaduta',
            'Sono dentro, ma c’è scritto «Inserisci la tua password»',
          ],
        },
        password: {
          question: 'Sei sicuro che e-mail e password siano giuste?',
          hint: 'Controlla errori di battitura, blocco maiuscole e disposizione della tastiera.',
          options: [
            'Sì, ho dimenticato la password',
            'Era un errore di battitura, ora funziona',
          ],
        },
        recoveryKey: {
          question: 'Hai la tua chiave di recupero?',
          hint: 'L’hai salvata al primo accesso: su carta, in un file o in un altro gestore di password.',
          options: [
            'Sì',
            'No',
          ],
        },
        recover: {
          title: 'Imposta una nuova password con la chiave di recupero',
          body: [
            'Nella pagina di accesso scegli **Password dimenticata?** e inserisci il tuo indirizzo e-mail, la chiave di recupero e una nuova password.',
            'Non si perde nulla. Tutti i tuoi dispositivi vengono disconnessi, e la chiave di recupero continua a funzionare.',
          ],
        },
        noKey: {
          question: 'C’è un altro modo per entrare?',
          options: [
            'Una passkey',
            'Sono ancora connesso su un altro dispositivo',
            'Nessuno dei due',
          ],
        },
        passkeyIn: {
          title: 'Accedi con la passkey',
          body: [
            'Se ha l’indicazione **Senza password**, apre tutto. Crea subito una nuova chiave di recupero in **Impostazioni → Sicurezza e accesso** e usala per impostare una nuova password.',
            'Se AVIkeep chiede comunque la password, questa passkey non può aprire le tue cose crittografate. I tuoi file sono comunque aperti.',
          ],
        },
        otherDevice: {
          title: 'Prima metti al sicuro le tue cose lì',
          body: [
            'Non uscire su quel dispositivo. Esporta la tua Cassaforte con **Importa / Esporta** e scarica i documenti privati che ti servono.',
            'Poi chiedi al tuo amministratore di reimpostare la password. I tuoi file e le cartelle del team restano. Ciò che era crittografato end-to-end riparte da zero, e importi di nuovo le tue password.',
          ],
        },
        lost: {
          title: 'Chiedi al tuo amministratore di reimpostare la password',
          body: [
            'I tuoi file e le cartelle del team restano come sono.',
            'La tua Cassaforte, i documenti privati, le conversazioni con l’IA e i backup delle cartelle non si aprono senza la vecchia password o la chiave di recupero, nemmeno dall’amministratore. Cercali quindi ancora una volta. Se ne trovi uno, inseriscilo al prossimo accesso, e tutto sarà di nuovo lì.',
          ],
        },
        totp: {
          question: 'Hai ancora una di queste cose?',
          options: [
            'La mia app di autenticazione, ma i codici vengono rifiutati',
            'Un codice di backup',
            'Una passkey',
            'Niente di tutto questo',
          ],
        },
        clock: {
          title: 'Regola l’orologio del telefono',
          body: [
            'I codici dipendono dall’ora. Imposta data e ora del telefono su automatico, poi inserisci il codice più recente della voce AVIkeep.',
            'Ogni codice vale una sola volta. Se ne hai appena usato uno, aspetta il successivo.',
          ],
        },
        useBackup: {
          title: 'Accedi con un codice di backup',
          body: [
            'Inseriscilo dove la pagina di accesso chiede il codice. Ognuno vale una volta.',
            'Poi apri **Impostazioni → Sicurezza e accesso**, scegli **Usa un’altra app di autenticazione** e configura il nuovo telefono.',
          ],
        },
        usePasskey: {
          title: 'Accedi con la passkey',
          body: [
            'Scegli **Accedi con una passkey** nella pagina di accesso. Non serve alcun codice.',
          ],
        },
        noFactor: {
          title: 'Usa la tua chiave di recupero',
          body: [
            'Scegli **Hai perso il telefono e i codici di backup?** dove viene chiesto il codice. La tua password e la tua chiave di recupero insieme disattivano i due fattori, così puoi configurarli di nuovo.',
            'Neanche la chiave di recupero? Chiedi al tuo amministratore di reimpostare i due fattori.',
          ],
        },
        locked: {
          title: 'Aspetta 15 minuti',
          body: [
            'Dopo 10 tentativi sbagliati l’accesso resta chiuso per 15 minuti. Poi funziona di nuovo da solo.',
            'Se non erano tuoi, qualcuno sta indovinando. Cambia la password quando sei dentro e attiva l’autenticazione a due fattori.',
          ],
        },
        rules: {
          title: 'Chiedi al tuo amministratore',
          body: [
            'La tua azienda decide da quali reti si può entrare e chi ha un account. Collegati alla sua rete o VPN, o chiedi al tuo amministratore.',
            'Una prima password vale 7 giorni. Se la tua è scaduta, te ne danno una nuova.',
          ],
        },
        unlock: {
          title: 'Inserisci la password una volta',
          body: [
            'Questo browser non ha ancora la chiave delle tue cose crittografate. La tua password le apre, e non si è perso nulla.',
          ],
        },
        solved: {
          title: 'Bene',
          body: [
            'Con una passkey la prossima volta non dovrai scrivere nessuna password.',
          ],
          action: 'Apri la sicurezza',
        },
      },
    },
    'two-factor': {
      title: 'Problemi con l’autenticazione a due fattori',
      summary: 'Codici rifiutati, un nuovo telefono o codici di backup quasi esauriti.',
      nodes: {
        what: {
          question: 'Qual è il problema?',
          options: [
            'I codici della mia app di autenticazione vengono rifiutati',
            'Sto per cambiare telefono',
            'Ho perso il telefono',
            'Ho usato quasi tutti i miei codici di backup',
          ],
        },
        clock: {
          title: 'Correggi l’ora del telefono',
          body: [
            'I codici dipendono dall’ora. Imposta data e ora del telefono in automatico e prova il codice più recente.',
            'Assicurati di leggere la voce di AVIkeep nella tua app di autenticazione.',
          ],
        },
        newPhone: {
          title: 'Trasferisci i due fattori finché hai ancora il vecchio telefono',
          body: [
            'Apri **Impostazioni → Sicurezza e accesso** e scegli **Usa un’altra app di autenticazione**. Conferma con la password e un codice del vecchio telefono, poi scansiona il codice QR con quello nuovo.',
            'Conserva i nuovi codici di backup: quelli vecchi smettono di funzionare.',
          ],
          action: 'Apri Sicurezza e accesso',
        },
        lost: {
          question: 'Riesci ancora ad accedere con un codice di backup o una passkey?',
          options: [
            'Sì',
            'No',
          ],
        },
        secure: {
          title: 'Configura il nuovo telefono',
          body: [
            'Subito dopo l’accesso, apri **Impostazioni → Sicurezza e accesso**, scegli **Usa un’altra app di autenticazione** e scansiona il codice QR con il nuovo telefono.',
            'I codici del telefono perso smettono di funzionare. Conserva i nuovi codici di backup: anche quelli vecchi non funzionano più.',
            'Valuta di aggiungere una passkey nella stessa pagina: è un altro modo per entrare che non ha bisogno dell’app di autenticazione.',
          ],
          action: 'Apri Sicurezza e accesso',
        },
        stuck: {
          title: 'Usa la tua chiave di recupero',
          body: [
            'Dove la pagina di accesso chiede il codice, scegli **Hai perso il telefono e i codici di backup?** La tua password e la tua chiave di recupero, insieme, disattivano i due fattori, così puoi accedere e configurarli di nuovo.',
            'Non hai nemmeno la chiave di recupero? Chiedi all’amministratore di questo server di reimpostare i due fattori per te.',
          ],
        },
        codes: {
          title: 'Ottieni una nuova serie di codici di backup',
          body: [
            'Apri **Impostazioni → Sicurezza e accesso → Codici di backup** e scegli **Rigenera codici di backup**. Confermi con la password e un codice dell’app di autenticazione.',
            'I vecchi codici smettono di funzionare appena vengono creati quelli nuovi.',
          ],
          action: 'Apri Sicurezza e accesso',
        },
      },
    },
    'upload': {
      title: 'Problemi di caricamento',
      summary: 'Risolvi il caso di un file che non si carica.',
      nodes: {
        what: {
          question: 'Che cosa dice il messaggio?',
          options: [
            'Il file è troppo grande',
            'Qui non c’è più spazio sufficiente',
            'Il disco del server è pieno. Avvisa l’amministratore',
            'Non riesce, o si ferma a metà',
          ],
        },
        tooLarge: {
          title: 'Il file supera la dimensione massima',
          body: [
            'Un file può arrivare a 10 GB, salvo un limite diverso della tua azienda.',
            'Dividi un archivio molto grande in più parti, o chiedi al tuo amministratore.',
          ],
        },
        quota: {
          title: 'Libera spazio, poi riprova',
          body: [
            'Svuota il **Cestino**: ciò che contiene conta ancora, come le versioni precedenti dei file.',
            '**Lens → Pulizia** trova doppioni, file grandi e file vecchi.',
          ],
          action: 'Apri Space Lens',
        },
        diskFull: {
          title: 'Avvisa il tuo amministratore',
          body: [
            'Il server non ha più spazio per nessuno. I tuoi file sono al sicuro.',
            'Quando ci sarà di nuovo spazio, avvia ancora il caricamento.',
          ],
        },
        network: {
          question: 'Non riesce mai, con qualsiasi file?',
          options: [
            'Solo a volte, o con un file grande',
            'Mai, nemmeno con file piccoli',
          ],
        },
        retry: {
          title: 'Riprova con una connessione stabile',
          body: [
            'Tieni aperta la scheda fino alla fine, e non lasciare che il computer vada in sospensione.',
            'Poi scegli di nuovo lo stesso file, se puoi senza VPN o proxy. Un file grande riprende da dove si era fermato.',
          ],
        },
        always: {
          title: 'Il server potrebbe avere un problema',
          body: [
            'Guarda prima la pagina di stato. Se lì è tutto verde, invia i dettagli tecnici qui sotto al tuo amministratore.',
          ],
          action: 'Apri la pagina di stato',
        },
      },
    },
    'share-link': {
      title: 'Un link pubblico non funziona',
      summary: 'Per chi ha creato il link e per chi l’ha ricevuto.',
      nodes: {
        who: {
          question: 'Che cosa succede?',
          options: [
            'Qualcuno non riesce ad aprire un link che ho inviato',
            'Non riesco ad aprire un link che ho ricevuto',
            'Non riesco a creare un link',
          ],
        },
        state: {
          question: 'Che cosa c’è scritto accanto al link?',
          hint: 'Trovi i tuoi link in File, sotto Condivisi → Link pubblici.',
          options: [
            'Attivo',
            'Scaduto',
            'Esaurito',
            'In attesa di approvazione',
            'Altro, oppure non c’è',
          ],
        },
        address: {
          title: 'Invia di nuovo l’indirizzo',
          body: [
            'Scegli **Copia link** e invialo di nuovo, meglio in un semplice messaggio. Alcune app tagliano gli indirizzi lunghi o tolgono ciò che segue il #, e allora il link non si apre.',
            'La pagina chiede una password? Invia anche quella, per una via diversa dal link.',
          ],
        },
        renew: {
          title: 'Dagli più tempo, o più download',
          body: [
            'Scegli **Modifica le impostazioni del link** e imposta una data di fine più lontana o un numero maggiore di download. L’indirizzo resta lo stesso.',
          ],
          action: 'Apri i link condivisi',
        },
        pending: {
          title: 'Un amministratore deve approvarlo',
          body: [
            'La tua azienda vuole vedere i link pubblici prima che si aprano. Vieni avvisato appena è deciso.',
          ],
        },
        closed: {
          title: 'Fai ciò che dice l’elenco',
          body: [
            'Dice perché un link è chiuso: per esempio serve una password, o il suo file è nel cestino. Imposta la password o rimetti a posto il file.',
            'Un link rimosso non si può ripristinare. Creane uno nuovo.',
          ],
        },
        received: {
          title: 'Chiedi a chi l’ha inviato',
          body: [
            'Copia ancora una volta l’indirizzo intero, fino all’ultimo carattere. Spesso ne manca una parte.',
            'Se la pagina dice che il link è scaduto o esaurito, può cambiarlo solo chi l’ha creato.',
          ],
        },
        create: {
          title: 'La tua azienda decide sui link pubblici',
          body: [
            'Può disattivarli, chiedere l’approvazione di un amministratore, o richiedere una password e una data di fine. La finestra di condivisione dice che cosa vale per te.',
            'In una cartella del team, solo le persone con il ruolo **Può gestire** possono creare link.',
          ],
        },
      },
    },
    'vault-access': {
      title: 'La Cassaforte non si apre',
      summary: 'Un PIN dimenticato, troppi tentativi sbagliati, o elementi che non trovi.',
      nodes: {
        what: {
          question: 'Qual è il problema?',
          options: [
            'Ho dimenticato il PIN',
            'Troppi PIN sbagliati, o il PIN è disattivato',
            'Vuole un codice della mia app di autenticazione, e non ce l’ho',
            'Si apre, ma mancano degli elementi',
          ],
        },
        pin: {
          title: 'Reimposta il PIN',
          body: [
            'Scegli **PIN dimenticato?** e conferma con la password del tuo account, e con un codice della tua app di autenticazione se usi i due fattori.',
            'Poi scegli un nuovo PIN. I tuoi elementi restano come sono, e la Cassaforte si blocca sugli altri tuoi dispositivi.',
          ],
          action: 'Apri la Cassaforte',
        },
        cooldown: {
          title: 'Aspetta, o reimposta il PIN',
          body: [
            'Dal 5º PIN sbagliato in poi devi aspettare: prima 1 minuto, poi ogni volta il doppio. Il messaggio dice quando puoi riprovare.',
            'Dopo il 10º il PIN non funziona più. Scegli **Reimposta con la mia password** per impostarne uno nuovo. Se quei tentativi non erano tuoi, cambia anche la password del tuo account.',
          ],
        },
        code: {
          title: 'Configura di nuovo la tua app di autenticazione',
          body: [
            'La Cassaforte non accetta codici di backup. Usane uno per accedere, poi configura il nuovo telefono in **Impostazioni → Sicurezza e accesso**. Da allora i suoi codici aprono la Cassaforte.',
          ],
          action: 'Apri la sicurezza',
        },
        missing: {
          title: 'Guarda in tutte le cartelle',
          body: [
            'Scegli **Tutte le cartelle**, svuota il campo di ricerca e togli i filtri.',
            'Gli elementi eliminati non si possono ripristinare. Se in passato hai esportato la Cassaforte, puoi importare quel file.',
            'È la Cassaforte stessa ad avvisare che manca qualcosa o che qualcosa è stato modificato? Allora non accettarlo prima di sapere perché.',
          ],
        },
      },
    },
  },
}

export default it
