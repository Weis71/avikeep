// ─── Help Center in Turkish ───────────────────────────────────────────────────
// Text only, laid over the English articles and guides (see ../locale.ts): one
// entry per English article and guide, block by block and node by node, with
// the same numbers, limits and steps. Labels in **bold** are what this
// language's UI shows; screens that are still English-only keep the English
// label. `npm test` (tests/help-translations.test.ts) checks the shape.

import type { HelpTranslation } from '../locale'

const tr: HelpTranslation = {
  articles: {
    // ── Başlarken ──
    'tour-of-avikeep': {
      title: 'AVIkeep’e kısa bir bakış',
      summary: 'AVIkeep’in her bölümü ne işe yarar ve nerede bulunur.',
      blocks: [
        'AVIkeep, şirketinizin kendi sunucusunda çalışır. Bölümleri soldaki çubukta, telefonda ise ekranın altındadır.',
        [
          '**Dosyalar**: kendi dosyalarınız, ekip klasörleriniz ve başkalarının sizinle paylaştıkları.',
          '**Çalışma**: uçtan uca şifreli özel belgeler, tablolar ve sunumlar.',
          '**Kasa**: şifreleriniz, notlarınız ve tek kullanımlık kodlarınız ile üyesi olduğunuz gizli alanlar.',
          '**Lens**: depolama alanınızı neyin doldurduğu ve nelerin silinebileceği.',
          '**YZ**: izin verdiğinizde dosyalarınız ve belgeleriniz üzerinde çalışabilen bir asistan.',
          '**Yedek**: bilgisayarınızdaki klasörlerin şifreli yedekleri.',
        ],
        'Üstteki resminiz, **Ayarlar** ve **Yardım** bulunan bir menü açar. Sunucuyla ilgilenenler orada **Yönetim** bölümünü de bulur.',
      ],
      action: 'Dosyalara git',
      keywords: ['genel bakış', 'başlangıç', 'yeni', 'ürünler', 'gezinme', 'menü'],
    },
    'first-steps': {
      title: 'Önce ne yapmalı',
      summary: 'Erişiminizi asla kaybetmemeniz için birkaç dakika.',
      blocks: [
        [
          'İlk girişinizde kendi şifrenizi seçin. Hesabınızı açan yönetici dahil hiç kimse onu bilmemeli.',
          'Kurtarma anahtarınızı kâğıtta veya başka bir şifre yöneticisinde saklayın. Şifrenizi unutursanız Kasanızı ve özel belgelerinizi yalnızca bu anahtar açabilir.',
          '**Ayarlar → Güvenlik ve kimlik doğrulama** bölümünde iki adımlı doğrulamayı açın ve 10 yedek kodu güvenli bir yerde tutun.',
          'Aynı sayfada bir passkey ekleyin. Böylece parmak iziniz, yüzünüz veya cihazınızın PIN’i ile giriş yaparsınız.',
          'Dilinizi ve tarihlerin nasıl yazılacağını **Ayarlar → Dil** ve **Ayarlar → Bölge ve saat** bölümlerinde seçin.',
          '**Kasa** bölümünü bir kez açıp bir PIN belirleyin. Yalnızca sizin veya birkaç kişinin okuyabileceği şeylerin yeri orasıdır.',
        ],
      ],
      action: 'Güvenlik ayarlarını aç',
      keywords: ['kontrol listesi', 'kurulum', 'güvenlik', 'ilk adımlar', 'başlamak', 'ilk giriş', 'yeni hesap'],
    },
    // ── Hesap ──
    'update-your-profile': {
      title: 'Adınızı, fotoğrafınızı veya e-posta adresinizi değiştirin',
      summary: 'Hepsi profilinizdedir.',
      blocks: [
        [
          '**Ayarlar → Hesap profili** bölümünü açın.',
          '**Ad soyad** alanını düzeltip kaydedin.',
          'Resim için **Fotoğraf yükle** seçin; baş harflerinize dönmek için **Profil fotoğrafını kaldır** seçin.',
          'Yeni bir e-posta adresi için **Adresi değiştir** seçin. Onu bir kodla onaylarsınız.',
        ],
        'Sayfa ayrıca rolünüzü, hesap kimliğinizi ve hesabınızda son olanları gösterir.',
      ],
      action: 'Hesap profilini aç',
      keywords: ['avatar', 'resim', 'fotoğraf', 'ad', 'yeniden adlandır', 'profil', 'e-posta değiştir'],
    },
    'change-your-password': {
      title: 'Şifrenizi değiştirin',
      summary: 'Oturumunuz açıkken yeni bir şifre belirleyin.',
      blocks: [
        [
          '**Ayarlar → Güvenlik ve kimlik doğrulama** bölümünü açıp **Şifreyi değiştir** kısmını bulun.',
          'Şu anki şifrenizi, iki adımlı doğrulama açıksa doğrulama uygulamanızdaki kodu ve yeni şifreyi girin.',
          '**Şifreyi güncelle** seçin. Diğer cihazlarınızda oturum kapanır. Sakladığınız her şey ve kurtarma anahtarınız olduğu gibi kalır.',
        ],
        'Şifre en az 12 karakter olmalı ve tahmin edilmesi zor olmalıdır. Birbiriyle ilgisiz dört beş sözcük, özel karakterli kısa bir şifreden iyidir.',
        'Şu ankini mi unuttunuz? Giriş sayfasında kurtarma anahtarınızla **Şifrenizi mi unuttunuz?** seçeneğini kullanın.',
      ],
      action: 'Güvenliği aç',
      keywords: ['şifre değiştir', 'yeni şifre', 'güçlü şifre', 'kurallar'],
    },
    'forgot-password': {
      title: 'Şifremi unuttum',
      summary: 'Kurtarma anahtarınızla yenisini belirleyin. Hiçbir şey kaybolmaz.',
      blocks: [
        [
          'Giriş sayfasında **Şifrenizi mi unuttunuz?** seçin.',
          'E-posta adresinizi, kurtarma anahtarınızı ve yeni bir şifre girin.',
          'Yeni şifreyle giriş yapın.',
        ],
        'Dosyalarınız, Kasanız ve belgeleriniz olduğu gibi kalır. Tüm cihazlarınızda oturum kapanır. Kurtarma anahtarı çalışmaya devam eder; onu yine güvenli yerine koyun. İki adımlı doğrulama açık kalır.',
        'İkisi de yok mu? **Şifre gerekmez** işaretli bir passkey de işe yarar: onunla giriş yapın ve hemen **Ayarlar → Güvenlik ve kimlik doğrulama** bölümünde yeni bir kurtarma anahtarı oluşturun.',
        'Şifreniz, kurtarma anahtarınız veya böyle bir passkey yoksa bir yöneticiden şifrenizi sıfırlamasını isteyin. Dosyalarınız ve ekip klasörleriniz yerinde kalır. Ama Kasanızı, özel belgelerinizi, yapay zekâ konuşmalarınızı ve klasör yedeklerinizi artık kimse açamaz; onlara boş olarak yeniden başlarsınız.',
      ],
      action: 'Giriş için adım adım yardım',
      keywords: ['unuttum', 'kayıp şifre', 'sıfırlama', 'kurtarma', 'kilitlendi', 'yönetici şifreyi sıfırladı'],
    },
    'verify-your-email': {
      title: 'Yeni bir e-posta adresi kullanın',
      summary: 'Yeni adres, oraya gönderilen kodu girdiğinizde geçerli olur.',
      blocks: [
        [
          '**Ayarlar → Hesap profili** bölümünü açın, **Adresi değiştir** seçip yeni adresi girin.',
          'Oraya gönderilen 6 haneli kodu aynı sayfada girin.',
        ],
        'O zamana kadar hiçbir şey değişmez: eski adresle giriş yaparsınız. Bir kod 10 dakika geçerlidir; **Kodu yeniden gönder** yenisini gönderir. Kimsenin onaylamadığı bir değişiklik 24 saat sonra kendiliğinden sona erer.',
        'Bu sunucu e-posta gönderemiyorsa kod yalnızca sunucunun günlüğündedir. Yöneticiden isteyin. Bir yönetici adresinizi sizin yerinize de değiştirebilir.',
      ],
      action: 'Hesap profilini aç',
      keywords: ['doğrulama', 'doğrula', 'kod', 'e-postayı onayla', 'e-posta değiştir', 'yeni e-posta'],
    },
    'download-your-data': {
      title: 'Hakkınızda neyin saklandığını görün veya ayrılın',
      summary: 'Sunucunun hakkınızda bildiklerini indirin; hesabınız kapatılınca ne olacağını öğrenin.',
      blocks: [
        '**Ayarlar → Veri ve gizlilik → Verilerimi indir**; hesabınızı, girişlerinizi ve oturumlarınızı, depolama alanınızı ve Kasanızda kaç öğe olduğunu içeren bir dosya kaydeder. İçinde dosya ve sır yoktur: dosyaları **Dosyalar** bölümünden, şifrelerinizi Kasadaki **İçe/Dışa Aktar** ile indirin.',
        'Hesabınız şirketinize ait olduğu için onu kendiniz silemezsiniz. Bir yöneticiden isteyin. Dosyalarınızın silinmesine veya ekip klasörü olarak kalmasına o karar verir. Kasanız, özel belgeleriniz, yapay zekâ konuşmalarınız ve klasör yedekleriniz her zaman hesapla birlikte silinir; hâlâ gerekenleri önceden kaydedin.',
      ],
      action: 'Veri ve gizliliği aç',
      keywords: ['dışa aktar', 'kvkk', 'veri kopyası', 'hesabı sil', 'hesabı kapat', 'şirketten ayrılmak'],
    },
    'login-history': {
      title: 'Hesabınızın nerede kullanıldığını görün',
      summary: 'Tanımadığınız bir şeyi fark etmek için son girişleri ve erişimleri kontrol edin.',
      blocks: [
        '**Ayarlar → Veri ve gizlilik → Giriş ve Erişim Geçmişi** hesabınıza yapılan girişleri ve erişimleri, her birinin en son ne zaman görüldüğüyle birlikte listeler.',
        'Bir şey yanlış görünüyorsa: Şifrenizi değiştirin, tanımadığınız oturumları **Ayarlar → Güvenlik ve kimlik doğrulama → Etkin oturumlar** bölümünden kapatın ve iki adımlı doğrulamayı açın.',
      ],
      action: 'Veri ve gizliliği aç',
      keywords: ['geçmiş', 'etkinlik', 'girişler', 'erişim kaydı', 'cihazlar', 'şüpheli'],
    },
    // ── Güvenlik ve oturum açma ──
    'how-encryption-works': {
      title: 'İki tür depolama ve kimin neyi okuyabileceği',
      summary: 'Sıradan dosyaları şirketiniz yönetebilir. Gizli olanları anahtarı olmayan hiç kimse açamaz.',
      blocks: [
        [
          '**Dosyalar ve ekip klasörleri** sunucunun disklerinde, sunucunun elindeki anahtarlarla şifrelenir. Böylece şirketiniz onları yönetebilir, geri getirebilir ve yedekleyebilir. Bir yönetici onları açabilir; ama yalnızca bir gerekçeyle, sınırlı bir süre için ve bu kaydedilir.',
          '**Kasa, gizli alanlar, Çalışma alanı belgeleri, yapay zekâ konuşmaları ve klasör yedekleri** gönderilmeden önce tarayıcınızda kilitlenir (uçtan uca şifreleme). Sunucu onları saklar ama okuyamaz, yönetici de okuyamaz.',
        ],
        'Maaşlar, sözleşmeler veya personel dosyaları gibi yalnızca sizin ya da birkaç kişinin okuyabileceği şeylerin yeri Kasa veya bir gizli alandır.',
        'Şifrenizi, kurtarma anahtarınızı ve **Şifre gerekmez** işaretli tüm passkey’lerinizi kaybederseniz uçtan uca şifreli olanları bir daha kimse açamaz. Yönetici için bile bir arka kapı yoktur.',
        'Bir sınır kalır: bu uygulamayı da sunucu gönderir. Sunucuyu elinde tutan kişi uygulamayı değiştirebilir; bu yüzden yalnızca güvendiğiniz kişilerin işlettiği bir sunucuyu kullanın.',
      ],
      action: 'Yöneticilerin neleri görebildiğine bakın',
      keywords: ['şifreleme', 'uçtan uca', 'gizlilik', 'güvenlik', 'anahtarlar', 'dosyalarımı kim görebilir'],
    },
    'turn-on-two-factor': {
      title: 'İki adımlı doğrulamayı açın',
      summary: 'Giriş yaparken şifrenizin yanında telefonunuzdan bir kod da istensin.',
      blocks: [
        [
          '**Ayarlar → Güvenlik ve kimlik doğrulama** sayfasını açın.',
          '**İki adımlı doğrulama** altında **2FA’yı kur** seçeneğini seçin. AVIkeep şifrenizi bir kez daha isteyebilir.',
          'QR kodunu bir doğrulama uygulamasıyla tarayın veya gizli anahtarı uygulamaya yazın.',
          'Bitirmek için uygulamanın gösterdiği 6 haneli kodu girin.',
          '10 yedek kodunuzu telefonunuzdan uzakta, güvenli bir yerde saklayın.',
        ],
        'Daha sonra kapatmak için şifreniz ve uygulamadan bir kod ya da bir yedek kod ile onaylarsınız. Yeni bir telefon için bunun yerine **Başka bir doğrulama uygulaması kullan** seçeneğini seçin.',
      ],
      action: 'Güvenlik ve kimlik doğrulamayı aç',
      keywords: ['2fa', 'iki adımlı', 'iki faktörlü', 'mfa', 'doğrulama uygulaması', 'authenticator', 'totp', 'google authenticator', 'otp', 'kod', 'kurulum', '2FA kurulumu'],
    },
    'backup-codes': {
      title: 'Yedek kodlarınızı kullanın ve yenileyin',
      summary: 'Doğrulama uygulamanız yanınızda olmadığında giriş yapmanızı sağlayan tek kullanımlık kodlar.',
      blocks: [
        'İki adımlı doğrulamayı açtığınızda 10 yedek kod alırsınız. Her biri, uygulamanızdaki bir kodun yerine bir kez çalışır.',
        '**Ayarlar → Güvenlik ve kimlik doğrulama → Yedek kodlar** kaç kodunuz kaldığını gösterir. Yeni bir set almak için **Yedek kodları yeniden oluştur** seçeneğini seçin: Şifreniz ve bir kod ile onaylarsınız, eski kodlar hemen çalışmaz hale gelir.',
      ],
      action: 'Güvenlik ve kimlik doğrulamayı aç',
      keywords: ['yedek kodlar', 'kurtarma kodları', 'kayıp telefon', '2fa kodları', 'tek kullanımlık'],
    },
    'lost-two-factor-device': {
      title: 'Doğrulama uygulamamın olduğu telefonu kaybettim',
      summary: 'Yedek kod, passkey veya kurtarma anahtarınızla yeniden girin, sonra yeni telefonunuzu ayarlayın.',
      blocks: [
        [
          'Giriş sayfasında uygulamadaki kod yerine bir yedek kod girin. Her biri bir kez geçerlidir. Ya da bir passkey ile giriş yapın.',
          'Yedek kodunuz ve passkey’iniz yok mu? Giriş sayfasında **Telefonunuzu ve yedek kodlarınızı mı kaybettiniz?** seçin. Şifreniz ve kurtarma anahtarınız birlikte iki adımlı doğrulamayı kapatır ve passkey’lerinizi kaldırır.',
          'Giriş yaptıktan sonra **Ayarlar → Güvenlik ve kimlik doğrulama** bölümünü açıp yeni telefonda iki adımlı doğrulamayı ayarlayın; hâlâ açıksa **Başka bir doğrulama uygulaması kullan** seçeneğini kullanın. Eski telefonun kodları artık çalışmaz.',
        ],
        'Kurtarma anahtarı kaybolan bir şeyin yerini tutar, iki şeyin değil. Anahtar sizde yoksa veya onu az önce unutulan bir şifre için kullandıysanız bir yöneticiden iki adımlı doğrulamayı sıfırlamasını isteyin. Bu, uçtan uca şifreli hiçbir şeyi açmaz.',
      ],
      action: 'Adım adım yardım al',
      keywords: ['kayıp telefon', 'yeni telefon', 'çalınan telefon', 'kod alamıyorum', 'sıfırlama'],
    },
    'passkeys': {
      title: 'Passkey ile giriş yapın',
      summary: 'Şifre yerine parmak iziniz, yüzünüz veya bir güvenlik anahtarı.',
      blocks: [
        [
          '**Ayarlar → Güvenlik ve kimlik doğrulama → Passkey’ler** bölümünü açıp **Passkey ekle** seçin.',
          'İstenirse şifrenizle onaylayın, sonra cihazınızın söylediklerini izleyin.',
          'Bir dahaki sefere giriş sayfasında **Passkey ile giriş yap** seçin. E-posta adresi de kod da gerekmez.',
        ],
        'En fazla 10 passkey’iniz olabilir, örneğin her cihaz için bir tane. **Şifre gerekmez** işaretli bir passkey, özel belgelerinizi de şifreniz olmadan açar.',
        'Bir cihazı elden çıkarırken passkey’ini kaldırın. Onunla açılan oturumlar hemen sona erer.',
      ],
      action: 'Güvenliği aç',
      keywords: ['passkey', 'parmak izi', 'yüz', 'güvenlik anahtarı', 'şifresiz', 'windows hello', 'passkey kurulumu'],
    },
    'recovery-key': {
      title: 'Kurtarma anahtarınız',
      summary: 'Şifrenizi unutursanız Kasanızı ve özel belgelerinizi açar.',
      blocks: [
        [
          'İlk girişinizde tarayıcınızda oluşturulur. Sunucu onu hiç görmez; bu yüzden kimse size yeniden gönderemez.',
          'Kâğıtta veya başka bir şifre yöneticisinde, şifrenizden ayrı bir yerde saklayın.',
          'Kaybolan tek bir şeyin yerini tutar: unutulan bir şifrenin veya şifrenizle birlikte kaybolan bir telefonun. Sonrasında da çalışmaya devam eder.',
        ],
        'Kaybettiniz ama şifrenizi hâlâ biliyor musunuz? **Ayarlar → Güvenlik ve kimlik doğrulama** bölümünde **Yeni kurtarma anahtarı oluştur** seçin. Yenisini kaydedene kadar eski anahtar çalışır.',
      ],
      action: 'Güvenliği aç',
      keywords: ['kurtarma anahtarı', 'kayıp anahtar', 'yeni anahtar'],
    },
    'active-sessions': {
      title: 'Diğer cihazlarda oturumu kapatın',
      summary: 'Nerede oturum açtığınızı görün ve tanımadıklarınızı sonlandırın.',
      blocks: [
        '**Ayarlar → Güvenlik ve kimlik doğrulama → Etkin oturumlar**, hesabınızda oturum açık olan cihazları ve sunucu biliyorsa nerede olduklarını gösterir.',
        'Birini **Oturumu sonlandır** ile, diğerlerinin hepsini bir kerede **Diğer her yerde oturumu kapat** ile sonlandırın. Tanımadığınız biri varsa şifrenizi de değiştirin.',
      ],
      action: 'Güvenliği aç',
      keywords: ['oturumlar', 'cihazlar', 'her yerden çıkış', 'sonlandır', 'kayıp bilgisayar'],
    },
    'suspicious-sign-in': {
      title: 'Yanlış şifreler ve kilitlenen giriş',
      summary: 'Başarısız denemelerden sonra ne olur ve bunlar sizin değilse ne yapmalısınız.',
      blocks: [
        [
          'Art arda 5 yanlış denemeden sonra, bu sunucu e-posta gönderebiliyorsa bir e-posta alırsınız.',
          '10 denemeden sonra giriş 15 dakika kapanır.',
          'Yakın zamanda giriş yaptığınız yerde başkalarının yanlış denemeleri sizi dışarıda bırakamaz.',
        ],
        'Bu denemeler sizin değil miydi? O hâlde biri e-posta adresinizi biliyor ve tahmin ediyor. Şifrenizi değiştirin, diğer cihazlarda oturumu kapatın ve iki adımlı doğrulamayı açın.',
      ],
      action: 'Güvenliği aç',
      keywords: ['kilitlendi', 'çok fazla deneme', 'uyarı e-postası', 'saldırı', 'şüpheli etkinlik'],
    },
    'stay-safe-from-phishing': {
      title: 'Dolandırıcılığı ve sahte mesajları tanıyın',
      summary: 'Size yardım etmek için kimsenin bilmesi gerekmeyenler.',
      blocks: [
        'Size yardım etmek için hiç kimsenin şifrenize, kurtarma anahtarınıza, yedek kodlarınıza, iki adımlı doğrulama kodlarınıza veya Kasa PIN’inize ihtiyacı yoktur: ne bu sunucunun yöneticisinin ne de AVIkeep’te çalıştığını söyleyen birinin. Bunları asla paylaşmayın.',
        [
          'Yalnızca normalde kullandığınız AVIkeep adresinde giriş yapın. Şifrenizi yazmadan önce adresi kontrol edin.',
          'Sizi aceleyle harekete geçmeye zorlayan mesajlara şüpheyle yaklaşın.',
          'Bir mesajın gerçek olduğundan emin değil misiniz? Mesajı yanıtlamadan, bu sunucunun yöneticisine yüz yüze veya telefonla sorun.',
        ],
      ],
      action: 'Güvenlik ve kimlik doğrulamayı aç',
      keywords: ['oltalama', 'phishing', 'dolandırıcılık', 'sahtekarlık', 'sahte e-posta', 'kimlik taklidi', 'sosyal mühendislik'],
    },
    'what-administrators-can-see': {
      title: 'Yöneticiler neleri görebilir, neleri göremez',
      summary: 'Bu sunucuyla ilgilenenlerin okuyabildikleri ve onlara kapalı kalanlar.',
      blocks: [
        'Onlara kapalı olanlar:',
        [
          'Kasanız ve içindekilerin adları.',
          'Üyesi olmadıkları gizli alanlar: adlar, dosyalar ve notlar.',
          'Çalışma alanındaki özel belgeleriniz, yapay zekâ konuşmalarınız ve klasörlerinizin yedekleri.',
          'Şifreniz, PIN’iniz ve kurtarma anahtarınız. Bunlar tarayıcınızdan hiç çıkmaz.',
        ],
        'Onlara açık olanlar:',
        [
          'Bir gerekçeyle açtıkları dosyalar ve ekip klasörleri. Bunlar kendi dosyalarınızsa kimin, neden açtığını hemen öğrenirsiniz. Şirketiniz bunu kişisel dosyalar için kapatabilir de.',
          'Denetim kaydı: kimin nereden giriş yaptığı ve kimin neyi yüklediği, açtığı, paylaştığı veya sildiği.',
          'Adınız, adresiniz, rolünüz ve gruplarınız, ne kadar depolama alanı kullandığınız ve kaç gizli alan olduğu.',
          'Office düzenleyicisinde açtığınız belgeler: bunları sunucunun kendisi okuyabilir.',
        ],
        'Bir yönetici şifrenizi sıfırlayıp sizin adınıza giriş yapabilir. Bunu fark edersiniz: bir mesaj alırsınız, kendi şifreniz çalışmaz olur ve denetim kaydına yazılır. Uçtan uca şifreli olanlar o zaman bile kapalı kalır.',
      ],
      keywords: ['gizlilik', 'yönetici', 'erişim', 'yönetici dosyalarımı görebilir mi', 'dosya adları', 'güven', 'casusluk'],
    },
    // ── Dosyalar ──
    'upload-files': {
      title: 'Dosya ve klasör yükleyin',
      summary: 'Sayfaya bırakın veya Yükle düğmesini kullanın.',
      blocks: [
        [
          '**Dosyalar** bölümünü açıp ait oldukları klasöre gidin.',
          'Dosyaları veya klasörleri sayfaya bırakın ya da **Yükle** seçip ardından **Dosya yükle** veya **Klasör yükle** seçin.',
          'Bir ad zaten varsa **İkisini de tut**, **Değiştir** veya **Atla** seçin. **Değiştir** seçildiğinde eski dosya önceki sürüm olarak saklanır.',
        ],
        'Bağlantı koparsa yükleme kaldığı yerden sürer. Şirketiniz başka bir sınır koymadıysa bir dosya en fazla 10 GB olabilir.',
        'Maaşlar, sözleşmeler ve diğer gizli şeylerin yeri burası değil, **Kasa** içindeki bir gizli alandır.',
      ],
      action: 'Dosyalara git',
      keywords: ['yükle', 'dosya ekle', 'sürükle bırak', 'klasör', 'büyük dosya', 'devam ettir'],
    },
    'organize-files': {
      title: 'Dosyalarınızı düzenli tutun',
      summary: 'Klasörler, taşıma, kopyalama, yeniden adlandırma ve favoriler.',
      blocks: [
        [
          '**Yeni klasör**, bulunduğunuz yerde bir klasör oluşturur.',
          'Bir dosyanın veya klasörün menüsünde **Taşı**, **Kopyala** ve **Yeniden adlandır** vardır. Birkaçı için aynı anda yapmak üzere önce onları seçin.',
          '**Favorilere ekle**, çabuk bulmanız için bir öğeyi **Favoriler** bölümüne koyar.',
        ],
        'Bir öğeyi başka bir yere, örneğin kendi dosyalarınızdan bir ekip klasörüne taşımak paylaşımını ve herkese açık bağlantılarını sona erdirir. Bundan sonra yeni yerdeki kişilerin erişimi olur.',
      ],
      action: 'Dosyalara git',
      keywords: ['taşı', 'kopyala', 'yeniden adlandır', 'klasör', 'favori', 'düzenle', 'birkaçını seç'],
    },
    'find-files': {
      title: 'Bir dosya bulun',
      summary: 'Ada göre arayın veya tek bir dosya türüne bakın.',
      blocks: [
        'Üstteki arama alanına adın bir kısmını yazın. Kendi dosyalarınızda, ekip klasörlerinizde ve sizinle paylaşılanlarda arar.',
        'Solda tüm belgeleri, görselleri, videoları veya ses dosyalarını da listeleyebilirsiniz. **Favoriler** bölümünde yıldızladıklarınız bulunur.',
        'Arama yalnızca adlara bakar, dosyaların içinde yazılanlara bakmaz.',
      ],
      action: 'Dosyalara git',
      keywords: ['ara', 'bul', 'filtrele', 'tür', 'belgeler', 'fotoğraflar', 'videolar', 'kayıp dosya'],
    },
    'preview-and-download': {
      title: 'Bir dosyaya bakın veya indirin',
      summary: 'Burada açın veya bilgisayarınıza kaydedin.',
      blocks: [
        'Bakmak için bir dosyaya tıklayın. Resimler, videolar, sesler, PDF ve metin dosyaları burada açılır; diğerlerini indirebilirsiniz.',
        'Bir dosyanın veya klasörün menüsündeki **İndir**, onu bilgisayarınıza kaydeder. Bir klasör veya seçilen birkaç dosya tek bir ZIP dosyası olarak gelir.',
        '**Ayrıntılar**; boyutu, yeri, en son kimin değiştirdiğini, önceki sürümleri ve dosyaya ne olduğunu gösterir.',
      ],
      action: 'Dosyalara git',
      keywords: ['önizleme', 'aç', 'görüntüle', 'indir', 'kaydet', 'zip', 'ayrıntılar', 'video', 'pdf'],
    },
    'delete-and-restore': {
      title: 'Dosyaları silin ve geri alın',
      summary: 'Silinen dosyalar tamamen yok olmadan önce çöp kutusunda bekler.',
      blocks: [
        '**Çöp kutusuna taşı**, bir dosyayı veya klasörü **Çöp kutusu** bölümüne koyar. Orada kimse açamaz ve herkese açık bağlantıları çalışmaz olur.',
        'Geri almak için çöp kutusunu açıp **Geri yükle** seçin. Paylaşımı ve bağlantılarıyla birlikte yerine döner.',
        'Şirketiniz başka bir süre seçmediyse öğeler çöp kutusunda 30 gün kalır ve o zamana kadar alan kaplar. **Kalıcı olarak sil** alanı hemen boşaltır.',
        'Kalıcı olarak silinenler buradan geri alınamaz. Yalnızca tüm sunucunun bir yedeğinde hâlâ bulunabilir.',
        'Her ekip klasörünün kendi çöp kutusu vardır. Onu üstteki **Kimin çöp kutusu** alanından seçin.',
      ],
      action: 'Çöp kutusunu aç',
      keywords: ['sil', 'çöp kutusu', 'geri yükle', 'kurtar', 'çöp kutusunu boşalt', 'yanlışlıkla silindi'],
    },
    'import-from-another-cloud': {
      title: 'Dosyalarınızı başka bir buluttan getirin',
      summary: 'Bütün bir klasörü veya bir ZIP dosyasını içindekilerle birlikte içe aktarın.',
      blocks: [
        [
          'Dosyalarınızı Google Drive, Dropbox veya başka bir hizmetten indirin ya da o hizmetin bilgisayarınızda tuttuğu klasörü kullanın.',
          'Ait oldukları klasöre gidip **İçe aktar** seçin.',
          '**Bir klasör** veya **Bir ZIP dosyası** seçin, bulunanlara bakın ve **İçe aktarmayı başlat** seçin.',
        ],
        'İçindeki klasörler olduğu gibi kalır. Sonunda bir rapor, içe aktarılamayan her dosyayı ve nedenini listeler. Eski yerde hiçbir şey silinmez.',
      ],
      action: 'Dosyalara git',
      keywords: ['google drive', 'dropbox', 'onedrive', 'mega', 'nextcloud', 'taşıma', 'içe aktar', 'zip'],
    },
    'file-versions': {
      title: 'Dosyanın önceki bir sürümüne dönün',
      summary: 'Bir dosya değiştirildiğinde önceki saklanır.',
      blocks: [
        [
          'Dosyanın menüsünü açıp **Ayrıntılar**, ardından **Sürümler** seçin.',
          'Önceki bir sürümü indirin veya geri getirin. O zaman şu anki dosya da önceki bir sürüm olur.',
        ],
        'Genellikle son 10 sürüm saklanır; şirketiniz başka bir sayı belirleyebilir. Bunlar depolama alanınızdan sayılır ve tek tek kalıcı olarak silebilirsiniz.',
      ],
      action: 'Dosyalara git',
      keywords: ['sürüm', 'önceki sürüm', 'geçmiş', 'üzerine yazıldı', 'değiştirildi', 'geri al'],
    },
    'team-folders': {
      title: 'Ekip klasörleri',
      summary: 'Tek bir kişiye değil, şirkete ait klasörler.',
      blocks: [
        'Sizinkiler solda, **Ekip klasörleri** altındadır. Biri ayrıldığında içindekiler kalır ve kendi depolama sınırları vardır.',
        [
          '**Görüntüleyebilir**: açma ve indirme.',
          '**Düzenleyebilir**: ayrıca yükleme, değiştirme ve çöp kutusuna taşıma.',
          '**Yönetebilir**: ayrıca erişim verme, herkese açık bağlantı oluşturma ve kalıcı olarak silme.',
        ],
        'Yeni bir ekip klasörünü bir yönetici oluşturur ve klasörün yöneticilerini de belirler. Kimin gireceğine sonra onlar **Paylaş** ile karar verir.',
        'Yöneticiler ekip klasörlerini bir gerekçeyle açabilir. Maaşlar ve diğer gizli şeyler için **Kasa** içindeki bir gizli alanı kullanın.',
      ],
      action: 'Dosyalara git',
      keywords: ['ekip', 'ortak klasör', 'grup klasörü', 'bölüm', 'şirket klasörü', 'roller', 'izinler'],
    },
    // ── Paylaşım ──
    'share-a-secure-link': {
      title: 'Dışarıdan birine herkese açık bağlantı gönderin',
      summary: 'Bağlantıya sahip olan, dosyayı veya klasörü hesap olmadan açabilir.',
      blocks: [
        [
          'Dosyanın veya klasörün menüsünü açıp **Paylaş**, ardından **Herkese açık bağlantılar** seçin.',
          '**Yeni bağlantı** seçin. Bir şifre, bir bitiş tarihi ve bir indirme sayısı belirleyebilir ya da yalnızca görüntülemeye izin verebilirsiniz.',
          '**Bağlantı oluştur** seçin, adresi kopyalayıp gönderin.',
        ],
        'Bir bağlantı, iletildiği herkes için çalışır. Bir şifre ve bitiş tarihi belirleyin; şifreyi bağlantıdan farklı bir yolla gönderin.',
        'Şirketiniz bir şifre veya bitiş tarihi isteyebilir, önce bir yöneticinin onayını isteyebilir ya da herkese açık bağlantıları kapatabilir. İş arkadaşlarınızla bunun yerine doğrudan paylaşın.',
      ],
      action: 'Dosyalara git',
      keywords: ['herkese açık bağlantı', 'bağlantı paylaş', 'dış', 'dosya gönder', 'şifre', 'süre', 'müşteri', 'misafir'],
    },
    'manage-shared-links': {
      title: 'Herkese açık bağlantılarınızı görün, değiştirin veya kaldırın',
      summary: 'Oluşturduğunuz tüm bağlantılar tek bir listededir.',
      blocks: [
        'Dosyalar içinde **Paylaşılanlar → Herkese açık bağlantılar** bölümünü açın. Orada bir bağlantının adresini istediğiniz zaman yeniden kopyalayabilirsiniz.',
        [
          '**Bağlantı ayarlarını değiştir**: başka bir şifre, bitiş tarihi veya indirme sayısı.',
          '**Bağlantıyı kimler kullandı**: ne zaman açıldığı ve neyin indirildiği.',
          '**Bağlantıyı kaldır**: hemen çalışmaz olur ve geri getirilemez.',
        ],
        'Yöneticiler hangi bağlantıların olduğunu görür ve onları kaldırabilir.',
      ],
      action: 'Paylaşılan bağlantıları aç',
      keywords: ['iptal', 'bağlantıyı sil', 'paylaşımı durdur', 'istatistik', 'indirmeler', 'süre değiştir'],
    },
    'share-link-not-working': {
      title: 'Herkese açık bir bağlantı açılmıyor',
      summary: 'Sayfa ne diyor ve ne yapmalı.',
      blocks: [
        [
          '**Bu bağlantının süresi doldu**: bitiş tarihi geçmiş.',
          '**Bu bağlantının hakkı bitti**: izin verilen tüm indirmeler kullanılmış.',
          '**Bu bağlantı henüz açılmadı**: bir yöneticinin hâlâ onaylaması gerekiyor.',
          '**Bu bağlantı çalışmıyor**: adresin bir kısmı eksik, bağlantı kaldırılmış veya dosya çöp kutusunda.',
        ],
        'Bağlantıyı siz mi aldınız? Gönderen kişiden yenisini isteyin. Siz mi oluşturdunuz? Onu **Paylaşılanlar → Herkese açık bağlantılar** altında bulup bitiş tarihini veya indirme sayısını değiştirin ya da yenisini oluşturun.',
      ],
      action: 'Adım adım yardım al',
      keywords: ['bozuk bağlantı', 'süresi dolmuş', 'bulunamadı', 'geçersiz bağlantı', 'bağlantı şifresi'],
    },
    'share-with-colleagues': {
      title: 'İş arkadaşlarınızla paylaşın',
      summary: 'Bir kişiye, bir gruba veya tüm şirkete bir dosya ya da klasör için erişim verin.',
      blocks: [
        [
          'Dosyanın veya klasörün menüsünü açıp **Paylaş**, ardından **Kişiler** seçin.',
          '**Kişi ya da grup ekle** alanında kişileri veya grupları bulun.',
          'Ne yapabileceklerini seçin: **Görüntüleyebilir**, **Düzenleyebilir** veya **Yönetebilir**.',
        ],
        'Bir mesaj alırlar ve öğeyi **Paylaşılanlar** bölümünde bulurlar. Sizin paylaştıklarınız orada **Benim tarafımdan** altındadır. Aynı pencerede erişimi istediğiniz zaman değiştirebilir veya kaldırabilirsiniz.',
        'Bir klasöre erişimi olan, içindeki her şeye, sonradan eklenenlere de erişir.',
      ],
      action: 'Dosyalara git',
      keywords: ['paylaş', 'iş arkadaşı', 'erişim', 'izin', 'grup', 'erişim ver', 'paylaşımı durdur'],
    },
    // ── Depolama ──
    'storage-quota': {
      title: 'Depolama alanınızdan neler sayılır',
      summary: 'Soldaki çubuk, depolama alanınızın ne kadarının kullanıldığını gösterir.',
      blocks: [
        [
          'Dosyalarınız, çöp kutusundakiler ve önceki sürümleri dahil.',
          'Bilgisayarınızdaki klasörlerin yedekleri.',
          'Çalışma alanı belgeleriniz ve yapay zekâ konuşmalarınız.',
        ],
        'Sayılmayanlar: Kasanız, başkalarının sizinle paylaştıkları ve ekip klasörleri. Ekip klasörlerinin ve gizli alanların kendi sınırları vardır.',
        'Alan dolarsa yeniden yer açılana kadar yükleme yapılamaz. Bir yönetici size daha fazla alan verebilir.',
      ],
      action: 'Space Lens’i aç',
      keywords: ['depolama', 'kota', 'sınır', 'dolu', 'kullanılan alan', 'daha fazla alan'],
    },
    'space-lens': {
      title: 'Depolama alanınızı neyin kullandığını görün',
      summary: 'Space Lens alanın nereye gittiğini gösterir.',
      blocks: [
        [
          '**Genel bakış**: dosya türleri, ne kadar hızlı büyüdüğü ve ne zaman dolacağı.',
          '**Harita**: karolar hâlinde klasörler ve dosyalar. Karo ne kadar büyükse o kadar çok alan kaplar.',
          '**Temizlik**: çöp kutusu, kopyalar, büyük dosyalar ve uzun süredir kimsenin değiştirmediği dosyalar.',
        ],
        '**CSV olarak dışa aktar**, sayıları tablo olarak kaydeder.',
      ],
      action: 'Space Lens’i aç',
      keywords: ['space lens', 'analiz', 'depolama haritası', 'tahmin', 'csv', 'en büyük dosyalar'],
    },
    'free-up-space': {
      title: 'Yer açın',
      summary: 'Nelerin gidebileceğini bulun ve alanı geri kazanın.',
      blocks: [
        [
          '**Lens** bölümünü açıp **Temizlik** kısmına gidin.',
          '**Yinelenenler**, **Büyük dosyalar** ve **Eski dosyalar** listelerine bakın. Kopyalarda **Önerilenleri seç** fazla olanları işaretler.',
          '**Çöp kutusuna taşı** seçin. Alan, dosyalar çöp kutusundan çıkınca boşalır: hemen gerekiyorsa **Çöp kutusunu boşalt** seçin.',
        ],
        'Space Lens yıldızlı veya paylaşılan dosyaları sizin için asla seçmez ve hiçbir şeyi kendiliğinden silmez. Adı ve boyutu aynı olan dosyalar kopya sayılır; silmeden önce bakın.',
      ],
      action: 'Space Lens’i aç',
      keywords: ['temizle', 'büyük dosyaları sil', 'kopyalar', 'depolama dolu', 'çöp kutusunu boşalt'],
    },
    // ── Kasa ──
    'vault-getting-started': {
      title: 'Kasa ile başlayın',
      summary: 'Yalnızca sizin okuyabildiğiniz şifreler, notlar ve kodlar için kilitli bir yer.',
      blocks: [
        [
          '**Kasa** bölümünü açıp 6 ila 12 haneli bir PIN seçin.',
          '**Ekle** seçin: **Giriş bilgisi**, **Güvenli not**, **API anahtarı**, **OTP kodu**, serbest metinli **Güvenli Dosya** veya **Kurtarma Anahtarı**.',
          'İşiniz bitince **Kilitle** seçin. Kasa bir süre kullanılmazsa kendiliğinden de kilitlenir.',
        ],
        'Öğeleri klasörlerle düzenleyin, sık kullandıklarınızı favori yapın. **Doğrulayıcı** sekmesi tek kullanımlık kodlarınızı, **Gizli alanlar** sekmesi birkaç kişiyle paylaştığınız alanları gösterir.',
        'Her şey, öğelerin adları da dahil, tarayıcınızda şifrelenir. Şifrenizi ve kurtarma anahtarınızı kaybederseniz Kasayı bir daha kimse açamaz.',
      ],
      action: 'Kasayı aç',
      keywords: ['şifre yöneticisi', 'kasa', 'güvenli not', 'api anahtarı', 'klasörler', 'favoriler'],
    },
    'vault-pin': {
      title: 'Kasa PIN’iniz ve Kasanın kilitlenmesi',
      summary: 'Yanlış PIN’lerden sonra ne olur ve yenisi nasıl belirlenir.',
      blocks: [
        'Sunucu yanlış PIN’leri sayar. Art arda 5 yanlıştan sonra her seferinde biraz daha uzun beklemeniz gerekir. 10 yanlıştan sonra, yenisini belirleyene kadar PIN çalışmaz. Hiçbir şey silinmez.',
        'Yeni bir PIN için **PIN’i mi unuttunuz?** seçin; hesap şifrenizle ve iki adımlı doğrulama açıksa uygulamanızdaki kodla onaylayın.',
        'Kasadaki **Kasa güvenliği** bölümünde daha fazlası var:',
        [
          '**İşlem yapılmayınca kilitle**: Kasanın kaç dakika sonra kendiliğinden kilitleneceği.',
          '**Doğrulama kodu iste**: Kasayı açmak için PIN’in yanında uygulamanızdaki kod da gerekir.',
          '**Tüm cihazlarda kilitle**: örneğin bir dizüstü bilgisayar kaybolduğunda Kasayı her yerde kapatır.',
        ],
        'Daha uzun bir PIN’i tahmin etmek çok daha zordur. Tarihler ve 123456 gibi diziler kabul edilmez.',
      ],
      action: 'Kasayı aç',
      keywords: ['pin', 'pin unuttum', 'pin değiştir', 'kasa kilitli', 'otomatik kilit', 'PIN sıfırlama', 'PIN değiştir'],
    },
    'vault-health': {
      title: 'Kasa Sağlığı ve Güvenlik Asistanı',
      summary: 'Zayıf, tekrar kullanılmış ve eski şifreleri bulun ve düzeltin.',
      blocks: [
        '**Kasa Sağlığı**, giriş bilgilerinize 100 üzerinden bir puan verir ve **Zayıf**, **Tekrar kullanılmış** veya **Eski** şifreleri işaretler. Hangi öğelerin etkilendiğini görmek için bir işareti seçin.',
        '**Güvenlik Asistanı** bunu, önce neyi düzeltmeniz gerektiğini gösteren kısa bir listeye dönüştürür. Tamamen cihazınızda çalışır: bunu hesaplamak için kasanızdan hiçbir şey herhangi bir yere gönderilmez.',
        'Şifrelerinizi güncellerken güçlü ve benzersiz şifreler oluşturmak için **Üretici**’yi kullanın.',
      ],
      action: 'Kasayı aç',
      keywords: ['sağlık', 'puan', 'zayıf şifre', 'tekrar kullanılan şifre', 'eski şifre', 'üretici', 'şifre oluşturucu', 'güçlü şifre', 'denetim'],
    },
    'vault-import-export': {
      title: 'Şifreleri içeri alın veya dışarı çıkarın',
      summary: 'Başka bir şifre yöneticisinden aktarın veya kendi kopyanızı kaydedin.',
      blocks: [
        'Kasada **İçe/Dışa Aktar** seçin. Chrome, Bitwarden veya 1Password’den bir CSV dosyası ya da AVIkeep’ten dışa aktarılmış bir dosyayı içe aktarabilirsiniz. Dosya cihazınızda okunur.',
        'Dışa aktarılan dosyalar düz metindir: birini açan tüm şifreleri okuyabilir. Artık gerekmediğinde hemen silin.',
      ],
      action: 'Kasayı aç',
      keywords: ['şifre içe aktar', 'dışa aktar', 'bitwarden', '1password', 'chrome', 'csv'],
    },
    'vault-copy-safely': {
      title: 'Şifreleri ve tek kullanımlık kodları güvenle kopyalayın',
      summary: 'Kopyalanan gizli bilgiler panonuzdan otomatik olarak temizlenir.',
      blocks: [
        'Kasadan bir şifre veya kod kopyaladığınızda AVIkeep, 25 saniye sonra panonuzu temizler; böylece diğer uygulamaların okuyabileceği bir yerde kalmaz.',
        'Bir **OTP kodu** öğesine gizli anahtarı yapıştırarak veya **QR kod görseli içe aktar** ile ekleyin; kasa geçerli kodu kopyalanmaya hazır olarak gösterir.',
      ],
      action: 'Kasayı aç',
      keywords: ['kopyala', 'pano', 'yapıştır', 'otp', 'totp kodu', 'tek kullanımlık kod', 'qr'],
    },
    'confidential-spaces': {
      title: 'Maaşlar, sözleşmeler ve personel dosyaları için gizli alanlar',
      summary: 'Yalnızca belirlediğiniz kişilerin açabildiği klasörler. Yöneticiler açamaz.',
      blocks: [
        [
          '**Kasa** bölümünü açın, kilidini açıp **Gizli alanlar** seçin.',
          '**Yeni gizli alan** seçip bir ad verin. Adı yalnızca üyeler okuyabilir.',
          'Oraya dosya yükleyin ve onları görebilecek kişileri ekleyin.',
        ],
        'Dosyalar, adlar ve klasörler tarayıcıda şifrelenir. Sunucu ve yöneticileri yalnızca alanın var olduğunu, boyutunu ve üyelerinin kim olduğunu görür. Alanın kendi çöp kutusu, sürümleri ve kimin neyi açtığını gösteren bir geçmişi vardır.',
        'Tüm üyeler erişimini kaybederse alanın içindekileri kimse kurtaramaz. En az iki yönetici belirleyin.',
        'Dosyalarınızda zaten gizli bir şey mi var? İndirin, alana yükleyin ve aslını kalıcı olarak silin. Sunucunun yedeklerindeki kopyalar ancak o yedeklerin süresi dolunca yok olur.',
      ],
      action: 'Kasayı aç',
      keywords: ['maaş', 'bordro', 'insan kaynakları', 'sözleşmeler', 'gizli', 'gizli dosyalar', 'finans', 'personel'],
    },
    'confidential-space-members': {
      title: 'Gizli bir alana erişim verin',
      summary: 'Üye ekleyin, gerçekten onlar olduğundan emin olun ve erişimi geri alın.',
      blocks: [
        [
          'Alanı açın, **Üyeler**, ardından **Kişi ekle** seçin.',
          'Kişiyi seçin. Kendi Kasasını bir kez açmış olması gerekir.',
          'Güvenlik numarasını onunla yüz yüze veya telefonda karşılaştırın. İkiniz de aynısını görüyorsanız arada kimse yoktur.',
          'Ne yapabileceğini seçin: **Görüntüleyebilir**, **Düzenleyebilir** veya **Yönetebilir**.',
        ],
        'Yeni üyeler, önceki sürümler dahil alandaki her şeyi açabilir. Birini çıkarırsanız erişimi hemen biter ve alan yeni bir anahtar alır. Daha önce açtıkları veya indirdikleri onda kalmış olabilir.',
        'Tanıdığınız birinin numarası mı değişti? Şifresini kaybedip baştan başlamış olabilir ya da biri okumaya çalışıyordur. Kabul etmeden önce ona sorun.',
      ],
      action: 'Kasayı aç',
      keywords: ['üye', 'ekle', 'çıkar', 'güvenlik numarası', 'doğrula', 'yönetici', 'erişim'],
    },
    'vault-warnings': {
      title: 'Kasada veya gizli bir alanda uyarı',
      summary: 'AVIkeep, arkanızdan bir şey değiştirilip değiştirilmediğini denetler. Mesajların anlamı budur.',
      blocks: [
        [
          '**Kasanız AVIkeep dışında değiştirildi** veya **Bu alanın içeriği imzasıyla uyuşmuyor**: sizin ya da bir üyenin hiçbir cihazının imzalamadığı bir şey değiştirildi, kaldırıldı veya geri kondu.',
          '**Kasanız eski bir sürüme döndürüldü** veya **Bu alan, son gördüğünüz halinden daha eski**: sunucudaki durum, daha önce gördüğünüzden eski.',
        ],
        'Sunucunuz az önce bir yedekten mi geri yüklendi? Yöneticiye sorun. O zaman olağan neden budur; gözden geçirdikten sonra bu durumu kabul edebilirsiniz. O yedekten sonra eklenenler eksiktir.',
        'Kimse bir şey geri yüklemedi mi? Kabul etmeyin. Mesajda adı geçen öğelere güvenmeyin ve yöneticinize haber verin.',
      ],
      action: 'Kasayı aç',
      keywords: ['uyarı', 'kurcalama', 'değiştirildi', 'eski sürüm', 'imza', 'bütünlük', 'geri yüklendi'],
    },
    // ── Çalışma Alanı ──
    'workspace-create': {
      title: 'Belge, tablo ve sunum hazırlayın',
      summary: 'Baştan özeldir: paylaşana kadar yalnızca siz okuyabilirsiniz.',
      blocks: [
        [
          '**Çalışma** bölümünü açıp **Boş belge**, **Boş elektronik tablo** veya **Boş sunum** ya da bir şablon seçin.',
          'Bir ad verip yazmaya başlayın. Kendiliğinden kaydedilir.',
        ],
        'Önceki sürümler saklanır ve birine dönebilirsiniz. Sunumlarda **Sun** slaytları tam ekran gösterir; onları PowerPoint dosyası olarak indirebilirsiniz.',
        'Çalışma alanının çöp kutusu yoktur: silinen bir belge tüm sürümleriyle birlikte tamamen yok olur.',
      ],
      action: 'Çalışma alanını aç',
      keywords: ['belge', 'tablo', 'sunum', 'slayt', 'yaz', 'oluştur', 'şablon', 'powerpoint'],
    },
    'workspace-share': {
      title: 'Özel bir belgeyi paylaşın',
      summary: 'Karşınızdaki kişi, tarayıcınızda oluşturulan kendine ait bir anahtar alır.',
      blocks: [
        [
          'Belgenin menüsünü açıp **Paylaş** seçin.',
          'Bir iş arkadaşınızın adını veya adresini girip **Görüntüleyebilir** ya da **Düzenleyebilir** seçin.',
          'İlk seferde güvenlik numarasını telefonda veya yüz yüze karşılaştırın. İkiniz de aynısını görüyorsanız arada kimse yoktur.',
        ],
        'Belgeyi **Paylaşılanlar** bölümünde bulur. Uçtan uca şifreli kalır: sunucu şimdi de okuyamaz.',
      ],
      action: 'Çalışma alanını aç',
      keywords: ['belge paylaş', 'birlikte çalış', 'düzenleyen', 'okuyan', 'güvenlik numarası'],
    },
    'workspace-remove-access': {
      title: 'Birinin belgeye erişimini kaldırın',
      summary: 'Yalnızca erişimi kaldırmak ile anahtarı da değiştirmek arasında seçim yapın.',
      blocks: [
        '**Paylaş** içinde kişiyi kaldırın ve iki seçenekten birini seçin:',
        [
          '**Kaldır ve anahtarı değiştir**: kişi bu belgeyi ve belgede ileride yapılacak hiçbir değişikliği okuyamaz. Listede kalan herkes yeni anahtarı otomatik olarak alır.',
          '**Yalnızca erişimi kaldır**: daha hızlıdır, ancak kişi belgede şu anda bulunanların anahtarını elinde tutar.',
        ],
        'Kişinin, sizi endişelendiren bir kopyayı saklamış olabileceğini düşünüyorsanız **Kaldır ve anahtarı değiştir** seçeneğini kullanın.',
      ],
      action: 'Çalışma Alanı’nı aç',
      keywords: ['erişimi kaldır', 'paylaşımı kaldır', 'iptal et', 'anahtar değiştirme', 'belge paylaşımını durdur'],
    },
    'workspace-invitations': {
      title: 'Henüz hazır olmayan biriyle paylaşın',
      summary: 'Davet bağlantısı tek bir kişi için, bir kez ve 7 gün geçerlidir.',
      blocks: [
        'Çalışma alanını hiç açmamış veya henüz hesabı olmayan birinin, paylaşım yapabileceğiniz bir anahtarı yoktur. O zaman paylaşım penceresi **Davet bağlantısı oluştur** seçeneğini sunar.',
        [
          'Bağlantıyı hemen kopyalayın: yalnızca bu kez gösterilir. Belgenin anahtarı içindedir; bu yüzden yalnızca ait olduğu kişiye gönderin.',
          'Yalnızca tam olarak o e-posta adresine ait bir hesapla çalışır. Hesapları yönetici açar.',
          'Aynı penceredeki **Daveti iptal et** onu kullanılmaz hâle getirir.',
        ],
      ],
      action: 'Çalışma alanını aç',
      keywords: ['davet et', 'davet', 'bağlantı', 'dış', 'yeni iş arkadaşı', 'hesap yok', 'süresi dolan davet'],
    },
    'workspace-import-office': {
      title: 'Word, Excel ve PowerPoint dosyalarını açın',
      summary: 'Özel düzenleyiciyi veya Office düzenleyicide birebir kopyayı seçin.',
      blocks: [
        'Çalışma Alanı’nda **İçe aktar**’ı seçin ve bir Word, Excel, PowerPoint, metin, Markdown veya CSV dosyası seçin. Office dosyalarında nasıl düzenleneceğini siz seçersiniz:',
        [
          '**Özel düzenleyici** (önerilir): uçtan uca şifreli. Dosya tarayıcınızda okunur ve sunucuya yalnızca şifreli veriler ulaşır. Düzen, resimler, şekiller, tablolar ve notlar korunur; animasyonlar, grafikler, videolar ve makrolar korunmaz.',
          '**Office düzenleyici, birebir kopya**: orijinal dosyanız tam olarak Office’teki gibi açılır, ancak sunucu bu belgeyi okuyabilir. Belgeyi daha sonra uçtan uca şifrelemeye geri döndürebilirsiniz.',
        ],
        'Eski biçimler (.doc, .xls, .ppt) içe aktarılamaz: bunları önce .docx, .xlsx veya .pptx olarak kaydedin.',
      ],
      action: 'Çalışma Alanı’nı aç',
      keywords: ['içe aktar', 'docx', 'xlsx', 'pptx', 'word', 'excel', 'powerpoint', 'office', 'onlyoffice', 'dönüştür'],
    },
    'workspace-conflicts': {
      title: '“Başkası önce kaydetti”',
      summary: 'İki kişi bir belgeyi aynı anda değiştirdiğinde ne yapmalısınız.',
      blocks: [
        'Değişiklikleriniz hâlâ duruyor: hiçbir şey kaybolmadı. Kendi sürümünüzü geçerli sürüm yapmak için **Benim değişikliklerimi tut** seçeneğini ya da **Onların sürümünü yükle** seçeneğini seçin. Her iki durumda da diğer sürüm belgenin geçmişinde saklanır.',
      ],
      action: 'Çalışma Alanı’nı aç',
      keywords: ['çakışma', 'başkası önce kaydetti', 'üzerine yazma', 'kaybolan değişiklikler', 'sürüm'],
    },
    // ── Yedekleme ──
    'backup-create-plan': {
      title: 'Bilgisayarınızdaki bir klasörü yedekleyin',
      summary: 'Bir zamanlamaya göre çalışan, şifreli ve sürümlü yedekler.',
      blocks: [
        [
          'Soldaki şeritte **Yedek**’i açın ve **Yedekleme planı oluştur**’u seçin.',
          'Yedeklenecek klasörü seçin.',
          'Ne zaman çalışacağını seçin: elle, saatlik, günlük veya haftalık.',
        ],
        'Her sürüm, yüklenmeden önce cihazınızda şifrelenir. Her çalıştırmadan sonra dosyalardan bir örnek deneme amacıyla geri yüklenir ve kontrol edilir; böylece yedeğe ihtiyaç duymadan önce çalıştığını bilirsiniz.',
        'Zamanlanmış yedeklemeler, bir bilgisayarda Chrome, Edge veya Opera ve bir sekmede açık duran AVIkeep gerektirir. Diğer tarayıcılarda bir yedekleme yalnızca siz başlatıp klasörü seçtiğinizde çalışır.',
      ],
      action: 'Yedeklemeyi aç',
      keywords: ['yedekleme', 'yedek', 'yedekle', 'zamanlama', 'klasör yedekleme', 'otomatik yedekleme', 'eşitleme', 'senkronizasyon'],
    },
    'backup-restore': {
      title: 'Bir yedekten dosyaları geri yükleyin',
      summary: 'Tek bir dosyayı, bütün bir klasörü veya eski bir sürümü geri alın.',
      blocks: [
        'Planı açın, bir sürüm seçin ve onu **Bu cihazdaki bir klasöre**, **ZIP dosyası olarak** ya da dosya dosya geri yükleyin. Her zaman yeni bir klasör oluşturulur; bu yüzden geri yükleme, şu an sahip olduğunuz dosyaların üzerine asla yazmaz.',
        'Başka bir bilgisayardan bir planın sürümlerine göz atabilir ve onları geri yükleyebilirsiniz. Planı oraya taşımak için **Bunun yerine bu cihazdaki bir klasörü yedekle** seçeneğini seçin: plan bundan sonra ilk bilgisayarda çalışmayı bırakır.',
      ],
      action: 'Yedeklemeyi aç',
      keywords: ['geri yükle', 'dosyaları kurtar', 'önceki sürüm', 'eski sürüm', 'zip', 'başka bilgisayar'],
    },
    'backup-protection': {
      title: 'Fidye yazılımı koruması, kilitler ve sürümler',
      summary: 'Bir şeyler ters gittiğinde bile Yedekleme’nin sağlam bir kopyayı nasıl koruduğu.',
      blocks: [
        [
          '**Fidye yazılımı koruması**: dosyalar birden şifrelenmiş gibi görünürse veya kaybolursa, çalıştırma hiçbir şey kaydedilmeden durur ve son sağlam yedeğiniz sabitlenir. Değişiklikleri siz yaptıysanız **Bu değişiklikler benim: kaydet** seçeneğini seçin.',
          '**Yedek kilidi**: her yeni sürüm bir süre için kilitlenebilir. Bu süre boyunca, şifrenizle bile olsa, kimse onu silemez. Kilitli sürümler, kilit bitene kadar depolama alanı kullanmaya devam eder.',
          '**Saklanacak sürümler**: eski sürümler zamanla seyreltilir; en yeni ve kilitli sürümler her zaman saklanır.',
        ],
      ],
      action: 'Yedeklemeyi aç',
      keywords: ['fidye yazılımı', 'ransomware', 'koruma', 'kilit', 'saklama süresi', 'saklanacak sürümler', 'değiştirilemez'],
    },
    // ── AVIkeep YZ ──
    'ai-getting-started': {
      title: 'Asistanla çalışın',
      summary: 'Soru sorun veya dosyalarınız ve belgeleriniz üzerinde çalışmasına izin verin.',
      blocks: [
        [
          '**YZ** bölümünü açın, bir model seçip ne istediğinizi yazın.',
          'Sorular için **Sohbet** kullanın. **Ajan** ile dosyalarınızda ve belgelerinizde arama, düzenleme, yazma ve değiştirme de yapabilir.',
          'Dosyalarınızı veya belgelerinizi görmeden önce sorar ve her değişikliği siz onaylamadan önce gösterir. Birçoğu sonradan geri alınabilir.',
        ],
        '**XWork**, belgelerle daha büyük işler için ikinci bir ajandır. Küçük değişiklikleri hemen yapar, her birinde **Geri al** vardır; daha büyük şeylerden önce sorar.',
        'Bir asistan yanılabilir. Önemli olanı kontrol edin.',
        'Model listesi boş mu? O zaman bu sunucuda hiç model kurulmamıştır ya da şirketiniz başka şirketlerin yapay zekâsına izin vermiyordur. Yöneticinize sorun.',
      ],
      action: 'AVIkeep AI’ı aç',
      keywords: ['yapay zekâ', 'asistan', 'ajan', 'xwork', 'sohbet', 'model', 'claude', 'gpt', 'gemini', 'ollama'],
    },
    'ai-privacy': {
      title: 'Asistan neyi görür ve bunlar nereye gider',
      summary: 'Bir modelin neyi okuyacağına siz karar verirsiniz.',
      blocks: [
        [
          'Bu sunucudaki bir model her şeyi bu sunucuda tutar. Modelin adında bu yazar.',
          'Claude, GPT veya Gemini gibi başka bir şirketin modeli mesajlarınızı ve konuşmada paylaştıklarınızı alır. Bu yalnızca şirketiniz izin verirse çalışır; yeni bir sunucuda kapalıdır.',
          'Dosyalarınız veya belgeleriniz okunmadan önce her konuşmada size sorulur.',
          'Kasanızı veya bir gizli alanı asla görmez.',
        ],
        'Kaydedilen konuşmalar uçtan uca şifrelidir. Birini silmek onu tamamen yok eder.',
      ],
      action: 'AVIkeep AI’ı aç',
      keywords: ['yapay zekâ gizliliği', 'veri', 'üçüncü taraf', 'anthropic', 'openai', 'google', 'yerel model'],
    },
    // ── administration ──
    'admin-people': {
      title: 'Kişi ekleyin; ayrıldıklarında ne olur',
      summary: 'Hesaplar burada açılır. Kimse kendi başına kaydolamaz.',
      blocks: [
        [
          '**Yönetim → Kişiler** bölümünü açıp **Kişi ekle** seçin.',
          'Adı, e-posta adresini, rolü ve ne kadar depolayabileceğini girin.',
          'İlk şifreyi yüz yüze veya telefonda verin. Bir kez gösterilir ve 7 gün geçerlidir. Kişi ilk girişinde kendi şifresini seçer.',
        ],
        'Roller:',
        [
          '**Üye**: kendi şeyleri ve kendisiyle paylaşılanlar.',
          '**Denetçi**: ayrıca kişileri, kuralları, uyarıları ve denetim kaydını görür ama hiçbir şeyi değiştirmez.',
          '**Yönetici**: ayrıca üyeleri, grupları, ekip klasörlerini, bağlantıları ve kuralları yönetir.',
          '**Sahip**: yedekler, sunucu ayarları ve diğer yöneticiler dahil her şey. İki sahip olması iyidir.',
        ],
        'Biri mi ayrılıyor? **Hesabı askıya al** oturumunu kapatır ve her şeyi saklar. **Hesabı sil**, dosyalarının ekip klasörü olarak kalıp kalmayacağını sorar. Kasası, özel belgeleri ve klasör yedekleri her durumda silinir; şirketin ihtiyaç duyduklarını önceden dışarı almasını sağlayın.',
      ],
      action: 'Kişileri aç',
      keywords: ['kullanıcı ekle', 'yeni hesap', 'çalışan', 'rol', 'denetçi', 'sahip', 'askıya al', 'işten ayrılma'],
    },
    'admin-help-people': {
      title: 'Giremeyen birine yardım edin',
      summary: 'Bir kişinin sayfasında neler yapabilirsiniz ve bunun ona bedeli nedir.',
      blocks: [
        '**Unutulan şifre.** Kurtarma anahtarı varsa kişi bunu giriş sayfasındaki **Şifrenizi mi unuttunuz?** ile kendisi yapar ve hiçbir şey kaybetmez. Yoksa **Şifreyi sıfırla** seçin: sizden yeni bir ilk şifre alır. Dosyaları yerinde kalır. Kasası, özel belgeleri, yapay zekâ konuşmaları ve klasör yedekleri yalnızca eski şifreyle veya kurtarma anahtarıyla açılır; ikisini de bulamazsa bunlar silinir.',
        '**Kayıp telefon.** Önce bir yedek kod veya passkey. İkisi de yoksa **İki adımlı doğrulamayı sıfırla** seçin.',
        '**Çalınan bilgisayar veya yabancı bir giriş.** **Tüm cihazlarda oturumu kapat** seçin ve yeni bir şifre belirlemesini isteyin.',
        'Bunu isteyenin gerçekten o kişi olduğundan emin olun; en iyisi yüz yüze veya telefonda. Sizi sıfırlamaya ikna eden, hesabı ele geçirir. Her sıfırlama kişiye bildirilir ve denetim kaydına yazılır.',
      ],
      action: 'Kişileri aç',
      keywords: ['şifre sıfırla', '2fa sıfırla', 'giremeyen çalışan', 'kayıp telefon', 'çalınan bilgisayar'],
    },
    'admin-open-files': {
      title: 'Yönetici olarak birinin dosyalarını açın',
      summary: 'Acil durumlar için: bir gerekçeyle, sınırlı süreyle ve kaydedilerek.',
      blocks: [
        [
          '**Kişiler** altındaki kişiyi veya **Ekip klasörleri** altındaki ekip klasörünü açıp **Dosyaları aç** seçin.',
          'Bir gerekçe ve 5 dakikadan 8 saate kadar bir süre belirtin.',
        ],
        'Bakabilir ve indirebilirsiniz, ama değiştiremez veya silemezsiniz. Açtığınız her şey denetim kaydındadır. Erişim kendiliğinden, siz bitirince ve oturumu kapatınca sona erer.',
        'Bunlar birinin kendi dosyalarıysa o kişiye adınız ve gerekçenizle hemen bildirilir. Ekip klasöründe yalnızca kaydedilir.',
        'Bir sahip, bunu kişisel dosyalar için **Kurallar** altında kapatabilir. Kasa, gizli alanlar, özel belgeler ve klasör yedekleri bu yolla asla açılamaz.',
      ],
      action: 'Açılan dosyalara bak',
      keywords: ['kullanıcı dosyalarına erişim', 'acil durum', 'gerekçe', 'inceleme', 'hasta iş arkadaşı'],
    },
    'admin-rules': {
      title: 'Herkes için kurallar',
      summary: 'Bu sunucuda herkesin uyması gerekenler, tek bir yerde.',
      blocks: [
        '**Yönetim → Kurallar** başka şeylerin yanında şunlara karar verir:',
        [
          'herkesin iki adımlı doğrulamaya ihtiyacı olup olmadığı ve ne kadar süre kullanılmayınca oturumun kapanacağı;',
          'hangi ağlardan girilebileceği;',
          'kimin, ne kadar süreyle herkese açık bağlantı oluşturabileceği ve şifre gerekip gerekmediği;',
          'başka şirketlerin yapay zekâsının kullanılıp kullanılamayacağı ve yöneticilerin kişisel dosyaları açıp açamayacağı;',
          'herkesin ne kadar depolayabileceği; çöp kutusunun, eski sürümlerin ve denetim kaydının ne kadar saklanacağı.',
        ],
        'Onay bekleyen bağlantılar **Yönetim → Herkese açık bağlantılar** altındadır.',
        'İzin verilen ağları iyi düşünün: evden veya yoldayken o zaman kimse giremez, siz bile.',
      ],
      action: 'Kuralları aç',
      keywords: ['politika', 'ayarlar', 'ağ', 'ip adresleri', '2fa zorunlu', 'onay', 'kota', 'saklama süresi'],
    },
    'admin-backups-and-log': {
      title: 'Yedekler ve denetim kaydı',
      summary: 'İhtiyaç duymadan önce bakılması gereken iki şey.',
      blocks: [
        '**Yedekler.** Sunucu her gece kendini yedekler. Sahipler yedekleri **Yönetim → Yedekler** altında bulur.',
        [
          '**Anahtarı göster** ile yedek anahtarını yazın ve bu sunucudan başka bir yerde saklayın. O olmadan hiçbir yedek açılamaz.',
          'Yedekleri başka bir diskte veya başka bir yerde tutun. Dosyalarla aynı diskteyse sayfa sizi uyarır.',
          'Geri yükleme sunucuda bir komutla yapılır. Sayfa onu gösterir. Gerekmeden önce başka bir bilgisayarda bir kez deneyin.',
        ],
        '**Denetim kaydı.** Kimin giriş yaptığını, kimin neyi açtığını, paylaştığını, değiştirdiğini ve sildiğini kaydeder. Her kayıt imzalıdır ve bir öncekine bağlıdır; bu yüzden değişiklikler göze çarpar: **Şimdi denetle** hepsini denetler. **Dışa aktar** onu, isterseniz imzalarla, kaydeder.',
        'Bir yedek Kasaları ve gizli alanları da içerir, ama yalnızca şifreli olarak. Yedek anahtarı onları açmaz.',
      ],
      action: 'Yedekleri aç',
      keywords: ['yedek', 'geri yükle', 'yedek anahtarı', 'felaket', 'denetim', 'kayıt', 'dışa aktar', 'uyumluluk'],
    },
    // ── Ayarlar ──
    'language-and-region': {
      title: 'Dili, saat dilimini ve tarih biçimini değiştirin',
      summary: 'AVIkeep’i kendi dilinizde, tarih ve saatler istediğiniz gibi yazılmış olarak kullanın.',
      blocks: [
        '**Ayarlar → Dil**, AVIkeep’i English, Français, Español, Deutsch, Italiano, Português, Türkçe ve Русский arasında değiştirir.',
        '**Ayarlar → Bölge ve saat**; **Saat dilimi** (otomatik ya da sizin seçtiğiniz), **Bölge**, **Tarih biçimi**, **Saat biçimi** ve **Haftanın ilk günü** ayarlarını yapar. Bir önizleme, kaydetmeden önce sonucu gösterir.',
      ],
      action: 'Dil ayarlarını aç',
      keywords: ['dil', 'çeviri', 'çevir', 'türkçe', 'ingilizce', 'fransızca', 'ispanyolca', 'almanca', 'italyanca', 'portekizce', 'rusça', 'saat dilimi', 'tarih biçimi', '24 saat', 'hafta', 'saat'],
    },
    'appearance': {
      title: 'AVIkeep’in görünümünü değiştirin',
      summary: 'Açık veya koyu mod, vurgu rengi, metin boyutu ve animasyonlar.',
      blocks: [
        'Şunları seçmek için **Ayarlar → Görünüm** sayfasını açın:',
        [
          '**Display Mode** (görüntüleme modu): Light (açık), Dark (koyu), Midnight (saf siyah) veya cihazınızı izleyen System.',
          'Düğmeler, bağlantılar ve seçimler için **Accent Color** (vurgu rengi) ya da hazır bir ön ayar.',
          '**Font Size** (metin boyutu): Small, Default veya Large.',
          '**Border Radius** (köşe yuvarlaklığı): Sharp’tan Pill’e kadar.',
          'Hareket dikkatinizi dağıtıyorsa veya cihazınız yavaşsa **Animasyonları kaldır**.',
        ],
      ],
      action: 'Görünümü aç',
      keywords: ['tema', 'koyu mod', 'karanlık mod', 'açık mod', 'renk', 'yazı tipi boyutu', 'metin boyutu', 'animasyonlar', 'erişilebilirlik', 'kontrast'],
    },
    'notification-settings': {
      title: 'Hangi mesajları alacağınızı seçin',
      summary: 'Üç düğme ve her zaman gelen birkaç mesaj.',
      blocks: [
        '**Ayarlar → Bildirimler** bölümünde yeni bir cihazdan girişler, sizinle paylaşılanlar ve neredeyse dolan depolama alanı için birer düğme vardır.',
        'Şifreniz, iki adımlı doğrulama, passkey’leriniz, kurtarma anahtarınız ve Kasanızla ilgili mesajlar her zaman gelir. Dosyalarınızı açan bir yöneticiyle ilgili olanlar da öyle. Sizin yapmadığınız bir şeyi böyle fark edersiniz.',
        'E-postalar yalnızca bu sunucu e-posta gönderebiliyorsa gelir. Uygulamada mesajlar zil simgesinin altındadır.',
      ],
      action: 'Bildirimleri aç',
      keywords: ['bildirimler', 'e-postalar', 'uyarılar', 'aboneliği bırak', 'sessiz', 'zil'],
    },
    // ── Sorun giderme ──
    'ask-your-administrator': {
      title: 'Yöneticinizden yardım isteyin',
      summary: 'Bu sunucu konusunda kim yardım edebilir ve ona ne göndermelisiniz.',
      blocks: [
        'AVIkeep özel bir sunucuda çalışır ve arkasında bir destek ekibi yoktur. Size yardım edebilecek kişi, sunucuyu yöneten kişidir; genellikle hesabınızı size veren kişi.',
        [
          'Bir yardım makalesinin veya rehberin sonunda **Teknik ayrıntıları kopyala** seçeneğini seçin.',
          'Bunları yöneticinize yazacağınız bir mesaja yapıştırın; ne yaptığınızı ve bunun yerine ne olduğunu anlatın.',
          'Varsa hatanın ekran görüntüsünü ekleyin.',
        ],
        'Ayrıntılar uygulama sürümünü, tarayıcınızı ve cihazınızı belirtir. Hiçbir zaman şifre, anahtar veya dosya içermez. Önce okumak için **Nelerin kopyalandığını gör** seçeneğini seçin.',
        'Şifre, kurtarma anahtarı, yedek kod veya kasa öğesi göndermeyin. Size yardım etmek için kimsenin bunlara ihtiyacı yoktur.',
      ],
      action: 'Durum sayfasını aç',
      keywords: ['iletişim', 'destek', 'yardım', 'sorun bildir', 'hata', 'yönetici', 'bu sunucuyu kim yönetiyor', 'biriyle konuş', 'teknik ayrıntılar'],
    },
    'service-status': {
      title: 'AVIkeep’in normal çalışıp çalışmadığını kontrol edin',
      summary: 'Durum sayfası canlı kontrolleri ve çalışma süresi geçmişini gösterir.',
      blocks: [
        'Yardım merkezindeki **Durum** sayfası; veritabanının, dosya depolamanın ve (etkinse) Office düzenleyicinin yanıt verip vermediğini ve ne kadar hızlı yanıt verdiğini gösterir.',
        [
          'Sunucu her 5 dakikada bir kendini kontrol eder ve 90 günlük geçmişi saklar.',
          'Gri bir gün, hiç kontrol kaydedilmediği anlamına gelir; örneğin sunucunun kendisi çevrimdışıyken veya yeniden başlarken.',
          'Planlı bakımlar ve yöneticinin duyuruları en üstte gösterilir.',
        ],
      ],
      action: 'Durum sayfasını aç',
      keywords: ['durum', 'çöktü', 'kesinti', 'çalışmıyor', 'yavaş', 'çalışma süresi', 'erişilebilirlik', 'bakım', 'olay'],
    },
    'cant-sign-in': {
      title: 'Giriş yapamıyorum',
      summary: 'Yanlış şifre, eksik bir kod veya kapalı bir kapı: her birinde ne yapmalı.',
      blocks: [
        [
          '**Yanlış e-posta adresi veya şifre**: yazım hatalarına ve Caps Lock’a bakın. Şifrenizi mi unuttunuz? Kurtarma anahtarınızla **Şifrenizi mi unuttunuz?** seçeneğini kullanın.',
          '**Sizde olmayan bir kod**: bir yedek kod veya passkey kullanın ya da **Telefonunuzu ve yedek kodlarınızı mı kaybettiniz?** seçin.',
          '**Çok fazla deneme**: 15 dakika bekleyip yeniden deneyin.',
          '**İlk şifre artık geçerli değil**: 7 gün geçerlidir. Yöneticiden yenisini isteyin.',
          '**Bu ağdan olmuyor veya hesap askıda**: bunu yalnızca yöneticiniz değiştirebilir.',
        ],
      ],
      action: 'Giriş yardımını başlat',
      keywords: ['giriş', 'giriş yapamıyorum', 'kilitlendi', 'yanlış şifre', 'askıda', 'ağ', 'vpn'],
    },
    'upload-failed': {
      title: 'Bir dosya yüklenmiyor',
      summary: 'Mesaj ne diyor ve ne işe yarar.',
      blocks: [
        [
          '**Çok büyük**: şirketiniz başka bir sınır koymadıysa bir dosya en fazla 10 GB olabilir. Bölün veya yöneticinize sorun.',
          '**Burada yeterli yer kalmadı.**: yer açın veya yöneticinizden daha fazlasını isteyin.',
          '**Sunucunun diski dolu. Yöneticinize haber verin.**: kendi başınıza yapabileceğiniz bir şey yok. Dosyalarınız güvende.',
          '**Yarı yolda duruyor**: sekmeyi açık tutun ve bağlantıyı denetleyin. Kendiliğinden sürer ya da yeniden başlatın: zaten ulaşmış olan iki kez gönderilmez.',
        ],
      ],
      action: 'Yükleme yardımını başlat',
      keywords: ['yükleme hatası', 'takıldı', 'çok büyük', 'depolama dolu', 'ağ', 'yeniden dene'],
    },
    'page-didnt-load': {
      title: '“AVIkeep’in bu bölümü yüklenmedi”',
      summary: 'Genellikle sekmeniz açıkken bir güncelleme gelmiştir. Sayfayı yeniden yükleyin.',
      blocks: [
        'Bir sekme açıkken AVIkeep güncellenirse o sekme, henüz kullanmadığı bölümleri artık yükleyemez. Sekme kendini bir kez yeniden yükler; mesaj kalırsa **Sayfayı yeniden yükle**’yi seçin.',
        'Bağlantı koptuğunda da aynı mesaj görünür. Yeniden bağlanın, ardından sayfayı yeniden yükleyin. Verileriniz etkilenmez: ekrandaki bir hata, hesabınızda saklanan hiçbir şeyi değiştirmez.',
        'Bu durum tekrarlanırsa hata ekranında **Teknik ayrıntılar** bölümünü açın, ayrıntıları kopyalayın ve yöneticinize gönderin.',
      ],
      action: 'Durum sayfasını aç',
      keywords: ['hata sayfası', 'bir şeyler ters gitti', 'boş sayfa', 'yüklenmedi', 'yeniden yükle', 'çökme', 'beyaz ekran', 'güncelleme'],
    },
    'vault-locked-screen': {
      title: 'AVIkeep neden şifrenizi veya PIN’inizi yeniden istiyor',
      summary: 'Bu, yalnızca sizin okuyabileceğiniz şeylerin önündeki kilittir.',
      blocks: [
        '**Şifrenizi girin**: bu tarayıcıda şifreli şeylerinizin anahtarı henüz yok; örneğin iki hafta sonra, yeni bir tarayıcıda veya onları açamayan bir passkey ile girişten sonra. Şifreniz onları burada açar. Hiçbir şey kaybolmadı.',
        '**Kasa, PIN’ini** her kilitlendiğinde ister: bir süre kullanılmayınca, oturum kapanınca ve her yeni sekmede.',
        '**Şifre gerekmez** işaretli bir passkey giriş yapmanızı sağlar ve Kasa dışında her şeyi bir kerede açar.',
      ],
      action: 'Kasayı aç',
      keywords: ['kilidi aç', 'kilitli', 'yeniden şifre istiyor', 'pin', 'anahtar yok', 'yeni tarayıcı'],
    },
    'email-code-not-arriving': {
      title: 'E-posta kodu gelmedi',
      summary: 'Spam klasörüne bakın, biraz bekleyin, sonra yeni bir kod isteyin.',
      blocks: [
        [
          'Spam veya istenmeyen posta klasörüne ve posta kutunuzun diğer sekmelerine bakın.',
          'Bir dakika bekleyin: bazı sağlayıcılar gecikmeli teslim eder.',
          '**Kodu yeniden gönder** seçin. Yalnızca en yeni kod, 10 dakika boyunca geçerlidir.',
          'Adres doğru mu? Değilse **Değişikliği iptal et** seçip doğrusunu girin. Yenisi onaylanana kadar eski adresiniz çalışmaya devam eder.',
          'Hâlâ gelmedi mi? Yöneticinize sorun. Sunucu e-posta gönderemiyorsa kod onun günlüğündedir.',
        ],
      ],
      keywords: ['e-posta yok', 'kod gelmedi', 'doğrulama e-postası', 'spam', 'yeniden gönder'],
    },
  },
  guides: {
    'sign-in': {
      title: 'Giriş yapamıyorum',
      summary: 'Nedenini bulun ve hesabınıza yeniden girin.',
      nodes: {
        what: {
          question: 'Giriş yapmayı denediğinizde ne oluyor?',
          options: [
            'E-posta adresimin veya şifremin yanlış olduğunu söylüyor',
            'Alamadığım bir kod istiyor',
            'Çok fazla deneme olduğunu söylüyor',
            'Ağ, askıya alınmış hesap veya süresi dolmuş şifre ile ilgili bir şey söylüyor',
            'Girdim ama “Şifrenizi girin” yazıyor',
          ],
        },
        password: {
          question: 'E-posta adresinin ve şifrenin doğru olduğundan emin misiniz?',
          hint: 'Yazım hatalarına, Caps Lock’a ve klavye düzenine bakın.',
          options: [
            'Evet, şifremi unuttum',
            'Yazım hatasıydı, şimdi çalışıyor',
          ],
        },
        recoveryKey: {
          question: 'Kurtarma anahtarınız var mı?',
          hint: 'Onu ilk girişinizde kaydettiniz: kâğıtta, bir dosyada veya başka bir şifre yöneticisinde.',
          options: [
            'Evet',
            'Hayır',
          ],
        },
        recover: {
          title: 'Kurtarma anahtarınızla yeni bir şifre belirleyin',
          body: [
            'Giriş sayfasında **Şifrenizi mi unuttunuz?** seçip e-posta adresinizi, kurtarma anahtarınızı ve yeni bir şifre girin.',
            'Hiçbir şey kaybolmaz. Tüm cihazlarınızda oturum kapanır ve kurtarma anahtarınız çalışmaya devam eder.',
          ],
        },
        noKey: {
          question: 'Girmenin başka bir yolu var mı?',
          options: [
            'Bir passkey',
            'Başka bir cihazda oturumum hâlâ açık',
            'İkisi de yok',
          ],
        },
        passkeyIn: {
          title: 'Passkey ile giriş yapın',
          body: [
            '**Şifre gerekmez** işaretliyse her şeyi açar. Hemen **Ayarlar → Güvenlik ve kimlik doğrulama** bölümünde yeni bir kurtarma anahtarı oluşturun ve onunla yeni bir şifre belirleyin.',
            'AVIkeep yine de şifrenizi isterse bu passkey şifreli şeylerinizi açamıyordur. Dosyalarınız yine de açıktır.',
          ],
        },
        otherDevice: {
          title: 'Önce oradaki şeylerinizi güvene alın',
          body: [
            'O cihazda oturumu kapatmayın. Kasanızı **İçe/Dışa Aktar** ile dışa aktarın ve ihtiyacınız olan özel belgeleri indirin.',
            'Sonra yöneticinizden şifrenizi sıfırlamasını isteyin. Dosyalarınız ve ekip klasörleriniz kalır. Uçtan uca şifreli olanlar boş başlar ve şifrelerinizi yeniden içe aktarırsınız.',
          ],
        },
        lost: {
          title: 'Yöneticinizden şifrenizi sıfırlamasını isteyin',
          body: [
            'Dosyalarınız ve ekip klasörleriniz olduğu gibi kalır.',
            'Kasanız, özel belgeleriniz, yapay zekâ konuşmalarınız ve klasör yedekleriniz eski şifreniz veya kurtarma anahtarınız olmadan açılamaz; yönetici de açamaz. Bu yüzden bir kez daha arayın. Birini bulursanız bir sonraki girişte girin; her şey yeniden yerindedir.',
          ],
        },
        totp: {
          question: 'Bunlardan biri hâlâ sizde mi?',
          options: [
            'Doğrulama uygulamam, ama kodları kabul edilmiyor',
            'Bir yedek kod',
            'Bir passkey',
            'Hiçbiri',
          ],
        },
        clock: {
          title: 'Telefonunuzun saatini ayarlayın',
          body: [
            'Kodlar saate bağlıdır. Telefonunuzda tarih ve saati otomatiğe alın, sonra AVIkeep girişindeki en yeni kodu girin.',
            'Her kod yalnızca bir kez geçerlidir. Az önce birini kullandıysanız sonrakini bekleyin.',
          ],
        },
        useBackup: {
          title: 'Yedek kodla giriş yapın',
          body: [
            'Giriş sayfası kodu istediğinde onu girin. Her biri bir kez geçerlidir.',
            'Sonra **Ayarlar → Güvenlik ve kimlik doğrulama** bölümünü açın, **Başka bir doğrulama uygulaması kullan** seçip yeni telefonunuzu ayarlayın.',
          ],
        },
        usePasskey: {
          title: 'Passkey ile giriş yapın',
          body: [
            'Giriş sayfasında **Passkey ile giriş yap** seçin. Kod gerekmez.',
          ],
        },
        noFactor: {
          title: 'Kurtarma anahtarınızı kullanın',
          body: [
            'Kodun istendiği yerde **Telefonunuzu ve yedek kodlarınızı mı kaybettiniz?** seçin. Şifreniz ve kurtarma anahtarınız birlikte iki adımlı doğrulamayı kapatır; böylece yeniden ayarlayabilirsiniz.',
            'Kurtarma anahtarı da mı yok? Yöneticinizden iki adımlı doğrulamayı sıfırlamasını isteyin.',
          ],
        },
        locked: {
          title: '15 dakika bekleyin',
          body: [
            '10 yanlış denemeden sonra giriş 15 dakika kapanır. Sonra kendiliğinden yeniden çalışır.',
            'Bu denemeler sizin değilse biri tahmin ediyordur. Girince şifrenizi değiştirin ve iki adımlı doğrulamayı açın.',
          ],
        },
        rules: {
          title: 'Yöneticinize sorun',
          body: [
            'Hangi ağlardan girilebileceğine ve kimin hesabı olacağına şirketiniz karar verir. Şirketin ağına veya VPN’ine bağlanın ya da yöneticinize sorun.',
            'İlk şifre 7 gün geçerlidir. Sizinkinin süresi dolduysa yenisini alırsınız.',
          ],
        },
        unlock: {
          title: 'Şifrenizi bir kez girin',
          body: [
            'Bu tarayıcıda şifreli şeylerinizin anahtarı henüz yok. Şifreniz onları açar ve hiçbir şey kaybolmamıştır.',
          ],
        },
        solved: {
          title: 'Güzel',
          body: [
            'Bir passkey ile bir dahaki sefere hiç şifre yazmanız gerekmez.',
          ],
          action: 'Güvenliği aç',
        },
      },
    },
    'two-factor': {
      title: 'İki adımlı doğrulama sorunları',
      summary: 'Reddedilen kodlar, yeni bir telefon veya azalan yedek kodlar.',
      nodes: {
        what: {
          question: 'Sorun nedir?',
          options: [
            'Doğrulama uygulamamın kodları reddediliyor',
            'Yeni bir telefona geçiyorum',
            'Telefonumu kaybettim',
            'Yedek kodlarımın çoğunu kullandım',
          ],
        },
        clock: {
          title: 'Telefonunuzun saatini düzeltin',
          body: [
            'Kodlar saate bağlıdır. Telefonunuzun tarih ve saatini otomatik olarak ayarlayın ve en yeni kodu deneyin.',
            'Doğrulama uygulamanızda AVIkeep kaydına baktığınızdan emin olun.',
          ],
        },
        newPhone: {
          title: 'Eski telefon hâlâ elinizdeyken iki adımlı doğrulamayı taşıyın',
          body: [
            '**Ayarlar → Güvenlik ve kimlik doğrulama** bölümünü açın ve **Başka bir doğrulama uygulaması kullan** seçeneğini seçin. Şifreniz ve eski telefondaki bir kodla onaylayın, ardından QR kodunu yeni telefonla tarayın.',
            'Yeni yedek kodları saklayın: eskileri artık çalışmaz.',
          ],
          action: 'Güvenlik ve kimlik doğrulamayı aç',
        },
        lost: {
          question: 'Bir yedek kodla veya bir passkey ile hâlâ giriş yapabiliyor musunuz?',
          options: [
            'Evet',
            'Hayır',
          ],
        },
        secure: {
          title: 'Yeni telefonunuzu kurun',
          body: [
            'Giriş yaptıktan hemen sonra **Ayarlar → Güvenlik ve kimlik doğrulama** bölümünü açın, **Başka bir doğrulama uygulaması kullan** seçeneğini seçin ve QR kodunu yeni telefonunuzla tarayın.',
            'Kaybolan telefondaki kodlar artık çalışmaz. Yeni yedek kodları saklayın: eskileri de artık çalışmaz.',
            'Aynı yerde bir passkey eklemeyi düşünün: doğrulama uygulaması gerektirmeyen başka bir giriş yoludur.',
          ],
          action: 'Güvenlik ve kimlik doğrulamayı aç',
        },
        stuck: {
          title: 'Kurtarma anahtarınızı kullanın',
          body: [
            'Giriş sayfası kodu istediğinde **Telefonunuzu ve yedek kodlarınızı mı kaybettiniz?** seçeneğini seçin. Şifreniz ve kurtarma anahtarınız birlikte iki adımlı doğrulamayı kapatır; böylece giriş yapıp onu yeniden kurabilirsiniz.',
            'Kurtarma anahtarınız da mı yok? Bu sunucunun yöneticisinden iki adımlı doğrulamanızı sıfırlamasını isteyin.',
          ],
        },
        codes: {
          title: 'Yeni bir yedek kod seti alın',
          body: [
            '**Ayarlar → Güvenlik ve kimlik doğrulama → Yedek kodlar** bölümünü açın ve **Yedek kodları yeniden oluştur**’u seçin. Şifreniz ve doğrulama uygulamanızdan bir kod ile onaylarsınız.',
            'Eski kodlar, yenileri oluşturulduğu anda çalışmayı bırakır.',
          ],
          action: 'Güvenlik ve kimlik doğrulamayı aç',
        },
      },
    },
    'upload': {
      title: 'Yükleme sorunları',
      summary: 'Yüklenmeyen bir dosyayı çözün.',
      nodes: {
        what: {
          question: 'Mesajda ne yazıyor?',
          options: [
            'Dosya çok büyük',
            'Burada yeterli yer kalmadı',
            'Sunucunun diski dolu. Yöneticinize haber verin',
            'Başarısız oluyor veya yarıda duruyor',
          ],
        },
        tooLarge: {
          title: 'Dosya boyut sınırını aşıyor',
          body: [
            'Şirketiniz başka bir sınır koymadıysa bir dosya en fazla 10 GB olabilir.',
            'Çok büyük bir arşivi parçalara bölün veya yöneticinize sorun.',
          ],
        },
        quota: {
          title: 'Yer açın, sonra yeniden deneyin',
          body: [
            '**Çöp kutusu** bölümünü boşaltın: oradakiler hâlâ sayılır, dosyaların önceki sürümleri de öyle.',
            '**Lens → Temizlik** yinelenen, büyük ve eski dosyaları bulur.',
          ],
          action: 'Space Lens’i aç',
        },
        diskFull: {
          title: 'Yöneticinize haber verin',
          body: [
            'Sunucuda kimse için yer kalmadı. Dosyalarınız güvende.',
            'Yeniden yer olunca yüklemeyi bir kez daha başlatın.',
          ],
        },
        network: {
          question: 'Her seferinde, her dosyada mı başarısız oluyor?',
          options: [
            'Yalnızca bazen veya tek bir büyük dosyada',
            'Her seferinde, küçük dosyalarda bile',
          ],
        },
        retry: {
          title: 'Kararlı bir bağlantıyla yeniden deneyin',
          body: [
            'Sekmeyi sonuna kadar açık tutun ve bilgisayarın uykuya geçmesine izin vermeyin.',
            'Sonra aynı dosyayı, mümkünse VPN veya proxy olmadan, yeniden seçin. Büyük bir dosya kaldığı yerden sürer.',
          ],
        },
        always: {
          title: 'Sunucuda bir sorun olabilir',
          body: [
            'Önce durum sayfasına bakın. Orada her şey yeşilse aşağıdaki teknik ayrıntıları yöneticinize gönderin.',
          ],
          action: 'Durum sayfasını aç',
        },
      },
    },
    'share-link': {
      title: 'Herkese açık bir bağlantı çalışmıyor',
      summary: 'Bağlantıyı oluşturan ve onu alan için.',
      nodes: {
        who: {
          question: 'Ne oluyor?',
          options: [
            'Birisi gönderdiğim bağlantıyı açamıyor',
            'Bana gelen bir bağlantıyı açamıyorum',
            'Bağlantı oluşturamıyorum',
          ],
        },
        state: {
          question: 'Bağlantının yanında ne yazıyor?',
          hint: 'Bağlantılarınızı Dosyalar bölümünde, Paylaşılanlar → Herkese açık bağlantılar altında bulursunuz.',
          options: [
            'Açık',
            'Süresi doldu',
            'Hakkı bitti',
            'Onay bekliyor',
            'Başka bir şey yazıyor veya orada değil',
          ],
        },
        address: {
          title: 'Adresi yeniden gönderin',
          body: [
            '**Bağlantıyı kopyala** seçin ve en iyisi düz bir mesajla yeniden gönderin. Bazı uygulamalar uzun adresleri keser veya # işaretinden sonrasını atar; o zaman bağlantı açılmaz.',
            'Sayfa şifre mi istiyor? Onu da bağlantıdan başka bir yolla gönderin.',
          ],
        },
        renew: {
          title: 'Daha çok süre veya daha çok indirme verin',
          body: [
            '**Bağlantı ayarlarını değiştir** seçip daha geç bir bitiş tarihi veya daha yüksek bir indirme sayısı belirleyin. Adres aynı kalır.',
          ],
          action: 'Paylaşılan bağlantıları aç',
        },
        pending: {
          title: 'Bir yöneticinin onaylaması gerekiyor',
          body: [
            'Şirketiniz herkese açık bağlantıları açılmadan önce görmek istiyor. Karar verilince size bildirilir.',
          ],
        },
        closed: {
          title: 'Listede yazanı yapın',
          body: [
            'Bir bağlantının neden kapalı olduğu orada yazar: örneğin bir şifre gerekiyordur ya da dosyası çöp kutusundadır. Şifreyi belirleyin veya dosyayı geri koyun.',
            'Kaldırılan bir bağlantı geri getirilemez. Yenisini oluşturun.',
          ],
        },
        received: {
          title: 'Gönderen kişiye sorun',
          body: [
            'Adresin tamamını son karakterine kadar bir kez daha kopyalayın. Çoğu zaman bir parçası eksiktir.',
            'Sayfa bağlantının süresinin dolduğunu veya tükendiğini söylüyorsa bunu yalnızca oluşturan kişi değiştirebilir.',
          ],
        },
        create: {
          title: 'Herkese açık bağlantılara şirketiniz karar verir',
          body: [
            'Onları kapatabilir, bir yöneticinin onayını isteyebilir veya şifre ve bitiş tarihi zorunlu kılabilir. Paylaşım penceresinde sizin için neyin geçerli olduğu yazar.',
            'Bir ekip klasöründe yalnızca **Yönetebilir** rolündeki kişiler bağlantı oluşturabilir.',
          ],
        },
      },
    },
    'vault-access': {
      title: 'Kasa açılmıyor',
      summary: 'Unutulan bir PIN, çok fazla yanlış deneme veya bulamadığınız öğeler.',
      nodes: {
        what: {
          question: 'Sorun nedir?',
          options: [
            'PIN’imi unuttum',
            'Çok fazla yanlış PIN girildi veya PIN kapatıldı',
            'Doğrulama uygulamamdan bir kod istiyor ve bende yok',
            'Açılıyor ama öğeler eksik',
          ],
        },
        pin: {
          title: 'PIN’i sıfırlayın',
          body: [
            '**PIN’i mi unuttunuz?** seçin; hesap şifrenizle ve iki adımlı doğrulama kullanıyorsanız doğrulama uygulamanızdan bir kodla onaylayın.',
            'Sonra yeni bir PIN seçersiniz. Öğeleriniz olduğu gibi kalır ve Kasa diğer cihazlarınızda kilitlenir.',
          ],
          action: 'Kasayı aç',
        },
        cooldown: {
          title: 'Bekleyin veya PIN’i sıfırlayın',
          body: [
            '5. yanlış PIN’den itibaren beklemeniz gerekir: önce 1 dakika, sonra her seferinde iki katı. Mesajda ne zaman yeniden deneyebileceğiniz yazar.',
            '10. yanlıştan sonra PIN artık çalışmaz. Yenisini belirlemek için **Şifremle sıfırla** seçin. Bu denemeler sizin değilse hesap şifrenizi de değiştirin.',
          ],
        },
        code: {
          title: 'Doğrulama uygulamanızı yeniden kurun',
          body: [
            'Kasa yedek kodları kabul etmez. Bunun yerine bir yedek kodla giriş yapın, sonra yeni telefonunuzu **Ayarlar → Güvenlik ve kimlik doğrulama** bölümünde ayarlayın. O andan sonra Kasayı onun kodları açar.',
          ],
          action: 'Güvenliği aç',
        },
        missing: {
          title: 'Tüm klasörlere bakın',
          body: [
            '**Tüm klasörler** seçin, arama alanını boşaltın ve filtreleri temizleyin.',
            'Silinen öğeler geri getirilemez. Kasanızı daha önce dışa aktardıysanız o dosyayı içe aktarabilirsiniz.',
            'Bir şeyin eksik olduğunu veya değiştirildiğini Kasanın kendisi mi söylüyor? O zaman nedenini öğrenmeden kabul etmeyin.',
          ],
        },
      },
    },
  },
}

export default tr
