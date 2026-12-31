# The app's texts

One folder for each language (`en fr es de it pt tr ru`), one file for each part of the app. English decides
which texts exist. The type check stops when another language misses one:

```bash
cd frontend && npx tsc --noEmit -p .
```

## Change or correct a text

Find it by searching for its words in your language's folder, and change it there. The keys on the left stay as
they are. Words in double braces, such as `{{name}}`, are filled in by the app: keep them, spelled the same way,
wherever they belong in your sentence.

## Add a text

Add it under the same key, in the same file, in all 8 languages. If you can't write one of them well, copy the
English one and say so in the pull request.

## Write it like this

- **Short and plain.** Say what happens and what to do. No exclamation marks, no technical words where an everyday
  one exists. A button says what it does: "Delete", not "OK".
- **No plurals after a number**: "Files: {{n}}", not "{{n}} files". Languages count too differently.
- **How people are addressed:** French vous, Spanish tú, German du, Italian tu, Brazilian Portuguese você, Turkish
  siz, Russian вы. Older German texts still say "Sie": please change them when you touch them.
- **Typographic quotes and apostrophes** of the language: “ ” ’ in English, « » in French (with ordinary spaces
  inside), „ “ in German, «» in Spanish, Italian and Russian.

## Words that mean something particular

Use the same word everywhere.

| | fr | es | de | it | pt | tr | ru |
|---|---|---|---|---|---|---|---|
| Vault | Coffre | Bóveda | Tresor | Cassaforte | Cofre | Kasa | Сейф |
| confidential space | espace confidentiel | espacio confidencial | vertraulicher Bereich | spazio riservato | espaço confidencial | gizli alan | конфиденциальное пространство |
| team folder | dossier d'équipe | carpeta de equipo | Teamordner | cartella del team | pasta de equipe | ekip klasörü | командная папка |
| public link | lien public | enlace público | öffentlicher Link | link pubblico | link público | herkese açık bağlantı | публичная ссылка |
| recovery key | clé de récupération | clave de recuperación | Wiederherstellungsschlüssel | chiave di recupero | chave de recuperação | kurtarma anahtarı | ключ восстановления |
| two-factor authentication | authentification à deux facteurs | autenticación de dos factores | Zwei-Faktor-Authentifizierung | autenticazione a due fattori | autenticação de dois fatores | iki adımlı doğrulama | двухфакторная аутентификация |
| owner | propriétaire | propietario | Eigentümer | proprietario | proprietário | sahip | владелец |
| administrator | administrateur | administrador | Administrator | amministratore | administrador | yönetici | администратор |
| manager of a space | gestionnaire | quien gestiona | Verwalter | gestore | gerente | yönetici | управляющий |
| security number | numéro de sécurité | número de seguridad | Sicherheitsnummer | numero di sicurezza | número de segurança | güvenlik numarası | номер безопасности |
| Trash | corbeille | papelera | Papierkorb | cestino | lixeira | çöp kutusu | корзина |
| backup of the server | sauvegarde | copia de seguridad | Sicherung | backup | backup | yedek | резервная копия |

## Other texts

- Help articles: `frontend/src/data/help/` (English in `articles/`, the others in `i18n/<language>.ts`).
- Emails are in English: `backend/internal/email/`.

## A new language

Copy the `en` folder, translate it, and add the language to `Language`, `SUPPORTED_LANGUAGES` and `files` in
`index.ts`. The type check says what is still missing.
