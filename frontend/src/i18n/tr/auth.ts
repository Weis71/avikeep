import type en from '../en/auth'

const auth: Record<keyof typeof en, string> = {
  'login.showPassword': 'Şifreyi göster',
  'login.hidePassword': 'Şifreyi gizle',
  'login.capsLock': 'Caps Lock açık',
  'login.ruleMet': 'Sağlanıyor',
  'login.ruleNotMet': 'Sağlanmıyor',
  'login.changeLanguage': 'Dili değiştir',
  'lang.failed': 'Bu dil yüklenemedi. Bağlantınızı kontrol edip yeniden deneyin.',
  'login.signedOut.idle': 'Bu sayfa bir süre kullanılmadığı için oturumunuz kapatıldı. Devam etmek için yeniden giriş yapın.',
  'login.signedOut.suspended': 'Hesabınız askıya alındı. Yöneticinize başvurun.',
  'login.signedOut.ended': 'Oturumunuz sona erdi. Bu, başka bir cihazdan oturumu kapattığınızda veya şifrenizi değiştirdiğinizde, bir yönetici kapattığında ya da uzun bir süre sonra olur.',
  'login.suspended': 'Bu hesap askıya alınmış. Yöneticinize başvurun.',
  'login.suspendedReason': 'Bu hesap askıya alınmış: {{reason}}',
  'login.networkBlocked': 'Bu ağdan giriş yapamazsınız. Şirketinizin ağı veya VPN’i üzerinden bağlanın ya da yöneticinize sorun.',
  'login.passkeyNeeded': 'Şifre doğru, ancak bu hesap için passkey de gerekli. “Passkey ile giriş yap” seçeneğini kullanın.',
  'login.passkeyLost': 'Passkey’inizi mi kaybettiniz?',
  'login.subtitle.company': '{{company}} hesabınıza giriş yapın.',
  'login.side.headline': 'Şirketinizin dosyaları, kendi sunucunuzda.',
  'login.side.lead': 'Her zamanki gibi paylaşın ve birlikte çalışın. Gizli olanlar, yalnızca sizin seçtiğiniz kişilerin açabileceği bir kilit alır.',
  'login.side.point1': 'Şifreniz tarayıcınızdan asla çıkmaz. Sunucu yalnızca ondan üretilen bir kanıt alır.',
  'login.side.point2': 'Kasa ve gizli alanlar tarayıcınızda kilitlenir. Bir yönetici bile onları açamaz.',
  'login.side.point3': 'Diğer tüm dosyalar sunucuda şifrelenir ve yöneticiler tarafından yönetilebilir. Bir dosyanın her açılışı kaydedilir.',
  'error.pwWeak': 'Tahmin edilmesi çok kolay. Adlar, tarihler ve yaygın kelimeler az değer taşır: birbiriyle ilgisiz dört kelime iyi olur.',
  'pwRule.hard': 'Tahmini zor',
  'login.sealedAlt': 'Örnek: gizli bir alandaki “Salaries-2026.xlsx” dosyası ve sunucunun sakladığı: adı ve içeriği, ikisi de mühürlü.',
  'login.sealedDevice': 'Gizli bir alanda',
  'login.sealedServer': 'Sunucunun sakladığı',
  'login.sealedNote': 'Ad ve içerik tarayıcınızda mühürlenir',
  'login.sealedExample': 'Örnek',
}

export default auth
