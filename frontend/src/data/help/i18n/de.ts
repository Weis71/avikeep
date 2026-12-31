// ─── Help Center in German ───────────────────────────────────────────────────
// Text only, laid over the English articles and guides (see ../locale.ts): one
// entry per English article and guide, block by block and node by node, with
// the same numbers, limits and steps. Labels in **bold** are what this
// language's UI shows; screens that are still English-only keep the English
// label. `npm test` (tests/help-translations.test.ts) checks the shape.

import type { HelpTranslation } from '../locale'

const de: HelpTranslation = {
  articles: {
    // ── Erste Schritte ──
    'tour-of-avikeep': {
      title: 'Ein kurzer Rundgang durch AVIkeep',
      summary: 'Wofür die einzelnen Teile von AVIkeep da sind und wo du sie findest.',
      blocks: [
        'AVIkeep läuft auf dem eigenen Server deiner Firma. Seine Teile stehen in der Leiste links, auf dem Telefon unten am Bildschirm.',
        [
          '**Dateien**: deine eigenen Dateien, deine Teamordner und was andere mit dir teilen.',
          '**Workspace**: private Dokumente, Tabellen und Präsentationen, Ende-zu-Ende verschlüsselt.',
          '**Tresor**: deine Passwörter, Notizen und Einmalcodes und die vertraulichen Bereiche, in denen du Mitglied bist.',
          '**Lens**: was deinen Speicher füllt und was wegkann.',
          '**KI**: ein Assistent, der mit deinen Dateien und Dokumenten arbeiten kann, wenn du es erlaubst.',
          '**Backup**: verschlüsselte Backups von Ordnern auf deinem Computer.',
        ],
        'Dein Bild oben öffnet ein Menü mit **Einstellungen** und **Hilfe**. Wer sich um den Server kümmert, findet dort auch **Verwaltung**.',
      ],
      action: 'Zu den Dateien',
      keywords: ['Überblick', 'Einstieg', 'Start', 'neu', 'Produkte', 'Navigation', 'Menü'],
    },
    'first-steps': {
      title: 'Womit du anfängst',
      summary: 'Ein paar Minuten, damit du nie den Zugang verlierst.',
      blocks: [
        [
          'Wähle bei der ersten Anmeldung dein eigenes Passwort. Niemand sonst sollte es kennen, auch nicht der Administrator, der dein Konto angelegt hat.',
          'Bewahre deinen Wiederherstellungsschlüssel auf Papier oder in einem anderen Passwortmanager auf. Wenn du dein Passwort vergisst, öffnet nur dieser Schlüssel deinen Tresor und deine privaten Dokumente.',
          'Schalte unter **Einstellungen → Sicherheit & Authentifizierung** die Zwei-Faktor-Authentifizierung ein und bewahre die 10 Backup-Codes sicher auf.',
          'Füge auf derselben Seite einen Passkey hinzu. Dann meldest du dich mit Fingerabdruck, Gesicht oder der PIN deines Geräts an.',
          'Wähle unter **Einstellungen → Sprache** und **Einstellungen → Region & Zeit** deine Sprache und wie Daten geschrieben werden.',
          'Öffne einmal den **Tresor** und lege eine PIN fest. Er ist der Ort für alles, was nur du oder wenige Menschen lesen dürfen.',
        ],
      ],
      action: 'Sicherheitseinstellungen öffnen',
      keywords: ['Checkliste', 'Einrichtung', 'absichern', 'erste Schritte', 'anfangen', 'erste Anmeldung', 'neues Konto'],
    },
    // ── Konto ──
    'update-your-profile': {
      title: 'Name, Bild oder E-Mail-Adresse ändern',
      summary: 'Alles davon steht in deinem Profil.',
      blocks: [
        [
          'Öffne **Einstellungen → Kontoprofil**.',
          'Berichtige deinen **Vollständiger Name** und speichere.',
          'Wähle **Foto hochladen** für ein Bild oder **Profilbild entfernen**, um zu deinen Initialen zurückzukehren.',
          'Für eine neue E-Mail-Adresse wähle **Adresse ändern**. Du bestätigst sie mit einem Code.',
        ],
        'Die Seite zeigt auch deine Rolle, deine Konto-ID und was zuletzt mit deinem Konto geschehen ist.',
      ],
      action: 'Kontoprofil öffnen',
      keywords: ['Avatar', 'Bild', 'Foto', 'Name', 'umbenennen', 'Profil', 'E-Mail-Adresse ändern'],
    },
    'change-your-password': {
      title: 'Passwort ändern',
      summary: 'Ein neues festlegen, während du angemeldet bist.',
      blocks: [
        [
          'Öffne **Einstellungen → Sicherheit & Authentifizierung** und suche **Passwort ändern**.',
          'Gib dein jetziges Passwort ein, einen Code aus deiner Authenticator-App, wenn die Zwei-Faktor-Authentifizierung an ist, und das neue Passwort.',
          'Wähle **Passwort aktualisieren**. Deine anderen Geräte werden abgemeldet. Alles Gespeicherte und dein Wiederherstellungsschlüssel bleiben, wie sie sind.',
        ],
        'Ein Passwort braucht mindestens 12 Zeichen und muss schwer zu erraten sein. Vier oder fünf Wörter, die nichts miteinander zu tun haben, sind besser als ein kurzes mit Sonderzeichen.',
        'Du hast das jetzige vergessen? Nutze **Passwort vergessen?** auf der Anmeldeseite, mit deinem Wiederherstellungsschlüssel.',
      ],
      action: 'Sicherheit öffnen',
      keywords: ['Passwort ändern', 'neues Passwort', 'sicheres Passwort', 'Regeln'],
    },
    'forgot-password': {
      title: 'Ich habe mein Passwort vergessen',
      summary: 'Lege mit deinem Wiederherstellungsschlüssel ein neues fest. Nichts geht verloren.',
      blocks: [
        [
          'Wähle auf der Anmeldeseite **Passwort vergessen?**.',
          'Gib deine E-Mail-Adresse, deinen Wiederherstellungsschlüssel und ein neues Passwort ein.',
          'Melde dich mit dem neuen Passwort an.',
        ],
        'Deine Dateien, dein Tresor und deine Dokumente bleiben, wie sie sind. Alle deine Geräte werden abgemeldet. Der Wiederherstellungsschlüssel gilt weiter: Lege ihn zurück an seinen sicheren Platz. Die Zwei-Faktor-Authentifizierung bleibt an.',
        'Du hast beides nicht? Auch ein Passkey mit dem Hinweis **Ohne Passwort** hilft: Melde dich damit an und erstelle sofort unter **Einstellungen → Sicherheit & Authentifizierung** einen neuen Wiederherstellungsschlüssel.',
        'Ohne Passwort, Wiederherstellungsschlüssel oder so einen Passkey bitte einen Administrator, dein Passwort zurückzusetzen. Deine Dateien und Teamordner sind dann noch da. Aber deinen Tresor, deine privaten Dokumente, deine KI-Gespräche und deine Ordner-Backups kann niemand mehr öffnen, und du fängst damit leer an.',
      ],
      action: 'Hilfe beim Anmelden',
      keywords: ['vergessen', 'Passwort verloren', 'zurücksetzen', 'wiederherstellen', 'ausgesperrt', 'Passwort vom Administrator zurückgesetzt'],
    },
    'verify-your-email': {
      title: 'Eine neue E-Mail-Adresse verwenden',
      summary: 'Die neue Adresse gilt, sobald du den dorthin geschickten Code eingegeben hast.',
      blocks: [
        [
          'Öffne **Einstellungen → Kontoprofil**, wähle **Adresse ändern** und gib die neue Adresse ein.',
          'Gib auf derselben Seite den 6-stelligen Code ein, der dorthin geschickt wurde.',
        ],
        'Bis dahin ändert sich nichts: Du meldest dich mit der alten Adresse an. Ein Code gilt 10 Minuten, und **Code erneut senden** schickt einen neuen. Eine Änderung, die niemand bestätigt, endet nach 24 Stunden von selbst.',
        'Kann dieser Server keine E-Mails verschicken, steht der Code nur in seinem Protokoll. Frage den Administrator danach. Ein Administrator kann deine Adresse auch für dich ändern.',
      ],
      action: 'Kontoprofil öffnen',
      keywords: ['Bestätigung', 'bestätigen', 'Code', 'E-Mail bestätigen', 'E-Mail ändern', 'neue E-Mail'],
    },
    'download-your-data': {
      title: 'Sehen, was über dich gespeichert ist, oder gehen',
      summary: 'Lade herunter, was der Server über dich weiß, und was beim Schließen deines Kontos geschieht.',
      blocks: [
        '**Einstellungen → Daten & Datenschutz → Meine Daten herunterladen** speichert eine Datei mit deinem Konto, deinen Anmeldungen und Sitzungen, deinem Speicher und der Zahl der Einträge in deinem Tresor. Dateien und Geheimnisse sind nicht darin: Dateien lädst du unter **Dateien** herunter, deine Passwörter mit **Importieren / Exportieren** im Tresor.',
        'Du kannst dein Konto nicht selbst löschen, denn es gehört deiner Firma. Bitte einen Administrator darum. Er entscheidet, ob deine Dateien gelöscht werden oder als Teamordner bleiben. Dein Tresor, deine privaten Dokumente, deine KI-Gespräche und deine Ordner-Backups werden immer mit dem Konto gelöscht. Speichere vorher, was du noch brauchst.',
      ],
      action: 'Daten & Datenschutz öffnen',
      keywords: ['exportieren', 'DSGVO', 'Datenkopie', 'Konto löschen', 'Konto schließen', 'Firma verlassen'],
    },
    'login-history': {
      title: 'Sehen, wo dein Konto verwendet wurde',
      summary: 'Prüfe die letzten Anmeldungen und Zugriffe, um alles zu erkennen, was dir unbekannt vorkommt.',
      blocks: [
        '**Einstellungen → Daten & Datenschutz → Anmelde- & Zugriffsverlauf** listet die Anmeldungen und Zugriffe auf dein Konto auf, jeweils mit dem Zeitpunkt der letzten Aktivität.',
        'Wenn dir etwas seltsam vorkommt: Ändere dein Passwort, melde unbekannte Sitzungen unter **Einstellungen → Sicherheit & Authentifizierung → Aktive Sitzungen** ab und aktiviere die Zwei-Faktor-Authentifizierung.',
      ],
      action: 'Daten & Datenschutz öffnen',
      keywords: ['verlauf', 'aktivität', 'anmeldungen', 'zugriffsprotokoll', 'geräte', 'verdächtig'],
    },
    // ── Sicherheit & Anmeldung ──
    'how-encryption-works': {
      title: 'Zwei Arten von Speicher und wer was lesen kann',
      summary: 'Gewöhnliche Dateien kann deine Firma verwalten. Vertrauliches öffnet niemand ohne Schlüssel.',
      blocks: [
        [
          '**Dateien und Teamordner** sind auf den Festplatten des Servers verschlüsselt, mit Schlüsseln, die der Server hat. So kann deine Firma sie verwalten, zurückholen und sichern. Ein Administrator kann sie öffnen, aber nur mit Begründung, für begrenzte Zeit, und es wird aufgezeichnet.',
          '**Der Tresor, vertrauliche Bereiche, Workspace-Dokumente, KI-Gespräche und Ordner-Backups** werden in deinem Browser verschlossen, bevor sie gesendet werden (Ende-zu-Ende verschlüsselt). Der Server bewahrt sie auf, kann sie aber nicht lesen, und ein Administrator auch nicht.',
        ],
        'Was nur du oder wenige Menschen lesen dürfen, etwa Gehälter, Verträge oder Personalakten, gehört in den Tresor oder in einen vertraulichen Bereich.',
        'Verlierst du dein Passwort, deinen Wiederherstellungsschlüssel und jeden Passkey mit dem Hinweis **Ohne Passwort**, kann niemand mehr öffnen, was Ende-zu-Ende verschlüsselt ist. Es gibt keine Hintertür, auch nicht für den Administrator.',
        'Eine Grenze bleibt: Der Server liefert auch diese App aus. Wer den Server beherrscht, könnte die App verändern. Nutze also nur einen Server von Menschen, denen du vertraust.',
      ],
      action: 'Ansehen, was Administratoren sehen können',
      keywords: ['Verschlüsselung', 'Ende-zu-Ende', 'Datenschutz', 'sicher', 'Schlüssel', 'wer kann meine Dateien sehen'],
    },
    'turn-on-two-factor': {
      title: 'Zwei-Faktor-Authentifizierung aktivieren',
      summary: 'Verlange bei der Anmeldung zusätzlich zu deinem Passwort einen Code von deinem Smartphone.',
      blocks: [
        [
          'Öffne **Einstellungen → Sicherheit & Authentifizierung**.',
          'Wähle unter **Zwei-Faktor-Authentifizierung** die Option **2FA einrichten**. Vielleicht fragt AVIkeep noch einmal nach deinem Passwort.',
          'Scanne den QR-Code mit einer Authenticator-App oder gib den geheimen Schlüssel dort ein.',
          'Gib zum Abschluss den 6-stelligen Code ein, den die App anzeigt.',
          'Bewahre deine 10 Backup-Codes an einem sicheren Ort auf, getrennt von deinem Smartphone.',
        ],
        'Um sie später auszuschalten, bestätigst du mit deinem Passwort und einem Code aus der App oder einem Backup-Code. Bei einem neuen Smartphone wähle stattdessen **Andere Authenticator-App verwenden**.',
      ],
      action: 'Sicherheit & Authentifizierung öffnen',
      keywords: ['2fa', 'zwei-faktor', 'zwei faktor', 'mfa', 'authenticator', 'totp', 'google authenticator', 'otp', 'code', 'zweistufige anmeldung', 'einrichten', 'einschalten', '2FA einrichten'],
    },
    'backup-codes': {
      title: 'Backup-Codes verwenden und erneuern',
      summary: 'Einmalcodes, mit denen du dich anmelden kannst, wenn deine Authenticator-App nicht verfügbar ist.',
      blocks: [
        'Wenn du die Zwei-Faktor-Authentifizierung aktivierst, bekommst du 10 Backup-Codes. Jeder funktioniert einmal, anstelle eines Codes aus deiner App.',
        '**Einstellungen → Sicherheit & Authentifizierung → Backup-Codes** zeigt, wie viele du noch hast. Wähle **Backup-Codes neu generieren**, um einen neuen Satz zu bekommen: Du bestätigst mit deinem Passwort und einem Code, und die alten Codes funktionieren sofort nicht mehr.',
      ],
      action: 'Sicherheit & Authentifizierung öffnen',
      keywords: ['backup-codes', 'wiederherstellungscodes', 'handy verloren', 'smartphone verloren', '2fa-codes', 'einmalcode'],
    },
    'lost-two-factor-device': {
      title: 'Ich habe das Telefon mit meiner Authenticator-App verloren',
      summary: 'Komm mit einem Backup-Code, einem Passkey oder deinem Wiederherstellungsschlüssel wieder hinein und richte dein neues Telefon ein.',
      blocks: [
        [
          'Gib auf der Anmeldeseite statt des Codes aus der App einen Backup-Code ein. Jeder gilt einmal. Oder melde dich mit einem Passkey an.',
          'Kein Backup-Code und kein Passkey? Wähle auf der Anmeldeseite **Handy und Backup-Codes verloren?**. Dein Passwort und dein Wiederherstellungsschlüssel zusammen schalten die Zwei-Faktor-Authentifizierung aus und entfernen deine Passkeys.',
          'Öffne nach dem Anmelden **Einstellungen → Sicherheit & Authentifizierung** und richte sie auf dem neuen Telefon ein, mit **Andere Authenticator-App verwenden**, falls sie noch an ist. Die Codes des alten Telefons gelten dann nicht mehr.',
        ],
        'Der Wiederherstellungsschlüssel ersetzt ein verlorenes Ding, nicht zwei. Hast du ihn nicht oder gerade für ein vergessenes Passwort benutzt, bitte einen Administrator, die Zwei-Faktor-Authentifizierung zurückzusetzen. Das öffnet nichts, was Ende-zu-Ende verschlüsselt ist.',
      ],
      action: 'Schritt für Schritt helfen lassen',
      keywords: ['Telefon verloren', 'neues Telefon', 'Telefon gestohlen', 'kein Code', 'zurücksetzen'],
    },
    'passkeys': {
      title: 'Mit einem Passkey anmelden',
      summary: 'Fingerabdruck, Gesicht oder ein Sicherheitsschlüssel statt eines Passworts.',
      blocks: [
        [
          'Öffne **Einstellungen → Sicherheit & Authentifizierung → Passkeys** und wähle **Passkey hinzufügen**.',
          'Bestätige mit deinem Passwort, falls danach gefragt wird, und folge dann den Hinweisen deines Geräts.',
          'Wähle beim nächsten Mal auf der Anmeldeseite **Mit einem Passkey anmelden**. Du brauchst weder E-Mail-Adresse noch Code.',
        ],
        'Du kannst bis zu 10 Passkeys haben, zum Beispiel einen pro Gerät. Ein Passkey mit dem Hinweis **Ohne Passwort** öffnet auch deine privaten Dokumente, ohne dein Passwort.',
        'Entferne einen Passkey, wenn du ein Gerät weggibst. Damit geöffnete Sitzungen enden sofort.',
      ],
      action: 'Sicherheit öffnen',
      keywords: ['Passkey', 'Fingerabdruck', 'Gesicht', 'Sicherheitsschlüssel', 'ohne Passwort', 'Windows Hello', 'Passkey einrichten'],
    },
    'recovery-key': {
      title: 'Dein Wiederherstellungsschlüssel',
      summary: 'Er öffnet deinen Tresor und deine privaten Dokumente, wenn du dein Passwort vergisst.',
      blocks: [
        [
          'Er entsteht bei der ersten Anmeldung in deinem Browser. Der Server sieht ihn nie, deshalb kann ihn dir niemand noch einmal schicken.',
          'Bewahre ihn auf Papier oder in einem anderen Passwortmanager auf, getrennt von deinem Passwort.',
          'Er ersetzt ein einziges verlorenes Ding: ein vergessenes Passwort oder, zusammen mit deinem Passwort, ein verlorenes Telefon. Danach gilt er weiter.',
        ],
        'Verloren, aber du kennst dein Passwort noch? Wähle **Neuen Wiederherstellungsschlüssel erstellen** unter **Einstellungen → Sicherheit & Authentifizierung**. Der alte Schlüssel gilt, bis du den neuen gesichert hast.',
      ],
      action: 'Sicherheit öffnen',
      keywords: ['Wiederherstellungsschlüssel', 'Schlüssel verloren', 'neuer Schlüssel', 'Ersatzschlüssel'],
    },
    'active-sessions': {
      title: 'Andere Geräte abmelden',
      summary: 'Sieh, wo du angemeldet bist, und beende, was du nicht erkennst.',
      blocks: [
        '**Einstellungen → Sicherheit & Authentifizierung → Aktive Sitzungen** zeigt die Geräte, die an deinem Konto angemeldet sind, und wo sie sind, falls der Server das weiß.',
        'Beende eine Sitzung mit **Sitzung widerrufen** oder alle anderen auf einmal mit **Überall sonst abmelden**. Hast du eine nicht erkannt, ändere auch dein Passwort.',
      ],
      action: 'Sicherheit öffnen',
      keywords: ['Sitzungen', 'Geräte', 'überall abmelden', 'widerrufen', 'Laptop verloren'],
    },
    'suspicious-sign-in': {
      title: 'Falsche Passwörter und gesperrte Anmeldung',
      summary: 'Was nach Fehlversuchen geschieht und was du tust, wenn sie nicht von dir waren.',
      blocks: [
        [
          'Nach 5 falschen Versuchen in Folge bekommst du eine E-Mail, wenn dieser Server welche verschicken kann.',
          'Nach 10 ist die Anmeldung 15 Minuten lang geschlossen.',
          'Wo du dich kürzlich angemeldet hast, können dich Fehlversuche anderer nicht aussperren.',
        ],
        'Die Versuche waren nicht von dir? Dann kennt jemand deine E-Mail-Adresse und rät. Ändere dein Passwort, melde die anderen Geräte ab und schalte die Zwei-Faktor-Authentifizierung ein.',
      ],
      action: 'Sicherheit öffnen',
      keywords: ['gesperrt', 'zu viele Versuche', 'Warn-E-Mail', 'gehackt', 'Brute Force', 'verdächtig'],
    },
    'stay-safe-from-phishing': {
      title: 'Betrug und gefälschte Nachrichten erkennen',
      summary: 'Was niemand wissen muss, um dir zu helfen.',
      blocks: [
        'Niemand braucht dein Passwort, deinen Wiederherstellungsschlüssel, deine Backup-Codes, Zwei-Faktor-Codes oder deine Tresor-PIN, um dir zu helfen: nicht der Administrator dieses Servers und auch niemand, der angeblich an AVIkeep arbeitet. Gib sie nie weiter.',
        [
          'Melde dich nur unter der AVIkeep-Adresse an, die du sonst auch verwendest. Prüfe sie, bevor du dein Passwort eintippst.',
          'Sei misstrauisch bei Nachrichten, die dich zu schnellem Handeln drängen.',
          'Unsicher, ob eine Nachricht echt ist? Frag den Administrator dieses Servers persönlich oder am Telefon, nicht als Antwort auf die Nachricht.',
        ],
      ],
      action: 'Sicherheit & Authentifizierung öffnen',
      keywords: ['phishing', 'betrug', 'abzocke', 'gefälschte e-mail', 'identitätsdiebstahl', 'social engineering'],
    },
    'what-administrators-can-see': {
      title: 'Was Administratoren sehen können und was nicht',
      summary: 'Was die Menschen lesen können, die sich um diesen Server kümmern, und was ihnen verschlossen bleibt.',
      blocks: [
        'Für sie verschlossen:',
        [
          'Dein Tresor und die Namen dessen, was darin ist.',
          'Vertrauliche Bereiche, in denen sie nicht Mitglied sind: Namen, Dateien und Notizen.',
          'Deine privaten Workspace-Dokumente, deine KI-Gespräche und die Backups deiner Ordner.',
          'Dein Passwort, deine PIN und dein Wiederherstellungsschlüssel. Sie verlassen deinen Browser nie.',
        ],
        'Für sie offen:',
        [
          'Dateien und Teamordner, wenn sie sie mit einer Begründung geöffnet haben. Sind es deine eigenen, erfährst du sofort, wer es war und warum. Für persönliche Dateien kann deine Firma das auch abschalten.',
          'Das Audit-Protokoll: wer sich von wo angemeldet hat und wer was hochgeladen, geöffnet, geteilt oder gelöscht hat.',
          'Dein Name, deine Adresse, deine Rolle und deine Gruppen, wie viel Speicher du nutzt und wie viele vertrauliche Bereiche es gibt.',
          'Dokumente, die du im Office-Editor öffnest: Die kann der Server selbst lesen.',
        ],
        'Ein Administrator kann dein Passwort zurücksetzen und sich dann als du anmelden. Du merkst es: Du bekommst eine Nachricht, dein eigenes Passwort gilt nicht mehr, und es steht im Audit-Protokoll. Was Ende-zu-Ende verschlüsselt ist, bleibt auch dann verschlossen.',
      ],
      keywords: ['Datenschutz', 'Administrator', 'Zugriff', 'kann der Admin meine Dateien sehen', 'Dateinamen', 'Vertrauen', 'ausspionieren'],
    },
    // ── Dateien ──
    'upload-files': {
      title: 'Dateien und Ordner hochladen',
      summary: 'Zieh sie auf die Seite oder nutze den Knopf zum Hochladen.',
      blocks: [
        [
          'Öffne **Dateien** und geh in den Ordner, in den sie gehören.',
          'Zieh Dateien oder Ordner auf die Seite, oder wähle **Hochladen** und dann **Dateien hochladen** oder **Ordner hochladen**.',
          'Gibt es einen Namen schon, wähle **Beide behalten**, **Ersetzen** oder **Überspringen**. Bei **Ersetzen** bleibt die alte Datei als frühere Version erhalten.',
        ],
        'Bricht die Verbindung ab, geht es an der gleichen Stelle weiter. Eine Datei darf bis zu 10 GB groß sein, wenn deine Firma nichts anderes festgelegt hat.',
        'Gehälter, Verträge und anderes Vertrauliches gehören in einen vertraulichen Bereich im **Tresor**, nicht hierher.',
      ],
      action: 'Zu den Dateien',
      keywords: ['hochladen', 'Dateien hinzufügen', 'ziehen und ablegen', 'Ordner', 'große Datei', 'fortsetzen'],
    },
    'organize-files': {
      title: 'Ordnung in deinen Dateien',
      summary: 'Ordner, Verschieben, Kopieren, Umbenennen und Favoriten.',
      blocks: [
        [
          '**Neuer Ordner** legt dort einen Ordner an, wo du gerade bist.',
          'Im Menü einer Datei oder eines Ordners stehen **Verschieben nach**, **Kopieren nach** und **Umbenennen**. Für mehrere auf einmal wähle sie vorher aus.',
          '**Markieren** legt etwas unter **Favoriten** ab, damit du es schnell findest.',
        ],
        'Verschiebst du etwas an einen anderen Ort, etwa aus deinen eigenen Dateien in einen Teamordner, enden seine Freigaben und öffentlichen Links. Ab dann haben die Personen des neuen Ortes Zugriff.',
      ],
      action: 'Zu den Dateien',
      keywords: ['verschieben', 'kopieren', 'umbenennen', 'Ordner', 'Favorit', 'ordnen', 'mehrere auswählen'],
    },
    'find-files': {
      title: 'Eine Datei finden',
      summary: 'Suche nach dem Namen oder sieh dir eine einzige Art von Dateien an.',
      blocks: [
        'Gib oben im Suchfeld einen Teil des Namens ein. Gesucht wird in deinen eigenen Dateien, deinen Teamordnern und in dem, was mit dir geteilt ist.',
        'Links kannst du auch alle Dokumente, Bilder, Videos oder Audiodateien auflisten. Unter **Favoriten** steht, was du markiert hast.',
        'Gesucht wird nur in den Namen, nicht im Inhalt der Dateien.',
      ],
      action: 'Zu den Dateien',
      keywords: ['suchen', 'finden', 'filtern', 'Art', 'Dokumente', 'Fotos', 'Videos', 'verlorene Datei'],
    },
    'preview-and-download': {
      title: 'Eine Datei ansehen oder herunterladen',
      summary: 'Öffne sie hier oder speichere sie auf deinem Computer.',
      blocks: [
        'Klicke auf eine Datei, um sie anzusehen. Bilder, Videos, Ton, PDF- und Textdateien öffnen sich hier, andere kannst du herunterladen.',
        '**Herunterladen** im Menü einer Datei oder eines Ordners speichert sie auf deinem Computer. Ein Ordner oder mehrere ausgewählte Dateien kommen als eine ZIP-Datei.',
        '**Details** zeigt Größe, Ort, wer zuletzt etwas geändert hat, frühere Versionen und was mit der Datei geschehen ist.',
      ],
      action: 'Zu den Dateien',
      keywords: ['Vorschau', 'öffnen', 'ansehen', 'herunterladen', 'speichern', 'ZIP', 'Details', 'Video', 'PDF'],
    },
    'delete-and-restore': {
      title: 'Dateien löschen und zurückholen',
      summary: 'Gelöschte Dateien warten im Papierkorb, bevor sie endgültig weg sind.',
      blocks: [
        '**In den Papierkorb** legt eine Datei oder einen Ordner in den **Papierkorb**. Dort kann sie niemand öffnen, und ihre öffentlichen Links gehen nicht mehr.',
        'Zum Zurückholen öffne den Papierkorb und wähle **Wiederherstellen**. Alles kommt an seinen Platz zurück, mit Freigaben und Links.',
        'Im Papierkorb bleibt etwas 30 Tage, wenn deine Firma nichts anderes gewählt hat, und belegt so lange Speicher. **Endgültig löschen** gibt den Platz sofort frei.',
        'Endgültig Gelöschtes lässt sich hier nicht zurückholen. Höchstens eine Sicherung des ganzen Servers enthält es noch.',
        'Ein Teamordner hat einen eigenen Papierkorb. Wähle ihn oben unter **Papierkorb von** aus.',
      ],
      action: 'Papierkorb öffnen',
      keywords: ['löschen', 'Papierkorb', 'wiederherstellen', 'zurückholen', 'Papierkorb leeren', 'aus Versehen gelöscht'],
    },
    'import-from-another-cloud': {
      title: 'Dateien aus einer anderen Cloud mitbringen',
      summary: 'Importiere einen ganzen Ordner oder eine ZIP-Datei mit allem, was darin ist.',
      blocks: [
        [
          'Lade deine Dateien von Google Drive, Dropbox oder einem anderen Dienst herunter, oder nimm den Ordner, den dieser Dienst auf deinem Computer führt.',
          'Geh in den Ordner, in den sie gehören, und wähle **Importieren**.',
          'Wähle **Ein Ordner** oder **Eine ZIP-Datei**, sieh dir an, was gefunden wurde, und wähle **Import starten**.',
        ],
        'Die Ordner darin bleiben, wie sie sind. Am Ende nennt ein Bericht jede Datei, die nicht importiert werden konnte, und den Grund. Am alten Ort wird nichts gelöscht.',
      ],
      action: 'Zu den Dateien',
      keywords: ['Google Drive', 'Dropbox', 'OneDrive', 'MEGA', 'Nextcloud', 'umziehen', 'importieren', 'ZIP'],
    },
    'file-versions': {
      title: 'Zu einer früheren Version einer Datei zurück',
      summary: 'Wird eine Datei ersetzt, bleibt die vorige erhalten.',
      blocks: [
        [
          'Öffne das Menü der Datei und wähle **Details**, dann **Versionen**.',
          'Lade eine frühere Version herunter oder hole sie zurück. Die jetzige wird dann selbst zu einer früheren Version.',
        ],
        'Üblicherweise bleiben die letzten 10 Versionen erhalten, deine Firma kann eine andere Zahl festlegen. Sie zählen zum Speicher, und du kannst einzelne endgültig löschen.',
      ],
      action: 'Zu den Dateien',
      keywords: ['Version', 'frühere Version', 'alte Version', 'Verlauf', 'überschrieben', 'ersetzt', 'rückgängig'],
    },
    'team-folders': {
      title: 'Teamordner',
      summary: 'Ordner, die der Firma gehören und nicht einer einzelnen Person.',
      blocks: [
        'Deine findest du links unter **Teamordner**. Ihr Inhalt bleibt, wenn jemand geht, und sie haben eine eigene Speichergrenze.',
        [
          '**Darf ansehen**: öffnen und herunterladen.',
          '**Darf ändern**: auch hochladen, ändern und in den Papierkorb legen.',
          '**Darf verwalten**: auch Zugriff geben, öffentliche Links erstellen und endgültig löschen.',
        ],
        'Einen neuen Teamordner legt ein Administrator an und benennt auch die Verwalter. Die entscheiden dann mit **Teilen**, wer hineinkommt.',
        'Administratoren können Teamordner mit einer Begründung öffnen. Für Gehälter und anderes Vertrauliches nimm einen vertraulichen Bereich im **Tresor**.',
      ],
      action: 'Zu den Dateien',
      keywords: ['Team', 'gemeinsamer Ordner', 'Gruppenordner', 'Abteilung', 'Firmenordner', 'Rollen', 'Rechte'],
    },
    // ── Teilen ──
    'share-a-secure-link': {
      title: 'Einen öffentlichen Link nach außen schicken',
      summary: 'Wer den Link hat, kann die Datei oder den Ordner öffnen, ohne Konto.',
      blocks: [
        [
          'Öffne das Menü der Datei oder des Ordners und wähle **Teilen**, dann **Öffentliche Links**.',
          'Wähle **Neuer Link**. Du kannst ein Passwort, ein Enddatum und eine Zahl von Downloads festlegen oder nur das Ansehen erlauben.',
          'Wähle **Link erstellen**, kopiere die Adresse und schicke sie los.',
        ],
        'Ein Link gilt für jeden, an den er weitergegeben wird. Setze ein Passwort und ein Enddatum, und schicke das Passwort auf einem anderen Weg als den Link.',
        'Deine Firma kann ein Passwort oder ein Enddatum verlangen, erst die Zustimmung eines Administrators einholen oder öffentliche Links abschalten. Mit Kollegen teilst du besser direkt.',
      ],
      action: 'Zu den Dateien',
      keywords: ['öffentlicher Link', 'Link teilen', 'extern', 'Datei schicken', 'Passwort', 'Ablauf', 'Kunde', 'Gast'],
    },
    'manage-shared-links': {
      title: 'Öffentliche Links ansehen, ändern oder entfernen',
      summary: 'Alle Links, die du erstellt hast, stehen in einer Liste.',
      blocks: [
        'Öffne **Geteilt → Öffentliche Links** in den Dateien. Dort kannst du die Adresse eines Links jederzeit noch einmal kopieren.',
        [
          '**Einstellungen des Links ändern**: anderes Passwort, Enddatum oder andere Zahl von Downloads.',
          '**Wer den Link benutzt hat**: wann er geöffnet und was heruntergeladen wurde.',
          '**Link entfernen**: Er geht sofort nicht mehr und lässt sich nicht zurückholen.',
        ],
        'Administratoren sehen, welche Links es gibt, und können sie entfernen.',
      ],
      action: 'Geteilte Links öffnen',
      keywords: ['widerrufen', 'Link löschen', 'nicht mehr teilen', 'Statistik', 'Downloads', 'Ablauf ändern'],
    },
    'share-link-not-working': {
      title: 'Ein öffentlicher Link öffnet sich nicht',
      summary: 'Was die Seite sagt und was du tun kannst.',
      blocks: [
        [
          '**Dieser Link ist abgelaufen**: Sein Enddatum ist vorbei.',
          '**Dieser Link ist aufgebraucht**: Alle erlaubten Downloads sind verbraucht.',
          '**Dieser Link ist noch nicht offen**: Ein Administrator muss ihn noch freigeben.',
          '**Dieser Link funktioniert nicht**: Ein Teil der Adresse fehlt, der Link wurde entfernt, oder die Datei liegt im Papierkorb.',
        ],
        'Du hast den Link bekommen? Bitte die Person, die ihn geschickt hat, um einen neuen. Du hast ihn erstellt? Suche ihn unter **Geteilt → Öffentliche Links** und ändere Enddatum oder Zahl der Downloads, oder erstelle einen neuen.',
      ],
      action: 'Schritt für Schritt helfen lassen',
      keywords: ['Link kaputt', 'abgelaufen', 'nicht gefunden', 'ungültiger Link', 'Link-Passwort'],
    },
    'share-with-colleagues': {
      title: 'Mit Kollegen teilen',
      summary: 'Gib einer Person, einer Gruppe oder der ganzen Firma Zugriff auf eine Datei oder einen Ordner.',
      blocks: [
        [
          'Öffne das Menü der Datei oder des Ordners und wähle **Teilen**, dann **Personen**.',
          'Suche Personen oder Gruppen unter **Personen oder Gruppen hinzufügen**.',
          'Wähle, was sie tun dürfen: **Darf ansehen**, **Darf ändern** oder **Darf verwalten**.',
        ],
        'Sie bekommen eine Nachricht und finden es unter **Geteilt**. Was du selbst teilst, steht dort unter **Von mir**. Im selben Fenster kannst du den Zugriff jederzeit ändern oder wegnehmen.',
        'Wer Zugriff auf einen Ordner hat, hat ihn auch auf alles darin, auch auf das, was später dazukommt.',
      ],
      action: 'Zu den Dateien',
      keywords: ['teilen', 'Kollegen', 'Zugriff', 'Berechtigung', 'Gruppe', 'Zugriff geben', 'nicht mehr teilen'],
    },
    // ── Speicher ──
    'storage-quota': {
      title: 'Was zu deinem Speicher zählt',
      summary: 'Der Balken links zeigt, wie viel von deinem Speicher belegt ist.',
      blocks: [
        [
          'Deine Dateien, auch die im Papierkorb, und ihre früheren Versionen.',
          'Die Backups von Ordnern auf deinem Computer.',
          'Deine Workspace-Dokumente und deine KI-Gespräche.',
        ],
        'Nicht gezählt werden dein Tresor, was andere mit dir teilen, und Teamordner. Teamordner und vertrauliche Bereiche haben eigene Grenzen.',
        'Ist er voll, geht kein Hochladen mehr, bis wieder Platz ist. Ein Administrator kann dir mehr geben.',
      ],
      action: 'Space Lens öffnen',
      keywords: ['Speicher', 'Kontingent', 'Grenze', 'voll', 'belegter Platz', 'mehr Speicher'],
    },
    'space-lens': {
      title: 'Sehen, was deinen Speicher belegt',
      summary: 'Space Lens zeigt, wohin der Platz geht.',
      blocks: [
        [
          '**Übersicht**: Arten von Dateien, wie schnell es mehr wird und wann der Speicher voll ist.',
          '**Karte**: Ordner und Dateien als Kacheln. Je größer die Kachel, desto mehr Platz belegt sie.',
          '**Aufräumen**: Papierkorb, Duplikate, große Dateien und solche, die lange niemand geändert hat.',
        ],
        '**Als CSV exportieren** speichert die Zahlen als Tabelle.',
      ],
      action: 'Space Lens öffnen',
      keywords: ['Space Lens', 'Auswertung', 'Speicherkarte', 'Prognose', 'CSV', 'größte Dateien'],
    },
    'free-up-space': {
      title: 'Platz schaffen',
      summary: 'Finde, was wegkann, und hol dir den Platz zurück.',
      blocks: [
        [
          'Öffne **Lens** und geh zu **Aufräumen**.',
          'Sieh **Duplikate**, **Große Dateien** und **Alte Dateien** durch. Bei Duplikaten markiert **Vorschlag auswählen** die überzähligen Kopien.',
          'Wähle **In den Papierkorb**. Frei ist der Platz, sobald die Dateien den Papierkorb verlassen haben: Wähle **Papierkorb leeren**, wenn du ihn sofort brauchst.',
        ],
        'Space Lens wählt nie markierte oder geteilte Dateien für dich aus und entfernt nichts von selbst. Als Duplikat gilt, was gleich heißt und gleich groß ist. Sieh also nach, bevor du löschst.',
      ],
      action: 'Space Lens öffnen',
      keywords: ['aufräumen', 'große Dateien löschen', 'Duplikate', 'Speicher voll', 'Papierkorb leeren'],
    },
    // ── Tresor ──
    'vault-getting-started': {
      title: 'Mit dem Tresor anfangen',
      summary: 'Ein verschlossener Ort für Passwörter, Notizen und Codes, die nur du lesen kannst.',
      blocks: [
        [
          'Öffne den **Tresor** und wähle eine PIN aus 6 bis 12 Ziffern.',
          'Wähle **Hinzufügen**: **Zugangsdaten**, **Sichere Notiz**, **API-Schlüssel**, **OTP-Code**, **Sichere Datei** mit freiem Text oder **Wiederherstellungsschlüssel**.',
          'Wähle **Sperren**, wenn du fertig bist. Der Tresor sperrt sich auch selbst, wenn er eine Weile nicht benutzt wird.',
        ],
        'Ordne die Einträge in Ordnern und markiere als Favorit, was du oft brauchst. Der Reiter **Authenticator** zeigt deine Einmalcodes, der Reiter **Vertrauliche Bereiche** die Bereiche, die du mit wenigen Menschen teilst.',
        'Alles wird in deinem Browser verschlüsselt, auch die Namen der Einträge. Verlierst du Passwort und Wiederherstellungsschlüssel, kann niemand den Tresor mehr öffnen.',
      ],
      action: 'Tresor öffnen',
      keywords: ['Passwortmanager', 'Tresor', 'Passwort speichern', 'sichere Notiz', 'API-Schlüssel', 'Ordner', 'Favoriten'],
    },
    'vault-pin': {
      title: 'Die PIN deines Tresors und wann er sich sperrt',
      summary: 'Was nach falschen PINs geschieht und wie du eine neue festlegst.',
      blocks: [
        'Der Server zählt falsche PINs. Nach 5 in Folge musst du warten, jedes Mal etwas länger. Nach 10 gilt die PIN nicht mehr, bis du eine neue festlegst. Gelöscht wird nichts.',
        'Für eine neue PIN wähle **PIN vergessen?** und bestätige mit dem Passwort deines Kontos und mit einem Code aus deiner App, wenn die Zwei-Faktor-Authentifizierung an ist.',
        'Mehr findest du im Tresor unter **Tresorsicherheit**:',
        [
          '**Nach Inaktivität sperren**: nach wie vielen Minuten sich der Tresor selbst sperrt.',
          '**Nach einem Authentifizierungscode fragen**: Zum Öffnen brauchst du dann außer der PIN auch einen Code aus deiner App.',
          '**Auf allen Geräten sperren**: schließt den Tresor überall, zum Beispiel nach einem verlorenen Laptop.',
        ],
        'Eine längere PIN ist viel schwerer zu erraten. Daten und Reihen wie 123456 werden abgelehnt.',
      ],
      action: 'Tresor öffnen',
      keywords: ['PIN', 'PIN vergessen', 'PIN ändern', 'Tresor gesperrt', 'automatisch sperren', 'PIN zurücksetzen'],
    },
    'vault-health': {
      title: 'Tresor-Sicherheit und Sicherheitsassistent',
      summary: 'Finde schwache, wiederverwendete und alte Passwörter und behebe sie.',
      blocks: [
        '**Tresor-Sicherheit** gibt deinen Logins eine Punktzahl von 100 und markiert Passwörter als **Schwach**, **Wiederverwendet** oder **Alt**. Wähle eine Markierung, um die betroffenen Einträge zu sehen.',
        'Der **Sicherheitsassistent** macht daraus eine kurze Liste dessen, was du zuerst beheben solltest. Er läuft vollständig auf deinem Gerät: Für die Berechnung wird nichts aus deinem Tresor irgendwohin gesendet.',
        'Nutze den **Generator**, um starke, einzigartige Passwörter zu erstellen, wenn du sie aktualisierst.',
      ],
      action: 'Tresor öffnen',
      keywords: ['sicherheit', 'punktzahl', 'schwaches passwort', 'wiederverwendetes passwort', 'altes passwort', 'generator', 'starkes passwort', 'prüfung'],
    },
    'vault-import-export': {
      title: 'Passwörter hereinholen oder mitnehmen',
      summary: 'Aus einem anderen Passwortmanager importieren oder eine eigene Kopie speichern.',
      blocks: [
        'Wähle im Tresor **Importieren / Exportieren**. Du kannst eine CSV-Datei aus Chrome, Bitwarden oder 1Password importieren oder eine Datei, die aus AVIkeep exportiert wurde. Gelesen wird sie auf deinem Gerät.',
        'Exportierte Dateien sind unverschlüsselt: Wer eine öffnet, kann jedes Passwort lesen. Lösche sie, sobald du sie nicht mehr brauchst.',
      ],
      action: 'Tresor öffnen',
      keywords: ['Passwörter importieren', 'exportieren', 'Bitwarden', '1Password', 'Chrome', 'CSV'],
    },
    'vault-copy-safely': {
      title: 'Passwörter und Einmalcodes sicher kopieren',
      summary: 'Kopierte Geheimnisse werden automatisch aus deiner Zwischenablage gelöscht.',
      blocks: [
        'Wenn du ein Passwort oder einen Code aus dem Tresor kopierst, leert AVIkeep deine Zwischenablage 25 Sekunden später, damit er nicht dort liegen bleibt, wo andere Apps ihn lesen können.',
        'Bei einem **OTP-Code**-Eintrag fügst du das Geheimnis ein oder nutzt **QR-Code-Bild importieren**; der Tresor zeigt dann den aktuellen Code, bereit zum Kopieren.',
      ],
      action: 'Tresor öffnen',
      keywords: ['kopieren', 'zwischenablage', 'einfügen', 'otp', 'totp-code', 'einmalcode', 'qr'],
    },
    'confidential-spaces': {
      title: 'Vertrauliche Bereiche für Gehälter, Verträge und Personalakten',
      summary: 'Ordner, die nur Menschen öffnen können, die du benennst. Administratoren können es nicht.',
      blocks: [
        [
          'Öffne den **Tresor**, entsperre ihn und wähle **Vertrauliche Bereiche**.',
          'Wähle **Neuer vertraulicher Bereich** und gib einen Namen ein. Nur Mitglieder können ihn lesen.',
          'Lade Dateien hinein und füge die Personen hinzu, die sie sehen dürfen.',
        ],
        'Dateien, Namen und Ordner werden im Browser verschlüsselt. Der Server und seine Administratoren sehen nur, dass es den Bereich gibt, wie groß er ist und wer Mitglied ist. Er hat einen eigenen Papierkorb, Versionen und einen Verlauf, wer was geöffnet hat.',
        'Verlieren alle Mitglieder den Zugang, kann niemand den Inhalt zurückholen. Benenne mindestens zwei Verwalter.',
        'Liegt schon etwas Vertrauliches in deinen Dateien? Lade es herunter, lade es in den Bereich hoch und lösche das Original endgültig. Kopien in den Sicherungen des Servers verschwinden erst, wenn diese ablaufen.',
      ],
      action: 'Tresor öffnen',
      keywords: ['Gehalt', 'Lohn', 'Personal', 'Verträge', 'vertraulich', 'geheime Dateien', 'Finanzen', 'Personalakte'],
    },
    'confidential-space-members': {
      title: 'Zugang zu einem vertraulichen Bereich geben',
      summary: 'Mitglieder hinzufügen, sicher sein, dass sie es wirklich sind, und den Zugang wieder nehmen.',
      blocks: [
        [
          'Öffne den Bereich, wähle **Mitglieder**, dann **Person hinzufügen**.',
          'Wähle die Person aus. Sie muss ihren eigenen Tresor einmal geöffnet haben.',
          'Vergleiche mit ihr die Sicherheitsnummer, persönlich oder am Telefon. Seht ihr beide dieselbe, ist niemand dazwischen.',
          'Wähle, was sie tun darf: **Darf ansehen**, **Darf ändern** oder **Darf verwalten**.',
        ],
        'Neue Mitglieder können alles im Bereich öffnen, auch frühere Versionen. Entfernst du jemanden, ist der Zugang sofort weg, und der Bereich bekommt einen neuen Schlüssel. Was diese Person vorher geöffnet oder heruntergeladen hat, kann sie noch haben.',
        'Die Nummer von jemandem, den du kennst, ist anders? Vielleicht hat die Person nach einem verlorenen Passwort neu angefangen, oder jemand will mitlesen. Frag nach, bevor du sie annimmst.',
      ],
      action: 'Tresor öffnen',
      keywords: ['Mitglied', 'hinzufügen', 'entfernen', 'Sicherheitsnummer', 'prüfen', 'Verwalter', 'Zugang'],
    },
    'vault-warnings': {
      title: 'Eine Warnung im Tresor oder in einem vertraulichen Bereich',
      summary: 'AVIkeep prüft, ob hinter deinem Rücken etwas geändert wurde. Das bedeuten die Meldungen.',
      blocks: [
        [
          '**Ihr Tresor wurde außerhalb von AVIkeep verändert** oder **Der Inhalt dieses Bereichs passt nicht zu seiner Unterschrift**: Etwas wurde geändert, entfernt oder zurückgelegt, was keines deiner Geräte und kein Mitglied unterschrieben hat.',
          '**Ihr Tresor wurde auf einen älteren Stand zurückgesetzt** oder **Dieser Bereich ist älter als bei deinem letzten Besuch**: Der Server hat einen älteren Stand, als du schon einmal gesehen hast.',
        ],
        'Wurde dein Server gerade aus einer Sicherung wiederhergestellt? Frag den Administrator. Dann ist das der übliche Grund, und du kannst den Stand annehmen, nachdem du ihn durchgesehen hast. Was seit der Sicherung dazukam, fehlt.',
        'Niemand hat etwas wiederhergestellt? Nimm den Stand nicht an. Verlass dich nicht auf die Einträge, die in der Meldung stehen, und sag deinem Administrator Bescheid.',
      ],
      action: 'Tresor öffnen',
      keywords: ['Warnung', 'Manipulation', 'geändert', 'ältere Version', 'Signatur', 'Integrität', 'wiederhergestellt'],
    },
    // ── Workspace ──
    'workspace-create': {
      title: 'Dokumente, Tabellen und Präsentationen schreiben',
      summary: 'Von Haus aus privat: Nur du kannst sie lesen, bis du sie teilst.',
      blocks: [
        [
          'Öffne den **Workspace** und wähle **Leeres Dokument**, **Leere Tabelle** oder **Leere Präsentation** oder eine Vorlage.',
          'Gib einen Namen ein und fang an zu schreiben. Gespeichert wird von selbst.',
        ],
        'Frühere Versionen bleiben erhalten, und du kannst zu einer zurückkehren. Bei Präsentationen zeigt **Präsentieren** die Folien im Vollbild, und du kannst sie als PowerPoint-Datei herunterladen.',
        'Der Workspace hat keinen Papierkorb: Ein gelöschtes Dokument ist mit allen Versionen endgültig weg.',
      ],
      action: 'Workspace öffnen',
      keywords: ['Dokument', 'Tabelle', 'Präsentation', 'Folien', 'schreiben', 'erstellen', 'Vorlage', 'PowerPoint'],
    },
    'workspace-share': {
      title: 'Ein privates Dokument teilen',
      summary: 'Die andere Person bekommt einen eigenen Schlüssel, der in deinem Browser entsteht.',
      blocks: [
        [
          'Öffne das Menü des Dokuments und wähle **Teilen**.',
          'Gib Name oder Adresse eines Kollegen ein und wähle **Darf ansehen** oder **Darf ändern**.',
          'Vergleicht beim ersten Mal die Sicherheitsnummer, am Telefon oder persönlich. Seht ihr beide dieselbe, ist niemand dazwischen.',
        ],
        'Das Dokument steht dann bei der anderen Person unter **Geteilt**. Es bleibt Ende-zu-Ende verschlüsselt: Der Server kann es auch jetzt nicht lesen.',
      ],
      action: 'Workspace öffnen',
      keywords: ['Dokument teilen', 'zusammenarbeiten', 'bearbeiten', 'ansehen', 'Sicherheitsnummer'],
    },
    'workspace-remove-access': {
      title: 'Jemandem den Zugriff auf ein Dokument entziehen',
      summary: 'Wähle zwischen Zugriff entziehen und zusätzlich den Schlüssel wechseln.',
      blocks: [
        'Entferne die Person unter **Teilen** und wähle eine von zwei Optionen:',
        [
          '**Entfernen und Schlüssel wechseln**: Sie kann dieses Dokument und keine künftige Änderung daran lesen. Alle, die noch auf der Liste stehen, bekommen den neuen Schlüssel automatisch.',
          '**Nur Zugriff entziehen**: schneller, aber sie behält den Schlüssel zu dem, was jetzt im Dokument steht.',
        ],
        'Wenn die Person eine Kopie behalten haben könnte, die dir Sorgen macht, nutze **Entfernen und Schlüssel wechseln**.',
      ],
      action: 'Workspace öffnen',
      keywords: ['zugriff entziehen', 'freigabe aufheben', 'widerrufen', 'schlüsselwechsel', 'dokument nicht mehr teilen'],
    },
    'workspace-invitations': {
      title: 'Mit jemandem teilen, der noch nicht so weit ist',
      summary: 'Ein Einladungslink gilt für eine Person, ein einziges Mal, 7 Tage lang.',
      blocks: [
        'Wer den Workspace noch nie geöffnet oder noch kein Konto hat, hat keinen Schlüssel, mit dem du teilen könntest. Dann bietet das Fenster zum Teilen **Einladungslink erstellen** an.',
        [
          'Kopiere den Link sofort: Er wird nur dieses eine Mal gezeigt. Der Schlüssel zum Dokument steckt darin, also schicke ihn nur der Person, für die er gedacht ist.',
          'Er gilt nur mit einem Konto für genau diese E-Mail-Adresse. Konten legt der Administrator an.',
          '**Einladung zurückziehen** im selben Fenster macht ihn unbrauchbar.',
        ],
      ],
      action: 'Workspace öffnen',
      keywords: ['einladen', 'Einladung', 'Link', 'extern', 'neuer Kollege', 'kein Konto', 'Einladung abgelaufen'],
    },
    'workspace-import-office': {
      title: 'Word-, Excel- und PowerPoint-Dateien öffnen',
      summary: 'Wähle den privaten Editor oder eine exakte Kopie im Office-Editor.',
      blocks: [
        'Wähle in Workspace **Importieren** und eine Word-, Excel-, PowerPoint-, Text-, Markdown- oder CSV-Datei. Bei Office-Dateien wählst du, wie sie bearbeitet werden:',
        [
          '**Privater Editor** (empfohlen): Ende-zu-Ende-verschlüsselt. Die Datei wird in deinem Browser gelesen, und nur verschlüsselte Daten erreichen den Server. Layout, Bilder, Formen, Tabellen und Notizen bleiben erhalten; Animationen, Diagramme, Videos und Makros nicht.',
          '**Office-Editor, exakte Kopie**: Deine Originaldatei öffnet sich genau wie in Office, aber der Server kann dieses Dokument lesen. Du kannst es später zur Ende-zu-Ende-Verschlüsselung zurückführen.',
        ],
        'Ältere Formate (.doc, .xls, .ppt) lassen sich nicht importieren: Speichere sie zuerst als .docx, .xlsx oder .pptx.',
      ],
      action: 'Workspace öffnen',
      keywords: ['importieren', 'docx', 'xlsx', 'pptx', 'word', 'excel', 'powerpoint', 'office', 'onlyoffice', 'konvertieren'],
    },
    'workspace-conflicts': {
      title: '„Jemand anderes hat zuerst gespeichert“',
      summary: 'Was zu tun ist, wenn zwei Personen ein Dokument gleichzeitig ändern.',
      blocks: [
        'Deine Änderungen sind noch da: Nichts ging verloren. Wähle **Meine Änderungen behalten**, um deine Fassung zur aktuellen zu machen, oder **Ihre Fassung laden**. Die andere Fassung bleibt in jedem Fall im Verlauf des Dokuments erhalten.',
      ],
      action: 'Workspace öffnen',
      keywords: ['konflikt', 'jemand anderes hat zuerst gespeichert', 'überschreiben', 'verlorene änderungen', 'version', 'fassung'],
    },
    // ── Backup ──
    'backup-create-plan': {
      title: 'Einen Ordner deines Computers sichern',
      summary: 'Verschlüsselte, versionierte Backups, die nach Zeitplan laufen.',
      blocks: [
        [
          'Öffne **Backup** in der Leiste und wähle **Backup-Plan erstellen**.',
          'Wähle den Ordner, der gesichert werden soll.',
          'Wähle, wann der Plan läuft: manuell, stündlich, täglich oder wöchentlich.',
        ],
        'Jede Version wird auf deinem Gerät verschlüsselt, bevor sie hochgeladen wird. Nach jedem Lauf wird eine Stichprobe von Dateien testweise wiederhergestellt und geprüft, sodass du weißt, dass das Backup funktioniert, bevor du es brauchst.',
        'Geplante Backups brauchen Chrome, Edge oder Opera auf einem Computer, mit AVIkeep in einem geöffneten Tab. In anderen Browsern läuft ein Backup nur, wenn du es startest und den Ordner auswählst.',
      ],
      action: 'Backup öffnen',
      keywords: ['backup', 'sichern', 'sicherung', 'zeitplan', 'ordner sichern', 'automatisches backup', 'synchronisieren'],
    },
    'backup-restore': {
      title: 'Dateien aus einem Backup wiederherstellen',
      summary: 'Hol eine Datei, einen ganzen Ordner oder eine ältere Version zurück.',
      blocks: [
        'Öffne den Plan, wähle eine Version und stelle sie wieder her: **In einen Ordner auf diesem Gerät**, **Als ZIP-Datei** oder Datei für Datei. Es wird immer ein neuer Ordner angelegt, daher überschreibt eine Wiederherstellung nie deine aktuellen Dateien.',
        'Von einem anderen Computer aus kannst du die Versionen eines Plans durchsuchen und wiederherstellen. Um den Plan dorthin umzuziehen, wähle **Stattdessen einen Ordner von diesem Gerät sichern**: Dann läuft er auf dem ersten Computer nicht mehr.',
      ],
      action: 'Backup öffnen',
      keywords: ['wiederherstellen', 'dateien zurückholen', 'vorherige version', 'alte version', 'zip', 'anderer computer'],
    },
    'backup-protection': {
      title: 'Ransomware-Schutz, Sperren und Versionen',
      summary: 'Wie Backup eine gute Kopie behält, selbst wenn etwas schiefgeht.',
      blocks: [
        [
          '**Ransomware-Schutz**: Wirken Dateien plötzlich verschlüsselt oder verschwinden sie, stoppt der Lauf, bevor etwas gespeichert wird, und dein letztes gutes Backup wird festgehalten. Waren die Änderungen von dir, wähle **Das waren meine Änderungen – speichern**.',
          '**Backup-Sperre**: Jede neue Version kann für einen Zeitraum gesperrt werden. Währenddessen kann niemand sie löschen, auch nicht mit deinem Passwort. Gesperrte Versionen belegen weiter Speicher, bis die Sperre endet.',
          '**Aufzubewahrende Versionen**: Ältere Versionen werden mit der Zeit ausgedünnt; die neuesten und gesperrten Versionen bleiben immer erhalten.',
        ],
      ],
      action: 'Backup öffnen',
      keywords: ['ransomware', 'schutz', 'sperre', 'aufbewahrung', 'aufzubewahrende versionen', 'unveränderlich'],
    },
    // ── AVIkeep KI ──
    'ai-getting-started': {
      title: 'Mit dem Assistenten arbeiten',
      summary: 'Stell Fragen oder lass ihn mit deinen Dateien und Dokumenten arbeiten.',
      blocks: [
        [
          'Öffne den Bereich **KI**, wähle ein Modell und schreib, was du brauchst.',
          'Für Fragen nimm **Chat**. Mit **Agent** kann er auch in deinen Dateien und Dokumenten suchen, ordnen, schreiben und ändern.',
          'Er fragt, bevor er deine Dateien oder Dokumente sieht, und zeigt jede Änderung, bevor du zustimmst. Vieles lässt sich danach rückgängig machen.',
        ],
        '**XWork** ist ein zweiter Agent für größere Arbeiten an Dokumenten. Kleine Änderungen macht er sofort, jede mit **Rückgängig**, vor allem Größeren fragt er.',
        'Ein Assistent kann sich irren. Prüfe, was wichtig ist.',
        'Die Liste der Modelle ist leer? Dann ist auf diesem Server keines eingerichtet, oder deine Firma erlaubt keine KI anderer Firmen. Frag deinen Administrator.',
      ],
      action: 'AVIkeep AI öffnen',
      keywords: ['KI', 'Assistent', 'Agent', 'XWork', 'Chat', 'Modell', 'Claude', 'GPT', 'Gemini', 'Ollama'],
    },
    'ai-privacy': {
      title: 'Was der Assistent sieht und wohin es geht',
      summary: 'Du entscheidest, was ein Modell zu lesen bekommt.',
      blocks: [
        [
          'Ein Modell auf diesem Server behält alles auf diesem Server. Das steht beim Namen des Modells.',
          'Ein Modell einer anderen Firma wie Claude, GPT oder Gemini bekommt deine Nachrichten und was du im Gespräch teilst. Das geht nur, wenn deine Firma es erlaubt; auf einem neuen Server ist es aus.',
          'Bevor deine Dateien oder Dokumente gelesen werden, wirst du gefragt, in jedem Gespräch.',
          'Deinen Tresor und vertrauliche Bereiche sieht er nie.',
        ],
        'Gespeicherte Gespräche sind Ende-zu-Ende verschlüsselt. Löschst du eines, ist es endgültig weg.',
      ],
      action: 'AVIkeep AI öffnen',
      keywords: ['KI Datenschutz', 'Daten', 'Dritte', 'Anthropic', 'OpenAI', 'Google', 'lokales Modell'],
    },
    // ── administration ──
    'admin-people': {
      title: 'Personen hinzufügen und was geschieht, wenn sie gehen',
      summary: 'Konten werden hier angelegt. Niemand kann sich selbst registrieren.',
      blocks: [
        [
          'Öffne **Verwaltung → Personen** und wähle **Person hinzufügen**.',
          'Gib Name, E-Mail-Adresse und Rolle ein und wie viel die Person speichern darf.',
          'Gib ihr das erste Passwort persönlich oder am Telefon. Es wird einmal gezeigt und gilt 7 Tage. Bei der ersten Anmeldung wählt sie ein eigenes.',
        ],
        'Die Rollen:',
        [
          '**Mitglied**: die eigenen Sachen und was mit ihm geteilt ist.',
          '**Prüfer**: sieht auch Personen, Regeln, Warnungen und das Audit-Protokoll, ändert aber nichts.',
          '**Administrator**: verwaltet auch Mitglieder, Gruppen, Teamordner, Links und Regeln.',
          '**Eigentümer**: alles, auch Sicherungen, die Einstellungen des Servers und andere Administratoren. Es sollte zwei geben.',
        ],
        'Jemand geht? **Konto sperren** meldet ab und behält alles. **Konto löschen** fragt, ob die Dateien als Teamordner bleiben. Tresor, private Dokumente und Ordner-Backups dieser Person werden so oder so gelöscht. Lass sie also vorher herausholen, was die Firma braucht.',
      ],
      action: 'Personen öffnen',
      keywords: ['Benutzer hinzufügen', 'neues Konto', 'Mitarbeiter', 'Rolle', 'Prüfer', 'Eigentümer', 'sperren', 'Austritt'],
    },
    'admin-help-people': {
      title: 'Jemandem helfen, der nicht hineinkommt',
      summary: 'Was du auf der Seite einer Person tun kannst und was es sie kostet.',
      blocks: [
        '**Passwort vergessen.** Mit dem Wiederherstellungsschlüssel hilft sich die Person selbst, mit **Passwort vergessen?** auf der Anmeldeseite, und verliert nichts. Ohne ihn wähle **Passwort zurücksetzen**: Sie bekommt von dir ein neues erstes Passwort. Ihre Dateien sind alle noch da. Tresor, private Dokumente, KI-Gespräche und Ordner-Backups öffnen sich nur mit dem alten Passwort oder dem Wiederherstellungsschlüssel; findet sie beides nicht, werden sie gelöscht.',
        '**Telefon verloren.** Zuerst ein Backup-Code oder ein Passkey. Hat sie beides nicht, wähle **Zwei-Faktor zurücksetzen**.',
        '**Laptop gestohlen oder eine fremde Anmeldung.** Wähle **Überall abmelden** und lass sie ein neues Passwort festlegen.',
        'Sei sicher, dass wirklich diese Person fragt, am besten persönlich oder am Telefon. Wer dich zu einem Zurücksetzen überredet, bekommt das Konto. Die Person erfährt von jedem Zurücksetzen, und es steht im Audit-Protokoll.',
      ],
      action: 'Personen öffnen',
      keywords: ['Passwort zurücksetzen', '2FA zurücksetzen', 'ausgesperrter Mitarbeiter', 'Telefon verloren', 'Laptop gestohlen'],
    },
    'admin-open-files': {
      title: 'Als Administrator Dateien von jemandem öffnen',
      summary: 'Für Notfälle: mit Begründung, für begrenzte Zeit, und es wird aufgezeichnet.',
      blocks: [
        [
          'Öffne die Person unter **Personen** oder den Teamordner unter **Teamordner** und wähle **Dateien öffnen**.',
          'Gib einen Grund an und für wie lange, von 5 Minuten bis 8 Stunden.',
        ],
        'Du kannst ansehen und herunterladen, aber nichts ändern oder löschen. Alles, was du öffnest, steht im Audit-Protokoll. Der Zugriff endet von selbst, wenn du ihn beendest und wenn du dich abmeldest.',
        'Sind es die eigenen Dateien von jemandem, erfährt diese Person es sofort, mit deinem Namen und deinem Grund. Bei einem Teamordner wird es nur aufgezeichnet.',
        'Ein Eigentümer kann das für persönliche Dateien unter **Regeln** abschalten. Tresor, vertrauliche Bereiche, private Dokumente und Ordner-Backups lassen sich so nie öffnen.',
      ],
      action: 'Geöffnete Dateien ansehen',
      keywords: ['auf Dateien zugreifen', 'Notfall', 'Grund', 'Untersuchung', 'kranker Kollege'],
    },
    'admin-rules': {
      title: 'Regeln für alle',
      summary: 'Woran sich auf diesem Server alle halten müssen, an einer Stelle.',
      blocks: [
        '**Verwaltung → Regeln** legt unter anderem fest:',
        [
          'ob alle die Zwei-Faktor-Authentifizierung brauchen und nach wie langer Ruhe man abgemeldet wird;',
          'aus welchen Netzen man hereinkommt;',
          'wer öffentliche Links erstellen darf, für wie lange, und ob sie ein Passwort brauchen;',
          'ob KI anderer Firmen benutzt werden darf und ob Administratoren persönliche Dateien öffnen dürfen;',
          'wie viel jeder speichern darf und wie lange Papierkorb, alte Versionen und Audit-Protokoll aufbewahrt werden.',
        ],
        'Links, die auf Freigabe warten, stehen unter **Verwaltung → Öffentliche Links**.',
        'Überleg gut, bevor du Netze beschränkst: Von zu Hause oder unterwegs kommt dann niemand mehr hinein, auch du nicht.',
      ],
      action: 'Regeln öffnen',
      keywords: ['Richtlinie', 'Einstellungen', 'Netzwerk', 'IP-Adressen', '2FA verlangen', 'Freigabe', 'Kontingent', 'Aufbewahrung'],
    },
    'admin-backups-and-log': {
      title: 'Sicherungen und Audit-Protokoll',
      summary: 'Zwei Dinge, die du ansehen solltest, bevor du sie brauchst.',
      blocks: [
        '**Sicherungen.** Der Server sichert sich jede Nacht selbst. Eigentümer finden die Sicherungen unter **Verwaltung → Sicherungen**.',
        [
          'Schreib mit **Schlüssel anzeigen** den Schlüssel der Sicherungen auf und bewahre ihn nicht auf diesem Server auf. Ohne ihn lässt sich keine Sicherung öffnen.',
          'Bewahre die Sicherungen auf einer anderen Festplatte oder an einem anderen Ort auf. Die Seite warnt, wenn sie auf derselben Festplatte liegen wie die Dateien.',
          'Wiederhergestellt wird mit einem Befehl auf dem Server. Die Seite zeigt ihn. Probier es einmal auf einem anderen Computer aus, bevor du es brauchst.',
        ],
        '**Audit-Protokoll.** Es hält fest, wer sich angemeldet und wer was geöffnet, geteilt, geändert oder gelöscht hat. Jeder Eintrag ist unterschrieben und mit dem vorigen verbunden, deshalb fallen Änderungen auf: **Jetzt prüfen** prüft alles. **Exportieren** speichert es, auf Wunsch mit Unterschriften.',
        'Eine Sicherung enthält auch die Tresore und vertraulichen Bereiche, aber nur verschlüsselt. Der Schlüssel der Sicherungen öffnet sie nicht.',
      ],
      action: 'Sicherungen öffnen',
      keywords: ['Sicherung', 'wiederherstellen', 'Schlüssel', 'Notfall', 'Audit', 'Protokoll', 'exportieren', 'Compliance'],
    },
    // ── Einstellungen ──
    'language-and-region': {
      title: 'Sprache, Zeitzone und Datumsformat ändern',
      summary: 'Nutze AVIkeep in deiner Sprache, mit Datum und Uhrzeit so, wie du es gewohnt bist.',
      blocks: [
        '**Einstellungen → Sprache** stellt AVIkeep auf English, Français, Español, Deutsch, Italiano, Português, Türkçe oder Русский um.',
        'Unter **Einstellungen → Region & Zeit** legst du **Zeitzone** (automatisch oder selbst gewählt), **Region**, **Datumsformat**, **Zeitformat** und **Erster Wochentag** fest. Eine Vorschau zeigt das Ergebnis, bevor du speicherst.',
      ],
      action: 'Spracheinstellungen öffnen',
      keywords: ['sprache', 'übersetzen', 'übersetzung', 'deutsch', 'englisch', 'französisch', 'spanisch', 'italienisch', 'portugiesisch', 'türkisch', 'russisch', 'zeitzone', 'datumsformat', '24 stunden', 'woche', 'uhrzeit'],
    },
    'appearance': {
      title: 'Das Aussehen von AVIkeep ändern',
      summary: 'Heller oder dunkler Modus, Akzentfarbe, Textgröße und Animationen.',
      blocks: [
        'Öffne **Einstellungen → Erscheinungsbild**, um Folgendes zu wählen:',
        [
          '**Display Mode** (Darstellungsmodus): Light (hell), Dark (dunkel), Midnight (reines Schwarz) oder System, das deinem Gerät folgt.',
          '**Accent Color** (Akzentfarbe) für Schaltflächen, Links und Auswahlen, oder eine fertige Vorlage.',
          '**Font Size** (Schriftgröße): Small, Default oder Large.',
          '**Border Radius** (Eckenrundung): von Sharp bis Pill.',
          '**Animationen entfernen**, wenn dich Bewegung ablenkt oder dein Gerät langsam ist.',
        ],
      ],
      action: 'Erscheinungsbild öffnen',
      keywords: ['design', 'theme', 'dunkelmodus', 'dark mode', 'heller modus', 'farbe', 'schriftgröße', 'textgröße', 'animationen', 'barrierefreiheit', 'kontrast'],
    },
    'notification-settings': {
      title: 'Wählen, welche Nachrichten du bekommst',
      summary: 'Drei Schalter und einige Nachrichten, die immer kommen.',
      blocks: [
        '**Einstellungen → Benachrichtigungen** hat einen Schalter für Anmeldungen von einem neuen Gerät, für alles, was andere mit dir teilen, und für fast vollen Speicher.',
        'Nachrichten zu Passwort, Zwei-Faktor-Authentifizierung, Passkeys, Wiederherstellungsschlüssel und Tresor kommen immer. Ebenso die über einen Administrator, der deine Dateien geöffnet hat. Daran merkst du, was du nicht selbst getan hast.',
        'E-Mails kommen nur, wenn dieser Server welche verschicken kann. In der App stehen Nachrichten unter der Glocke.',
      ],
      action: 'Benachrichtigungen öffnen',
      keywords: ['Benachrichtigungen', 'E-Mails', 'Warnungen', 'abbestellen', 'stumm', 'Glocke'],
    },
    // ── Fehlerbehebung ──
    'ask-your-administrator': {
      title: 'Bitte deinen Administrator um Hilfe',
      summary: 'Wer dir bei diesem Server helfen kann und was du dieser Person schickst.',
      blocks: [
        'AVIkeep läuft auf einem privaten Server, hinter dem kein Support-Team steht. Wer den Server betreibt, meist die Person, von der du dein Konto hast, kann dir helfen.',
        [
          'Wähle am Ende eines Hilfeartikels oder einer geführten Fehlerbehebung **Technische Details kopieren**.',
          'Füge sie in eine Nachricht an deinen Administrator ein und schreib dazu, was du gerade getan hast und was stattdessen passiert ist.',
          'Häng einen Screenshot des Fehlers an, falls es einen gibt.',
        ],
        'Die Details nennen die App-Version, deinen Browser und dein Gerät. Sie enthalten nie ein Passwort, einen Schlüssel oder eine Datei. Wähle **Ansehen, was kopiert wird**, um sie vorher zu lesen.',
        'Schick keine Passwörter, Wiederherstellungsschlüssel, Backup-Codes oder Tresoreinträge. Niemand braucht sie, um dir zu helfen.',
      ],
      action: 'Statusseite öffnen',
      keywords: ['Kontakt', 'Support', 'Hilfe', 'Problem melden', 'Fehler', 'Administrator', 'wer betreibt diesen Server', 'mit jemandem sprechen', 'technische Details'],
    },
    'service-status': {
      title: 'Prüfen, ob AVIkeep normal funktioniert',
      summary: 'Die Statusseite zeigt Live-Prüfungen und den Verlauf der Verfügbarkeit.',
      blocks: [
        'Die Seite **Status** im Hilfe-Center zeigt, ob die Datenbank, der Dateispeicher und (wenn aktiviert) der Office-Editor antworten und wie schnell.',
        [
          'Der Server prüft sich alle 5 Minuten selbst und speichert 90 Tage Verlauf.',
          'Ein grauer Tag bedeutet, dass keine Prüfungen aufgezeichnet wurden, zum Beispiel während der Server selbst offline war oder neu startete.',
          'Geplante Wartungen und Hinweise des Administrators stehen oben.',
        ],
      ],
      action: 'Statusseite öffnen',
      keywords: ['status', 'down', 'ausfall', 'störung', 'funktioniert nicht', 'langsam', 'verfügbarkeit', 'wartung', 'vorfall'],
    },
    'cant-sign-in': {
      title: 'Ich kann mich nicht anmelden',
      summary: 'Falsches Passwort, fehlender Code oder verschlossene Tür: was du jeweils tust.',
      blocks: [
        [
          '**Falsche E-Mail-Adresse oder falsches Passwort**: Achte auf Tippfehler und die Feststelltaste. Passwort vergessen? Nutze **Passwort vergessen?** mit deinem Wiederherstellungsschlüssel.',
          '**Ein Code, den du nicht hast**: Nimm einen Backup-Code oder einen Passkey, oder wähle **Handy und Backup-Codes verloren?**.',
          '**Zu viele Versuche**: Warte 15 Minuten und versuch es dann wieder.',
          '**Erstes Passwort gilt nicht mehr**: Es gilt 7 Tage. Bitte den Administrator um ein neues.',
          '**Nicht aus diesem Netz oder gesperrtes Konto**: Das kann nur dein Administrator ändern.',
        ],
      ],
      action: 'Hilfe beim Anmelden starten',
      keywords: ['anmelden', 'kann nicht anmelden', 'ausgesperrt', 'falsches Passwort', 'gesperrt', 'Netzwerk', 'VPN'],
    },
    'upload-failed': {
      title: 'Eine Datei lässt sich nicht hochladen',
      summary: 'Was die Meldung sagt und was hilft.',
      blocks: [
        [
          '**Zu groß**: Eine Datei darf bis zu 10 GB haben, wenn deine Firma nichts anderes festgelegt hat. Teile sie auf oder frag deinen Administrator.',
          '**Hier ist nicht mehr genug Speicher frei.**: Schaffe Platz oder bitte deinen Administrator um mehr.',
          '**Die Festplatte des Servers ist voll. Sag deinem Administrator Bescheid.**: Da kannst du selbst nichts tun. Deine Dateien sind sicher.',
          '**Es bleibt mittendrin stehen**: Lass den Tab offen und prüfe die Verbindung. Es geht von selbst weiter, oder starte es noch einmal: Was schon da ist, wird nicht doppelt gesendet.',
        ],
      ],
      action: 'Hilfe beim Hochladen starten',
      keywords: ['Fehler beim Hochladen', 'hängt', 'zu groß', 'Speicher voll', 'Netzwerk', 'erneut versuchen'],
    },
    'page-didnt-load': {
      title: '„Dieser Teil von AVIkeep wurde nicht geladen“',
      summary: 'Meist kam ein Update, während dein Tab offen war. Lade die Seite neu.',
      blocks: [
        'Wenn AVIkeep aktualisiert wird, während ein Tab offen ist, kann dieser Tab die Teile, die er noch nicht benutzt hat, nicht mehr laden. Er lädt sich einmal selbst neu; bleibt die Meldung, wähle **Seite neu laden**.',
        'Dieselbe Meldung erscheint, wenn die Verbindung abbricht. Stell die Verbindung wieder her und lade dann neu. Deine Daten sind nicht betroffen: Ein Fehler auf dem Bildschirm ändert nichts an dem, was in deinem Konto gespeichert ist.',
        'Wenn es immer wieder passiert, öffne auf dem Fehlerbildschirm **Technische Details**, kopiere sie und schick sie deinem Administrator.',
      ],
      action: 'Statusseite öffnen',
      keywords: ['fehlerseite', 'etwas ist schiefgelaufen', 'leere seite', 'nicht geladen', 'neu laden', 'absturz', 'weißer bildschirm', 'update'],
    },
    'vault-locked-screen': {
      title: 'Warum AVIkeep noch einmal nach Passwort oder PIN fragt',
      summary: 'Das ist das Schloss vor allem, was nur du lesen darfst.',
      blocks: [
        '**Gib dein Passwort ein**: Dieser Browser hat den Schlüssel zu deinen verschlüsselten Sachen noch nicht, zum Beispiel nach zwei Wochen, in einem neuen Browser oder nach der Anmeldung mit einem Passkey, der sie nicht öffnen kann. Dein Passwort öffnet sie hier. Verloren ist nichts.',
        '**Der Tresor fragt nach seiner PIN**, wann immer er sich gesperrt hat: nach einer Weile ohne Benutzung, nach dem Abmelden und in jedem neuen Tab.',
        'Ein Passkey mit dem Hinweis **Ohne Passwort** meldet dich an und öffnet alles auf einmal, außer dem Tresor.',
      ],
      action: 'Tresor öffnen',
      keywords: ['entsperren', 'gesperrt', 'fragt wieder nach Passwort', 'PIN', 'Schlüssel fehlt', 'neuer Browser'],
    },
    'email-code-not-arriving': {
      title: 'Der Code per E-Mail ist nicht angekommen',
      summary: 'Sieh im Spam nach, warte kurz und fordere dann einen neuen Code an.',
      blocks: [
        [
          'Sieh im Spam-Ordner nach und in den anderen Reitern deines Postfachs.',
          'Warte eine Minute: Manche Anbieter stellen verzögert zu.',
          'Wähle **Code erneut senden**. Nur der neueste Code gilt, 10 Minuten lang.',
          'Stimmt die Adresse? Wenn nicht, wähle **Änderung abbrechen** und gib die richtige ein. Deine alte Adresse gilt weiter, bis die neue bestätigt ist.',
          'Immer noch nichts? Frag deinen Administrator. Kann der Server keine E-Mails verschicken, steht der Code in seinem Protokoll.',
        ],
      ],
      keywords: ['keine E-Mail', 'Code nicht erhalten', 'Bestätigungsmail', 'Spam', 'erneut senden'],
    },
  },
  guides: {
    'sign-in': {
      title: 'Ich kann mich nicht anmelden',
      summary: 'Finde heraus, warum, und komm wieder in dein Konto.',
      nodes: {
        what: {
          question: 'Was geschieht, wenn du dich anmelden willst?',
          options: [
            'E-Mail-Adresse oder Passwort sollen falsch sein',
            'Es wird ein Code verlangt, den ich nicht habe',
            'Es soll zu viele Versuche gegeben haben',
            'Es geht um das Netz, ein gesperrtes Konto oder ein abgelaufenes Passwort',
            'Ich bin drin, aber da steht „Gib dein Passwort ein“',
          ],
        },
        password: {
          question: 'Bist du sicher, dass E-Mail-Adresse und Passwort stimmen?',
          hint: 'Achte auf Tippfehler, die Feststelltaste und die Tastaturbelegung.',
          options: [
            'Ja, ich habe mein Passwort vergessen',
            'Es war ein Tippfehler, jetzt geht es',
          ],
        },
        recoveryKey: {
          question: 'Hast du deinen Wiederherstellungsschlüssel?',
          hint: 'Du hast ihn bei der ersten Anmeldung gesichert: auf Papier, in einer Datei oder in einem anderen Passwortmanager.',
          options: [
            'Ja',
            'Nein',
          ],
        },
        recover: {
          title: 'Mit dem Wiederherstellungsschlüssel ein neues Passwort festlegen',
          body: [
            'Wähle auf der Anmeldeseite **Passwort vergessen?** und gib deine E-Mail-Adresse, deinen Wiederherstellungsschlüssel und ein neues Passwort ein.',
            'Nichts geht verloren. Alle deine Geräte werden abgemeldet, und dein Wiederherstellungsschlüssel gilt weiter.',
          ],
        },
        noKey: {
          question: 'Gibt es einen anderen Weg hinein?',
          options: [
            'Einen Passkey',
            'Ich bin auf einem anderen Gerät noch angemeldet',
            'Weder noch',
          ],
        },
        passkeyIn: {
          title: 'Mit dem Passkey anmelden',
          body: [
            'Trägt er den Hinweis **Ohne Passwort**, öffnet er alles. Erstelle sofort unter **Einstellungen → Sicherheit & Authentifizierung** einen neuen Wiederherstellungsschlüssel und lege damit ein neues Passwort fest.',
            'Fragt AVIkeep trotzdem nach deinem Passwort, kann dieser Passkey deine verschlüsselten Sachen nicht öffnen. An deine Dateien kommst du trotzdem.',
          ],
        },
        otherDevice: {
          title: 'Bring dort zuerst deine Sachen in Sicherheit',
          body: [
            'Melde dich auf dem Gerät nicht ab. Exportiere deinen Tresor mit **Importieren / Exportieren** und lade die privaten Dokumente herunter, die du brauchst.',
            'Bitte dann deinen Administrator, dein Passwort zurückzusetzen. Deine Dateien und Teamordner bleiben. Was Ende-zu-Ende verschlüsselt war, fängt leer an, und du importierst deine Passwörter wieder.',
          ],
        },
        lost: {
          title: 'Bitte deinen Administrator, dein Passwort zurückzusetzen',
          body: [
            'Deine Dateien und Teamordner bleiben, wie sie sind.',
            'Tresor, private Dokumente, KI-Gespräche und Ordner-Backups lassen sich ohne dein altes Passwort oder deinen Wiederherstellungsschlüssel nicht öffnen, auch nicht vom Administrator. Such also noch einmal danach. Findest du eines davon, gib es bei der nächsten Anmeldung ein, und alles ist wieder da.',
          ],
        },
        totp: {
          question: 'Hast du davon noch etwas?',
          options: [
            'Meine Authenticator-App, aber ihre Codes werden abgelehnt',
            'Einen Backup-Code',
            'Einen Passkey',
            'Nichts davon',
          ],
        },
        clock: {
          title: 'Stell die Uhr deines Telefons',
          body: [
            'Die Codes hängen von der Uhrzeit ab. Stell Datum und Uhrzeit am Telefon auf automatisch und gib den neuesten Code aus dem Eintrag AVIkeep ein.',
            'Jeder Code gilt nur einmal. Hast du gerade einen benutzt, warte auf den nächsten.',
          ],
        },
        useBackup: {
          title: 'Mit einem Backup-Code anmelden',
          body: [
            'Gib ihn dort ein, wo die Anmeldeseite nach dem Code fragt. Jeder gilt einmal.',
            'Öffne danach **Einstellungen → Sicherheit & Authentifizierung**, wähle **Andere Authenticator-App verwenden** und richte dein neues Telefon ein.',
          ],
        },
        usePasskey: {
          title: 'Mit dem Passkey anmelden',
          body: [
            'Wähle auf der Anmeldeseite **Mit einem Passkey anmelden**. Ein Code ist nicht nötig.',
          ],
        },
        noFactor: {
          title: 'Nutze deinen Wiederherstellungsschlüssel',
          body: [
            'Wähle **Handy und Backup-Codes verloren?**, wo nach dem Code gefragt wird. Dein Passwort und dein Wiederherstellungsschlüssel zusammen schalten die Zwei-Faktor-Authentifizierung aus, damit du sie neu einrichten kannst.',
            'Auch keinen Wiederherstellungsschlüssel? Bitte deinen Administrator, sie für dich zurückzusetzen.',
          ],
        },
        locked: {
          title: 'Warte 15 Minuten',
          body: [
            'Nach 10 falschen Versuchen ist die Anmeldung 15 Minuten lang geschlossen. Danach geht sie von selbst wieder.',
            'Waren die Versuche nicht von dir, rät jemand. Ändere dein Passwort, sobald du drin bist, und schalte die Zwei-Faktor-Authentifizierung ein.',
          ],
        },
        rules: {
          title: 'Frag deinen Administrator',
          body: [
            'Deine Firma bestimmt, aus welchen Netzen man hereinkommt und wer ein Konto hat. Verbinde dich mit ihrem Netz oder VPN, oder frag deinen Administrator.',
            'Ein erstes Passwort gilt 7 Tage. Ist deines abgelaufen, bekommst du ein neues.',
          ],
        },
        unlock: {
          title: 'Gib dein Passwort einmal ein',
          body: [
            'Dieser Browser hat den Schlüssel zu deinen verschlüsselten Sachen noch nicht. Dein Passwort öffnet sie, verloren ist nichts.',
          ],
        },
        solved: {
          title: 'Gut',
          body: [
            'Mit einem Passkey musst du beim nächsten Mal gar kein Passwort mehr tippen.',
          ],
          action: 'Sicherheit öffnen',
        },
      },
    },
    'two-factor': {
      title: 'Probleme mit der Zwei-Faktor-Authentifizierung',
      summary: 'Abgelehnte Codes, ein neues Smartphone oder fast verbrauchte Backup-Codes.',
      nodes: {
        what: {
          question: 'Was ist das Problem?',
          options: [
            'Die Codes meiner Authenticator-App werden abgelehnt',
            'Ich bekomme ein neues Smartphone',
            'Ich habe mein Smartphone verloren',
            'Ich habe die meisten meiner Backup-Codes verbraucht',
          ],
        },
        clock: {
          title: 'Korrigiere die Uhrzeit deines Smartphones',
          body: [
            'Die Codes hängen von der Uhrzeit ab. Stell Datum und Uhrzeit deines Smartphones auf automatisch und probiere den neuesten Code.',
            'Achte darauf, dass du den AVIkeep-Eintrag in deiner Authenticator-App abliest.',
          ],
        },
        newPhone: {
          title: 'Zieh die Zwei-Faktor-Authentifizierung um, solange du das alte Smartphone noch hast',
          body: [
            'Öffne **Einstellungen → Sicherheit & Authentifizierung** und wähle **Andere Authenticator-App verwenden**. Bestätige mit deinem Passwort und einem Code vom alten Smartphone und scanne dann den QR-Code mit dem neuen.',
            'Bewahre die neuen Backup-Codes auf: Die alten funktionieren nicht mehr.',
          ],
          action: 'Sicherheit & Authentifizierung öffnen',
        },
        lost: {
          question: 'Kannst du dich noch mit einem Backup-Code oder einem Passkey anmelden?',
          options: [
            'Ja',
            'Nein',
          ],
        },
        secure: {
          title: 'Richte dein neues Smartphone ein',
          body: [
            'Öffne direkt nach der Anmeldung **Einstellungen → Sicherheit & Authentifizierung**, wähle **Andere Authenticator-App verwenden** und scanne den QR-Code mit deinem neuen Smartphone.',
            'Die Codes auf dem verlorenen Smartphone funktionieren dann nicht mehr. Bewahre die neuen Backup-Codes auf: Auch die alten funktionieren nicht mehr.',
            'Überleg dir, an derselben Stelle einen Passkey hinzuzufügen: So kommst du auch ohne die Authenticator-App hinein.',
          ],
          action: 'Sicherheit & Authentifizierung öffnen',
        },
        stuck: {
          title: 'Nutze deinen Wiederherstellungsschlüssel',
          body: [
            'Wähle dort, wo die Anmeldeseite nach dem Code fragt, **Handy und Backup-Codes verloren?** Dein Passwort und dein Wiederherstellungsschlüssel zusammen schalten die Zwei-Faktor-Authentifizierung aus, sodass du dich anmelden und sie neu einrichten kannst.',
            'Auch keinen Wiederherstellungsschlüssel? Bitte den Administrator dieses Servers, die Zwei-Faktor-Authentifizierung für dich zurückzusetzen.',
          ],
        },
        codes: {
          title: 'Hol dir neue Backup-Codes',
          body: [
            'Öffne **Einstellungen → Sicherheit & Authentifizierung → Backup-Codes** und wähle **Backup-Codes neu generieren**. Du bestätigst mit deinem Passwort und einem Code aus deiner Authenticator-App.',
            'Die alten Codes funktionieren nicht mehr, sobald die neuen erstellt sind.',
          ],
          action: 'Sicherheit & Authentifizierung öffnen',
        },
      },
    },
    'upload': {
      title: 'Probleme beim Hochladen',
      summary: 'Wenn sich eine Datei nicht hochladen lässt.',
      nodes: {
        what: {
          question: 'Was steht in der Meldung?',
          options: [
            'Die Datei ist zu groß',
            'Hier ist nicht mehr genug Speicher frei',
            'Die Festplatte des Servers ist voll. Sag deinem Administrator Bescheid',
            'Es schlägt fehl oder bleibt mittendrin stehen',
          ],
        },
        tooLarge: {
          title: 'Die Datei ist größer als erlaubt',
          body: [
            'Eine Datei darf bis zu 10 GB haben, wenn deine Firma nichts anderes festgelegt hat.',
            'Teile ein sehr großes Archiv in mehrere Teile oder frag deinen Administrator.',
          ],
        },
        quota: {
          title: 'Schaffe Platz und versuch es dann noch einmal',
          body: [
            'Leere den **Papierkorb**: Was dort liegt, zählt noch mit, ebenso frühere Versionen von Dateien.',
            '**Lens → Aufräumen** findet doppelte, große und alte Dateien.',
          ],
          action: 'Space Lens öffnen',
        },
        diskFull: {
          title: 'Sag deinem Administrator Bescheid',
          body: [
            'Der Server hat für niemanden mehr Platz. Deine Dateien sind sicher.',
            'Sobald wieder Platz ist, starte das Hochladen noch einmal.',
          ],
        },
        network: {
          question: 'Schlägt es jedes Mal fehl, mit jeder Datei?',
          options: [
            'Nur manchmal oder bei einer großen Datei',
            'Jedes Mal, auch bei kleinen Dateien',
          ],
        },
        retry: {
          title: 'Versuch es mit einer stabilen Verbindung noch einmal',
          body: [
            'Lass den Tab bis zum Ende offen und den Computer nicht in den Ruhezustand gehen.',
            'Wähle dann dieselbe Datei noch einmal, wenn möglich ohne VPN oder Proxy. Eine große Datei macht dort weiter, wo sie stehen geblieben ist.',
          ],
        },
        always: {
          title: 'Vielleicht hat der Server ein Problem',
          body: [
            'Sieh zuerst auf der Statusseite nach. Ist dort alles grün, schick deinem Administrator die technischen Details von unten.',
          ],
          action: 'Statusseite öffnen',
        },
      },
    },
    'share-link': {
      title: 'Ein öffentlicher Link funktioniert nicht',
      summary: 'Für alle, die den Link erstellt haben, und für alle, die ihn bekommen haben.',
      nodes: {
        who: {
          question: 'Was ist los?',
          options: [
            'Jemand kann einen Link von mir nicht öffnen',
            'Ich kann einen Link nicht öffnen, den ich bekommen habe',
            'Ich kann keinen Link erstellen',
          ],
        },
        state: {
          question: 'Was steht neben dem Link?',
          hint: 'Deine Links findest du bei Dateien unter Geteilt → Öffentliche Links.',
          options: [
            'Aktiv',
            'Abgelaufen',
            'Aufgebraucht',
            'Wartet auf Freigabe',
            'Etwas anderes, oder er ist nicht da',
          ],
        },
        address: {
          title: 'Schick die Adresse noch einmal',
          body: [
            'Wähle **Link kopieren** und schick sie noch einmal, am besten in einer einfachen Nachricht. Manche Programme schneiden lange Adressen ab oder lassen weg, was nach dem # kommt, und dann öffnet sich der Link nicht.',
            'Fragt die Seite nach einem Passwort? Schick es auch, auf einem anderen Weg als den Link.',
          ],
        },
        renew: {
          title: 'Gib ihm mehr Zeit oder mehr Downloads',
          body: [
            'Wähle **Einstellungen des Links ändern** und setze ein späteres Enddatum oder eine höhere Zahl von Downloads. Die Adresse bleibt dieselbe.',
          ],
          action: 'Geteilte Links öffnen',
        },
        pending: {
          title: 'Ein Administrator muss ihn freigeben',
          body: [
            'Deine Firma will öffentliche Links sehen, bevor sie sich öffnen. Du erfährst es, sobald es entschieden ist.',
          ],
        },
        closed: {
          title: 'Tu, was in der Liste steht',
          body: [
            'Dort steht, warum ein Link geschlossen ist: Zum Beispiel braucht er ein Passwort, oder seine Datei liegt im Papierkorb. Setze das Passwort oder hol die Datei zurück.',
            'Ein entfernter Link lässt sich nicht zurückholen. Erstelle einen neuen.',
          ],
        },
        received: {
          title: 'Frag die Person, die ihn geschickt hat',
          body: [
            'Kopiere die ganze Adresse noch einmal, bis zum letzten Zeichen. Oft fehlt ein Teil davon.',
            'Sagt die Seite, dass der Link abgelaufen oder aufgebraucht ist, kann das nur die Person ändern, die ihn erstellt hat.',
          ],
        },
        create: {
          title: 'Deine Firma entscheidet über öffentliche Links',
          body: [
            'Sie kann sie abschalten, die Freigabe durch einen Administrator verlangen oder ein Passwort und ein Enddatum vorschreiben. Im Fenster zum Teilen steht, was für dich gilt.',
            'In einem Teamordner können nur Personen mit der Rolle **Darf verwalten** Links erstellen.',
          ],
        },
      },
    },
    'vault-access': {
      title: 'Der Tresor öffnet sich nicht',
      summary: 'Eine vergessene PIN, zu viele falsche Versuche oder Einträge, die du nicht findest.',
      nodes: {
        what: {
          question: 'Was ist das Problem?',
          options: [
            'Ich habe meine PIN vergessen',
            'Zu viele falsche PINs, oder die PIN ist abgeschaltet',
            'Er will einen Code aus meiner Authenticator-App, und ich habe keinen',
            'Er öffnet sich, aber es fehlen Einträge',
          ],
        },
        pin: {
          title: 'Setz die PIN zurück',
          body: [
            'Wähle **PIN vergessen?** und bestätige mit dem Passwort deines Kontos und, wenn du die Zwei-Faktor-Authentifizierung nutzt, mit einem Code aus deiner Authenticator-App.',
            'Danach wählst du eine neue PIN. Deine Einträge bleiben, wie sie sind, und der Tresor sperrt sich auf deinen anderen Geräten.',
          ],
          action: 'Tresor öffnen',
        },
        cooldown: {
          title: 'Warte oder setz die PIN zurück',
          body: [
            'Ab der 5. falschen PIN musst du warten: zuerst 1 Minute, dann jedes Mal doppelt so lang. In der Meldung steht, wann du es wieder versuchen kannst.',
            'Nach der 10. gilt die PIN nicht mehr. Wähle **Mit meinem Passwort zurücksetzen**, um eine neue festzulegen. Waren diese Versuche nicht von dir, ändere auch das Passwort deines Kontos.',
          ],
        },
        code: {
          title: 'Richte deine Authenticator-App neu ein',
          body: [
            'Der Tresor nimmt keine Backup-Codes. Melde dich stattdessen mit einem an und richte dann dein neues Telefon unter **Einstellungen → Sicherheit & Authentifizierung** ein. Ab dann öffnen seine Codes den Tresor.',
          ],
          action: 'Sicherheit öffnen',
        },
        missing: {
          title: 'Sieh in allen Ordnern nach',
          body: [
            'Wähle **Alle Ordner**, leere das Suchfeld und setze die Filter zurück.',
            'Gelöschte Einträge lassen sich nicht zurückholen. Hast du deinen Tresor früher exportiert, kannst du diese Datei importieren.',
            'Warnt der Tresor selbst, dass etwas fehlt oder geändert wurde? Dann akzeptiere es nicht, bevor du weißt, warum.',
          ],
        },
      },
    },
  },
}

export default de
