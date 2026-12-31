package knowledge

import "strings"

// Questions in other languages. The articles and their keywords are English, so
// a question in French or Arabic would never share a word with them. This maps
// words of other languages to the English ones the articles are found by. It
// holds what people ask about: files, accounts and security, and what they want
// to do with them.
var conceptAliases = map[string]string{
	// ── French ────────────────────────────────────────────────────────────
	"fichier": "file", "fichiers": "file", "dossier": "folder", "dossiers": "folder",
	"mot": "password", "passe": "password", "motdepasse": "password",
	"compte": "account", "utilisateur": "user", "connexion": "login",
	"connecter": "login", "inscrire": "register", "inscription": "register",
	"securite": "security", "sécurité": "security", "sur": "secure",
	"chiffrement": "encryption", "chiffre": "encryption", "chiffrer": "encryption",
	"partager": "share", "partage": "share", "lien": "share",
	"telecharger": "download", "télécharger": "download", "televerser": "upload",
	"envoyer": "upload", "supprimer": "delete", "effacer": "delete",
	"restaurer": "restore", "corbeille": "trash", "stockage": "storage",
	"espace": "storage", "sauvegarde": "backup", "coffre": "vault",
	"cle": "key", "clé": "key", "clés": "key", "recuperation": "recovery",
	"récupération": "recovery", "parametres": "settings", "paramètres": "settings",
	"langue": "language", "facture": "billing", "paiement": "billing",
	"abonnement": "subscription", "aide": "support", "assistance": "support",
	"probleme": "problem", "problème": "problem", "erreur": "error",
	"notification": "notification", "confidentialite": "privacy",
	"confidentialité": "privacy", "appareil": "device", "appareils": "device",

	// ── Arabic (script) ───────────────────────────────────────────────────
	"ملف": "file", "ملفات": "file", "مجلد": "folder", "مجلدات": "folder",
	"كلمة": "password", "السر": "password", "المرور": "password",
	"حساب": "account", "حسابي": "account", "مستخدم": "user",
	"دخول": "login", "تسجيل": "login", "اشتراك": "subscription",
	"امان": "security", "أمان": "security", "الأمان": "security", "حماية": "security",
	"تشفير": "encryption", "مشفر": "encryption",
	"مشاركة": "share", "رابط": "share", "تحميل": "download", "تنزيل": "download",
	"رفع": "upload", "حذف": "delete", "مسح": "delete", "استعادة": "restore",
	"سلة": "trash", "المهملات": "trash", "تخزين": "storage", "مساحة": "storage",
	"نسخة": "backup", "احتياطية": "backup", "خزنة": "vault", "خزينة": "vault",
	"مفتاح": "key", "مفاتيح": "key", "استرداد": "recovery",
	"اعدادات": "settings", "إعدادات": "settings", "لغة": "language",
	"فاتورة": "billing", "دفع": "billing", "دعم": "support", "مساعدة": "support",
	"مشكلة": "problem", "خطا": "error", "خطأ": "error",
	"اشعار": "notification", "إشعار": "notification", "خصوصية": "privacy",
	"جهاز": "device", "اجهزة": "device", "أجهزة": "device",
	"التحقق": "mfa", "الثنائية": "mfa", "المصادقة": "mfa",

	// ── Moroccan Darija (Arabizi / Latin) ─────────────────────────────────
	// Darija borrows heavily from French for tech vocabulary, so much of the
	// French block above already covers it; these are the distinctly Darija
	// spellings people actually type.
	// ("compte" itself is already mapped in the French block above — Darija
	// borrows French tech vocabulary wholesale, so those entries do double duty.)
	"kelma": "password", "kalma": "password", "sirr": "password",
	"hsab": "account", "l7sab": "account",
	"molaf": "file", "fichi": "file", "dossi": "folder",
	"t7ded": "mfa", "n7ded": "mfa", "amane": "security", "aman": "security",
	"tachfir": "encryption", "chifra": "encryption",
	"partaji": "share", "telechargi": "download", "sifet": "upload",
	"m7a": "delete", "n7ayed": "delete", "rjje3": "restore", "rje3": "restore",
	"blasa": "storage", "khzana": "vault", "sarout": "key", "swaret": "key",
	"moshkil": "problem", "mochkil": "problem", "3awn": "support", "musa3ada": "support",
	"loga": "language", "lo3a": "language", "khlas": "billing", "flous": "billing",

	// ── Spanish ───────────────────────────────────────────────────────────
	"archivo": "file", "archivos": "file", "carpeta": "folder", "carpetas": "folder",
	"contraseña": "password", "cuenta": "account", "seguridad": "security",
	"cifrado": "encryption", "compartir": "share", "enlace": "share", "descargar": "download",
	"subir": "upload", "borrar": "delete", "eliminar": "delete", "papelera": "trash",
	"almacenamiento": "storage", "espacio": "storage", "copia": "backup", "clave": "key", "llave": "key",
	"recuperación": "recovery", "ajustes": "settings", "idioma": "language", "ayuda": "support",
	"sesión": "login", "dispositivo": "device", "código": "code", "códigos": "code",
	"boveda": "vault", "bóveda": "vault",

	// ── German ────────────────────────────────────────────────────────────
	"datei": "file", "dateien": "file", "ordner": "folder",
	"passwort": "password", "konto": "account", "sicherheit": "security",
	"verschlüsselung": "encryption", "teilen": "share", "herunterladen": "download",
	"hochladen": "upload", "löschen": "delete", "papierkorb": "trash",
	"speicher": "storage", "schlüssel": "key", "wiederherstellungsschlüssel": "recovery key",
	"einstellungen": "settings", "sprache": "language", "hilfe": "support",
	"anmelden": "login", "gerät": "device", "codes": "code",

	// ── Italian ───────────────────────────────────────────────────────────
	"cartella": "folder", "cartelle": "folder", "accesso": "login", "sicurezza": "security",
	"crittografia": "encryption", "condividere": "share", "collegamento": "share",
	"scaricare": "download", "caricare": "upload", "eliminare": "delete", "cancellare": "delete",
	"cestino": "trash", "archiviazione": "storage", "spazio": "storage", "chiave": "key",
	"recupero": "recovery", "impostazioni": "settings", "lingua": "language", "aiuto": "support",
	"dispositivi": "device", "codice": "code", "codici": "code", "cassaforte": "vault",

	// ── Portuguese ────────────────────────────────────────────────────────
	"arquivo": "file", "arquivos": "file", "ficheiro": "file", "ficheiros": "file", "pasta": "folder",
	"senha": "password", "conta": "account", "segurança": "security", "criptografia": "encryption",
	"compartilhar": "share", "partilhar": "share", "baixar": "download", "transferir": "download",
	"enviar": "upload", "excluir": "delete", "apagar": "delete", "lixeira": "trash", "lixo": "trash",
	"armazenamento": "storage", "espaço": "storage", "chave": "key", "recuperação": "recovery",
	"configurações": "settings", "definições": "settings", "ajuda": "support",
	"cofre": "vault",

	// ── Russian ───────────────────────────────────────────────────────────
	"файл": "file", "файлы": "file", "файлов": "file", "папка": "folder", "папку": "folder", "папки": "folder",
	"пароль": "password", "пароля": "password", "аккаунт": "account", "аккаунта": "account",
	"учетная": "account", "учетную": "account", "вход": "login", "войти": "login",
	"безопасность": "security", "шифрование": "encryption", "поделиться": "share", "ссылка": "share", "ссылку": "share",
	"скачать": "download", "загрузить": "upload", "удалить": "delete", "корзина": "trash", "корзину": "trash", "корзины": "trash",
	"хранилище": "storage", "место": "storage", "ключ": "key", "ключа": "key",
	"восстановления": "recovery", "восстановление": "recovery", "восстановить": "restore",
	"настройки": "settings", "язык": "language", "помощь": "support",
	"устройство": "device", "устройства": "device", "код": "code", "коды": "code", "сейф": "vault",
	"двухфакторная": "mfa", "двухфакторную": "mfa",

	// ── Turkish ───────────────────────────────────────────────────────────
	"dosya": "file", "dosyalar": "file", "dosyalari": "file", "klasör": "folder", "klasörü": "folder",
	"şifre": "password", "şifremi": "password", "şifresi": "password", "parola": "password", "parolami": "password",
	"hesap": "account", "hesabim": "account", "hesabimi": "account", "giriş": "login", "güvenlik": "security",
	"şifreleme": "encryption", "paylaş": "share", "paylaşmak": "share", "bağlanti": "share",
	"indir": "download", "indirmek": "download", "yükle": "upload", "yüklemek": "upload",
	"sil": "delete", "silmek": "delete", "çöp": "trash", "depolama": "storage", "alan": "storage",
	"anahtar": "key", "anahtari": "key", "anahtarimi": "key", "kurtarma": "recovery",
	"ayarlar": "settings", "dil": "language", "yardim": "support", "cihaz": "device",
	"kod": "code", "kodu": "code", "kodlari": "code", "kasa": "vault",

	// ── What people want to do, in all of them ────────────────────────────
	"changer": "change", "modifier": "change", "cambiar": "change", "ändern": "change", "cambiare": "change",
	"modificare": "change", "mudar": "change", "alterar": "change", "изменить": "change", "сменить": "change", "поменять": "change",
	"değiştir": "change", "değiştirmek": "change", "değiştirebilirim": "change", "değiştiririm": "change",
	"تغيير": "change", "اغير": "change", "غير": "change", "nbeddel": "change", "nbedel": "change",
	"perdu": "lost", "perdue": "lost", "perdido": "lost", "perdí": "lost", "perdida": "lost", "verloren": "lost", "perso": "lost",
	"perdi": "lost", "потерял": "lost", "потеряла": "lost", "kaybettim": "lost", "فقدت": "lost", "ضاع": "lost",
	"oublié": "forgot", "oublier": "forgot", "olvidé": "forgot", "olvidado": "forgot", "vergessen": "forgot", "dimenticato": "forgot",
	"esqueci": "forgot", "забыл": "forgot", "забыла": "forgot", "unuttum": "forgot", "نسيت": "forgot", "nsit": "forgot",
	"activer": "enable", "activar": "enable", "aktivieren": "enable", "attivare": "enable", "ativar": "enable", "включить": "enable", "etkinleştir": "enable", "تفعيل": "enable",
	"désactiver": "disable", "desactivar": "disable", "deaktivieren": "disable", "disattivare": "disable", "desativar": "disable", "отключить": "disable", "تعطيل": "disable",
	"nouveau": "new", "nouvelle": "new", "nuevo": "new", "nueva": "new", "neues": "new", "nuovo": "new", "nuova": "new", "novo": "new", "nova": "new", "новый": "new", "yeni": "new", "جديد": "new",
}

// latinFolds maps accented Latin letters to their ASCII base. Necessary
// because normalizeText's character filter knows no accents: without folding,
// "sécurité" would become "s curit ".
var latinFolds = strings.NewReplacer(
	"á", "a", "à", "a", "â", "a", "ä", "a", "ã", "a", "å", "a",
	"é", "e", "è", "e", "ê", "e", "ë", "e",
	"í", "i", "ì", "i", "î", "i", "ï", "i",
	"ó", "o", "ò", "o", "ô", "o", "ö", "o", "õ", "o",
	"ú", "u", "ù", "u", "û", "u", "ü", "u",
	"ý", "y", "ÿ", "y", "ñ", "n", "ç", "c", "ß", "ss", "œ", "oe", "æ", "ae",
	"ı", "i", "ğ", "g", "ş", "s", "\u0307", "", // İ in lower case is an i with a dot of its own
	"ё", "е",
)

func foldLatin(s string) string { return latinFolds.Replace(s) }

// foldedAliases is conceptAliases with every key run through the same folding
// the tokenizer applies, built once at init. Deriving it instead of hand-
// maintaining both spellings means a new accented alias can never be added in
// a form the tokenizer will never produce.
var foldedAliases map[string]string

func init() {
	foldedAliases = make(map[string]string, len(conceptAliases)*2)
	for k, v := range conceptAliases {
		foldedAliases[k] = v
		if f := foldLatin(k); f != k {
			foldedAliases[f] = v
		}
		if n := normalizeArabic(k); n != k {
			foldedAliases[n] = v
		}
	}
}

// applyConceptAliases rewrites recognized foreign-language tokens to the
// English concept word the help articles use, and drops Arabic function
// words. Tokens with no alias pass through untouched, so English queries
// behave exactly as before — this can only add matches, never remove them.
func applyConceptAliases(tokens []string) []string {
	out := make([]string, 0, len(tokens))
	for _, t := range tokens {
		if isArabicStopword(t) {
			continue
		}
		if mapped, ok := foldedAliases[t]; ok {
			out = append(out, strings.Fields(mapped)...)
			continue
		}
		out = append(out, t)
	}
	return out
}

// arabicStopwords are the highest-frequency Arabic function words. Without
// stripping these, an Arabic question is mostly particles and the scorer's
// ratio thresholds (see phraseMatchScore) get diluted by noise.
var arabicStopwords = map[string]struct{}{
	"في": {}, "من": {}, "الى": {}, "إلى": {}, "على": {}, "عن": {}, "مع": {},
	"هل": {}, "ما": {}, "ماذا": {}, "كيف": {}, "لماذا": {}, "متى": {}, "اين": {}, "أين": {},
	"هذا": {}, "هذه": {}, "ذلك": {}, "التي": {}, "الذي": {}, "و": {}, "او": {}, "أو": {},
	"انا": {}, "أنا": {}, "انت": {}, "أنت": {}, "هو": {}, "هي": {}, "نحن": {},
	"لا": {}, "نعم": {}, "ان": {}, "أن": {}, "كان": {}, "يكون": {}, "بعد": {}, "قبل": {},
	"عندي": {}, "عند": {}, "بش": {}, "باش": {}, "ديال": {}, "دي": {},
}

// stripArabicDiacritics removes harakat (fatha, damma, kasra, shadda, sukun,
// tanwin) and the tatweel elongation character. The same word typed with and
// without vowel marks must produce the same token, or retrieval silently
// misses — most users omit them, some keyboards insert them.
func stripArabicDiacritics(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		switch {
		case r >= 0x064B && r <= 0x0652: // harakat
		case r == 0x0640: // tatweel
		case r >= 0x0670 && r <= 0x0671: // superscript alef / alef wasla mark
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

// normalizeArabic folds the orthographic variants Arabic writers use
// interchangeably — أ/إ/آ→ا, ى→ي, ة→ه — so "حسابى" and "حسابي" are one token.
var arabicFolds = strings.NewReplacer(
	"أ", "ا", "إ", "ا", "آ", "ا", "ٱ", "ا",
	"ى", "ي", "ئ", "ي",
	"ة", "ه",
	"ؤ", "و",
)

func normalizeArabic(s string) string {
	return arabicFolds.Replace(stripArabicDiacritics(s))
}

// isArabicStopword reports whether an already-normalized token is an Arabic
// function word worth dropping before scoring.
func isArabicStopword(tok string) bool {
	_, ok := arabicStopwords[tok]
	return ok
}
