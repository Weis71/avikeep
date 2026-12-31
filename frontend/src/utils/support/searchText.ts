// ─── Help search: words, per language ───────────────────────────────────────────
// Search compares canonical words: the query and every article are turned into
// the same small set of tokens, so "Mots de passe" finds "mot de passe" and
// "пароля" finds "пароль". Each language gets plain, predictable rules (no
// dictionary, nothing downloaded):
//
//   - lower case with the language's own rules (Turkish I/ı and İ/i);
//   - accents folded in the Latin-script languages, so "securite" finds
//     "sécurité" and "sifre" finds "şifre"; ё read as е in Russian;
//   - elision split in French and Italian (l’accès → accès) and Turkish
//     suffixes after an apostrophe dropped (2FA’yı → 2fa);
//   - multi-word terms merged into one token ("deux facteurs", "2FA" and
//     "two-factor" are all `mfa`), so a phrase matches as a unit;
//   - filler words dropped, a few synonyms joined, and a light stemmer that
//     only strips the most common plural, gender and case endings.
//
// Prefix and typo matching (search.ts) does the rest, which is why the stemmers
// can stay this light: "chiffr" already finds "chiffrement".
//
// English keeps exactly the rules it had before translations existed: the
// assistant's normalizer plus the help-specific synonyms below.

import type { Language } from '../../i18n'
import { STOPWORDS, normalizeText } from '../assistant/textNormalize'

export interface TextRules {
  /** Text as normalized words separated by single spaces, phrases already merged. */
  normalize(text: string): string
  isStopword(word: string): boolean
  /** The canonical form of one normalized word. */
  canonical(word: string): string
}

/** The canonical tokens of a text, filler words removed. */
export function tokenize(rules: TextRules, text: string): string[] {
  const out: string[] = []
  for (const word of rules.normalize(text).split(' ')) {
    if (!word || rules.isStopword(word)) continue
    const token = rules.canonical(word)
    if (token) out.push(token)
  }
  return out
}

// ─── English ────────────────────────────────────────────────────────────────────

// Help-specific vocabulary. Deliberately NOT the assistant's synonym table:
// that one maps "vault" to "encryption" and "plan" to "billing", which is right
// for routing a chat message and wrong for finding the Backup article about
// plans.
const EN_SYNONYMS: Record<string, string> = {
  pw: 'password', pwd: 'password', passwd: 'password', passcode: 'password', passwords: 'password',
  signin: 'login', logon: 'login', logged: 'login', logging: 'login', signup: 'register',
  remove: 'delete', erase: 'delete', destroy: 'delete', deleted: 'delete', deleting: 'delete',
  bin: 'trash', recycle: 'trash', undelete: 'restore', recovering: 'recover', recovery: 'recover',
  quota: 'storage', capacity: 'storage',
  org: 'organization', organisation: 'organization', organisations: 'organization', company: 'organization', business: 'organization', enterprise: 'organization',
  colour: 'color', colours: 'color',
  doc: 'document', docs: 'document', sheet: 'spreadsheet', sheets: 'spreadsheet', slide: 'presentation', slides: 'presentation', deck: 'presentation', ppt: 'presentation',
  decrypt: 'encrypt', decrypted: 'encrypt', decryption: 'encrypt', e2e: 'e2ee',
  glitch: 'bug', broken: 'bug',
  ticket: 'request', tickets: 'request', mail: 'email', emails: 'email',
  invoice: 'billing', pricing: 'billing', price: 'billing', payment: 'billing', subscription: 'billing', refund: 'billing',
  sharing: 'share', shared: 'share', shares: 'share',
  uploading: 'upload', uploaded: 'upload', uploads: 'upload',
  phones: 'phone', mobile: 'phone',
}

// The assistant's stopwords drop "help", "avikeep" and "app", which is what we
// want here as well, but also "back" and "out", which are not in its list and
// would otherwise flood results; plus a few question fillers.
const EN_EXTRA_STOPWORDS = new Set(['cant', 'cannot', 'dont', 'doesnt', 'isnt', 'wont', 'not', 'no', 'yes', 'ok', 'hi', 'hello', 'thanks', 'thank'])

function englishCanonical(raw: string): string {
  if (EN_SYNONYMS[raw]) return EN_SYNONYMS[raw]
  let t = raw
  if (t.length > 4 && t.endsWith('ies')) t = t.slice(0, -3) + 'y'
  else if (t.length > 4 && t.endsWith('s') && !t.endsWith('ss')) t = t.slice(0, -1)
  return EN_SYNONYMS[t] ?? t
}

const ENGLISH: TextRules = {
  normalize: normalizeText,
  isStopword: (w) => STOPWORDS.has(w) || EN_EXTRA_STOPWORDS.has(w),
  canonical: englishCanonical,
}

// ─── The other languages ────────────────────────────────────────────────────────

interface Spec {
  /** For toLocaleLowerCase. */
  locale: string
  /** Latin script: fold accents (é → e, ş → s, ü → u). */
  fold: boolean
  /** Turkish: "AVIkeep’in", "2FA’yı": the part after the apostrophe is a suffix. */
  suffixApostrophe?: boolean
  stopwords: string
  /**
   * Merged phrases: [words, token]. The words are normalized (folded, lower
   * case); a word ending in * matches any word starting with it.
   */
  phrases: [string, string][]
  /** Folded word → canonical word (stemmed afterwards like any other word). */
  synonyms: Record<string, string>
  stem(word: string): string
}

// Shared by every translated language: what people type whatever their
// language, including English terms on a translated screen.
const SHARED_PHRASES: [string, string][] = [
  ['2fa', 'mfa'], ['2 fa', 'mfa'], ['totp', 'mfa'], ['two factor*', 'mfa'], ['authenticator app', 'mfa'],
  ['e2e', 'e2ee'], ['end to end', 'e2ee'],
  ['e mail*', 'email'], ['sign in', 'login'], ['log in', 'login'], ['signin', 'login'],
  ['space lens', 'spacelens'],
]

const hasDigit = (w: string) => /\d/.test(w)

/** Strips the first matching ending, keeping at least `min` characters. */
function stripEnding(w: string, endings: string[], min: number): string {
  for (const e of endings) {
    if (w.length - e.length >= min && w.endsWith(e)) return w.slice(0, -e.length)
  }
  return w
}

const SPECS: Record<Exclude<Language, 'en'>, Spec> = {
  fr: {
    locale: 'fr',
    fold: true,
    stopwords: `le la les l un une des de du d au aux a et ou ni mais donc car ne pas plus que qu qui quoi quel quelle quels quelles
      ce cet cette ces c ca cela ceci il elle ils elles on je j me m moi mon ma mes tu te t toi ton ta tes nous notre nos vous votre vos
      leur leurs se s sa son ses y en dans sur sous par pour avec sans chez vers est sont etre ai as avons avez ont suis es etes
      fait faire peut peux pouvez puis comment pourquoi quand si oui non merci bonjour salut svp stp aide avikeep application appli
      tout tous toute toutes tres bien comme`,
    phrases: [
      ['mot de passe', 'motdepasse'], ['mots de passe', 'motdepasse'], ['mdp', 'motdepasse'],
      ['deux facteurs', 'mfa'], ['deux etapes', 'mfa'], ['double authentification', 'mfa'], ['a2f', 'mfa'],
      ['de bout en bout', 'e2ee'], ['cle d acces', 'passkey'], ['cles d acces', 'passkey'],
    ],
    synonyms: {
      password: 'motdepasse', passwords: 'motdepasse',
      connecter: 'connexion', connecte: 'connexion', connectee: 'connexion', connexions: 'connexion', login: 'connexion',
      effacer: 'supprimer', suppression: 'supprimer', supprime: 'supprimer', delete: 'supprimer',
      poubelle: 'corbeille', trash: 'corbeille',
      restauration: 'restaurer',
      partage: 'partager', partagee: 'partager', partages: 'partager', share: 'partager',
      telechargement: 'telecharger', download: 'telecharger',
      upload: 'televerser', uploader: 'televerser', televersement: 'televerser',
      crypter: 'chiffrement', cryptage: 'chiffrement', crypte: 'chiffrement', cryptee: 'chiffrement', chiffrer: 'chiffrement',
      vault: 'coffre', coffrefort: 'coffre',
      entreprise: 'organisation', societe: 'organisation', orga: 'organisation',
      quota: 'stockage', courriel: 'email', mail: 'email',
      ticket: 'demande', tickets: 'demande',
      facture: 'facturation', paiement: 'facturation', abonnement: 'facturation', tarif: 'facturation', prix: 'facturation',
    },
    stem(w) {
      if (w.length <= 3 || hasDigit(w)) return w
      if (w.length > 5 && w.endsWith('aux')) w = w.slice(0, -3) + 'al'
      else if (/[sx]$/.test(w)) w = w.slice(0, -1)
      // Feminine and past participle: chiffrée → chiffre → chiffr.
      if (w.length > 4 && w.endsWith('e')) w = w.slice(0, -1)
      if (w.length > 4 && w.endsWith('e')) w = w.slice(0, -1)
      // Infinitive and imperative: partager / partagez → partag.
      if (w.length > 5 && (w.endsWith('er') || w.endsWith('ez'))) w = w.slice(0, -2)
      return w
    },
  },
  es: {
    locale: 'es',
    fold: true,
    stopwords: `el la los las lo un una unos unas de del al a y e o u ni que quien cual cuales como donde cuando por para con sin
      en sobre entre mi mis tu tus su sus me te se le les nos os yo usted ustedes nosotros ella ellos ellas es son esta estan
      ser estar hay he ha has hemos han puedo puede puedes pueden hacer hago no si pero porque favor gracias hola ayuda avikeep
      app aplicacion muy mas ya este esto ese esa eso`,
    phrases: [
      ['dos factores', 'mfa'], ['doble factor', 'mfa'], ['dos pasos', 'mfa'],
      ['de extremo a extremo', 'e2ee'], ['clave de acceso', 'passkey'], ['claves de acceso', 'passkey'],
      ['llave de acceso', 'passkey'], ['llaves de acceso', 'passkey'],
      ['inicio de sesion', 'login'], ['iniciar sesion', 'login'], ['inicia sesion', 'login'],
      ['correo electronico', 'email'],
    ],
    synonyms: {
      correo: 'email', mail: 'email', password: 'contrasena',
      borrar: 'eliminar', suprimir: 'eliminar', delete: 'eliminar',
      compartido: 'compartir', compartida: 'compartir', share: 'compartir',
      cargar: 'subir', upload: 'subir', download: 'descargar',
      encriptar: 'cifrado', encriptado: 'cifrado', encriptacion: 'cifrado', cifrar: 'cifrado',
      vault: 'boveda', empresa: 'organizacion', cuota: 'almacenamiento',
      ticket: 'solicitud', tickets: 'solicitud', trash: 'papelera',
    },
    stem(w) {
      if (w.length <= 3 || hasDigit(w)) return w
      if (w.length > 5 && /[^aeiou]es$/.test(w)) w = w.slice(0, -2)
      else if (w.length > 4 && w.endsWith('s')) w = w.slice(0, -1)
      if (w.length > 4 && /[aeo]$/.test(w)) w = w.slice(0, -1)
      return w
    },
  },
  de: {
    locale: 'de',
    fold: true,
    stopwords: `der die das den dem des ein eine einer einen einem eines und oder aber doch nicht kein keine ich mich mir mein meine
      meinen meinem meiner du dich dir dein deine sie ihr ihre ihren ihnen es er wir uns unser euch wie was wo wann warum wer
      welche welcher welches kann kannst konnen konnte muss mussen will mochte ist sind war bin bist hat habe haben hast wird
      werden zu zum zur im in am an auf aus bei mit nach von vor fur uber unter um durch ohne bitte danke hallo hilfe avikeep
      app so auch noch nur schon mal da dann wenn ob als`,
    phrases: [
      ['zwei faktor*', 'mfa'], ['2 faktor*', 'mfa'], ['zwei schritt*', 'mfa'], ['zweifaktor*', 'mfa'],
      ['ende zu ende*', 'e2ee'],
    ],
    synonyms: {
      kennwort: 'passwort', password: 'passwort',
      einloggen: 'anmelden', login: 'anmelden', anmeldung: 'anmelden',
      entfernen: 'loschen', delete: 'loschen', mulleimer: 'papierkorb', trash: 'papierkorb',
      upload: 'hochladen', download: 'herunterladen', share: 'teilen',
      vault: 'tresor', firma: 'organisation', unternehmen: 'organisation',
      ticket: 'anfrage', tickets: 'anfrage', mail: 'email',
    },
    stem: (w) => (w.length <= 4 || hasDigit(w) ? w : stripEnding(w, ['ern', 'em', 'en', 'er', 'es', 'e', 's', 'n'], 4)),
  },
  it: {
    locale: 'it',
    fold: true,
    stopwords: `il lo la i gli le l un uno una di del dello della dei degli delle dell a al allo alla ai agli alle all da dal dallo
      dalla dai dagli dalle dall in nel nello nella nei negli nelle nell con su sul sullo sulla sui sugli sulle sull per tra fra
      e ed o od ma che chi cosa come dove quando perche non si no mi ti ci vi mio mia miei mie tuo tua tuoi tue suo sua suoi sue
      io tu lui lei noi voi loro sono ho hai ha abbiamo hanno posso puoi puo possono fare faccio essere questo questa quello
      quella aiuto avikeep app grazie ciao favore molto piu gia anche un quest`,
    phrases: [
      ['due fattori', 'mfa'], ['due passaggi', 'mfa'], ['doppia autenticazione', 'mfa'],
    ],
    synonyms: {
      accedere: 'accesso', login: 'accesso', entrare: 'accesso',
      cancellare: 'eliminare', delete: 'eliminare', trash: 'cestino',
      condivisione: 'condividere', condiviso: 'condividere', condivisa: 'condividere', share: 'condividere',
      caricamento: 'caricare', upload: 'caricare', scaricamento: 'scaricare', download: 'scaricare',
      crittografare: 'crittografia', crittografato: 'crittografia', crittografata: 'crittografia',
      cifratura: 'crittografia', cifrare: 'crittografia', criptare: 'crittografia',
      vault: 'cassaforte', portachiavi: 'cassaforte', azienda: 'organizzazione',
      ticket: 'richiesta', mail: 'email',
    },
    stem(w) {
      if (w.length <= 4 || hasDigit(w)) return w
      if (/zion[ei]$/.test(w)) return w.slice(0, -1)
      return /[aeiou]$/.test(w) ? w.slice(0, -1) : w
    },
  },
  pt: {
    locale: 'pt',
    fold: true,
    stopwords: `o a os as um uma uns umas de do da dos das em no na nos nas por pelo pela pelos pelas para pra com sem e ou mas que
      quem qual quais como onde quando porque nao sim eu me mim meu minha meus minhas voce voces seu sua seus suas ele ela eles
      elas nosso nossa se lhe ja mais muito isso isto esse essa este esta aquele aquela sao ser estar estou tem ter tenho posso
      pode podem fazer faco ajuda avikeep app aplicativo obrigado obrigada ola oi favor`,
    phrases: [
      ['dois fatores', 'mfa'], ['duas etapas', 'mfa'], ['de ponta a ponta', 'e2ee'],
      ['chave de acesso', 'passkey'], ['chaves de acesso', 'passkey'],
      ['fazer login', 'login'], ['iniciar sessao', 'login'],
    ],
    synonyms: {
      entrar: 'login', logar: 'login', password: 'senha',
      apagar: 'excluir', deletar: 'excluir', delete: 'excluir', lixo: 'lixeira', trash: 'lixeira',
      compartilhamento: 'compartilhar', compartilhado: 'compartilhar', partilhar: 'compartilhar', share: 'compartilhar',
      upload: 'enviar', carregar: 'enviar', download: 'baixar', transferir: 'baixar',
      criptografar: 'criptografia', criptografado: 'criptografia', cifrar: 'criptografia', encriptar: 'criptografia',
      vault: 'cofre', empresa: 'organizacao', ficheiro: 'arquivo',
      ticket: 'solicitacao', chamado: 'solicitacao', mail: 'email',
    },
    stem(w) {
      if (w.length <= 3 || hasDigit(w)) return w
      if (w.length > 5 && /[oa]es$/.test(w)) w = w.slice(0, -3) + 'ao'
      else if (w.length > 5 && w.endsWith('ais')) w = w.slice(0, -3) + 'al'
      else if (w.length > 4 && w.endsWith('s')) w = w.slice(0, -1)
      if (w.length > 4 && /[aeo]$/.test(w)) w = w.slice(0, -1)
      return w
    },
  },
  tr: {
    locale: 'tr',
    fold: true,
    suffixApostrophe: true,
    stopwords: `ve veya ile ya da de bu su o bir icin gibi ne nasil neden nerede hangi mi mu misin musun miyim muyum ben benim
      bana beni sen senin siz sizin bize biz onun var yok degil cok daha ama fakat ki eger lutfen tesekkurler merhaba yardim
      avikeep uygulama`,
    phrases: [
      ['iki adimli', 'mfa'], ['iki faktorlu', 'mfa'], ['iki asamali', 'mfa'],
      ['uctan uca', 'e2ee'], ['oturum ac*', 'giris'], ['gecis anahtar*', 'passkey'],
      // "parola" is as common as "şifre"; its forms (parolamı, parolayı) stem apart from the synonym.
      ['parola*', 'sifre'],
    ],
    synonyms: {
      parola: 'sifre', password: 'sifre', login: 'giris', oturum: 'giris',
      silmek: 'sil', silme: 'sil', delete: 'sil',
      paylasim: 'paylas', paylasmak: 'paylas', share: 'paylas',
      yukleme: 'yukle', yuklemek: 'yukle', upload: 'yukle', indirme: 'indir', indirmek: 'indir', download: 'indir',
      vault: 'kasa', sirket: 'kurulus', organizasyon: 'kurulus',
      bilet: 'talep', ticket: 'talep', mail: 'email',
    },
    stem(w) {
      if (w.length <= 4 || hasDigit(w)) return w
      const endings = ['larini', 'lerini', 'larin', 'lerin', 'lari', 'leri', 'lar', 'ler', 'iniz', 'unuz', 'imiz', 'umuz',
        'niz', 'nuz', 'ndan', 'nden', 'dan', 'den', 'tan', 'ten', 'nin', 'nun', 'yla', 'yle', 'nda', 'nde',
        'da', 'de', 'ta', 'te', 'la', 'le', 'yi', 'yu', 'ya', 'ye', 'ni', 'nu', 'na', 'ne', 'in', 'un', 'im', 'um',
        'i', 'u', 'a', 'e']
      return stripEnding(stripEnding(w, endings, 4), endings, 4)
    },
  },
  ru: {
    locale: 'ru',
    fold: false,
    stopwords: `и в во не что он она оно они я мы ты вы на с со как а то все так его ее их к у же бы по за от из о об для до при
      без над под мой моя мое мои мне меня мной ваш ваша ваше ваши вас вам вами свой своя свои это этот эта эти тот та те где
      когда почему зачем какой какая какие ли или но да нет есть быть был была были будет может можно могу нужно надо
      пожалуйста спасибо здравствуйте привет помощь помогите avikeep приложение очень уже еще тоже только`,
    phrases: [
      ['двухфакторн*', 'mfa'], ['двухэтапн*', 'mfa'], ['2фа', 'mfa'],
      ['сквозн*', 'e2ee'], ['электронн* почт*', 'почта'],
    ],
    synonyms: {
      email: 'почта', мейл: 'почта', password: 'пароль',
      войти: 'вход', логин: 'вход', login: 'вход', авторизация: 'вход',
      vault: 'сейф', компания: 'организация',
      тикет: 'обращение', заявка: 'обращение', ticket: 'обращение',
    },
    stem: (w) => (w.length <= 3 || hasDigit(w) ? w : stripEnding(w, [
      'иями', 'ями', 'ами', 'ией', 'иям', 'ием', 'иях', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими',
      'ой', 'ей', 'ий', 'ый', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие', 'ую', 'юю', 'ом', 'ем', 'ам', 'ям', 'ах', 'ях',
      'ов', 'ев', 'ью', 'ия', 'ии', 'ть', 'ти', 'ся', 'сь',
      'а', 'я', 'о', 'е', 'и', 'ы', 'у', 'ю', 'ь', 'й',
    ], 3)),
  },
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A phrase as a pattern over " word word " text: a leading space and a trailing
 * lookahead, so phrases right next to each other all match. A trailing * lets
 * the last word take any ending. No lookbehind: Safari before 16.4 rejects the
 * whole script at parse time if a regex literal uses one.
 */
function phrasePattern(words: string): RegExp {
  const parts = words.split(' ').map((w) => (w.endsWith('*') ? `${escapeRe(w.slice(0, -1))}\\S*` : escapeRe(w)))
  return new RegExp(` ${parts.join(' ')}(?= )`, 'g')
}

function rulesOf(spec: Spec): TextRules {
  const stop = new Set(spec.stopwords.split(/\s+/).filter(Boolean))
  const phrases = [...SHARED_PHRASES, ...spec.phrases].map(([words, token]) => [phrasePattern(words), ` ${token}`] as const)
  const canonicalCache = new Map<string, string>()
  return {
    normalize(text) {
      let t = text.toLocaleLowerCase(spec.locale).replace(/ß/g, 'ss')
      if (spec.suffixApostrophe) t = t.replace(/['’]\p{L}+/gu, '')
      t = spec.fold
        ? t.normalize('NFD').replace(/\p{M}+/gu, '').replace(/ı/g, 'i').replace(/œ/g, 'oe').replace(/æ/g, 'ae')
        : t.replace(/ё/g, 'е')
      // Anything that is not a letter or a digit separates words: hyphens,
      // punctuation, and the apostrophe of an elision (l’accès → l accès).
      t = ` ${t.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
      for (const [re, token] of phrases) t = t.replace(re, token)
      return t.replace(/\s+/g, ' ').trim()
    },
    // Single letters are articles and elided words (l, d, j); digits stay.
    isStopword: (w) => stop.has(w) || (w.length === 1 && !hasDigit(w)),
    canonical(word) {
      let c = canonicalCache.get(word)
      if (c === undefined) {
        const stemmed = spec.stem(spec.synonyms[word] ?? word)
        c = spec.synonyms[stemmed] ?? stemmed
        canonicalCache.set(word, c)
      }
      return c
    },
  }
}

const RULES = new Map<Language, TextRules>([['en', ENGLISH]])

/** The word rules for a language. */
export function textRules(lang: Language): TextRules {
  let rules = RULES.get(lang)
  if (!rules) {
    rules = rulesOf(SPECS[lang as Exclude<Language, 'en'>])
    RULES.set(lang, rules)
  }
  return rules
}
