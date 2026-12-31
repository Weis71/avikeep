import type en from '../en/emailChange'

const emailChange: Record<keyof typeof en, string> = {
  'emailChange.title': 'Yeni adresinizi doğrulayın',
  'emailChange.sent': '{{email}} adresine gönderilen 6 haneli kodu girin.',
  'emailChange.inLog': 'Bu sunucu e-posta göndermiyor. {{email}} için kod sunucunun günlüğünde: yöneticiden isteyin.',
  'emailChange.until': 'O zamana kadar hiçbir şey değişmez: {{email}} ile giriş yapmaya devam edersiniz.',
  'emailChange.expiry': 'Bir kod 10 dakika geçerlidir. Kod girilmezse değişiklik 24 saat sonra kendiliğinden sona erer.',
  'emailChange.confirm': 'Adresi doğrula',
  'emailChange.cancel': 'Değişikliği iptal et',
  'emailChange.resentLog': 'Sunucunun günlüğünde yeni bir kod var.',
  'emailChange.done': 'Yeni adresiniz doğrulandı. Bir sonraki girişinizde onu kullanın.',
  'emailChange.cancelled': 'Değişiklik iptal edildi. Adresiniz aynı kalıyor.',
  'emailChange.over': 'Bu değişiklik artık beklemede değil. Hâlâ istiyorsanız yeni adresi tekrar girin.',
  'emailChange.taken': 'Bu e-posta zaten kullanılıyor.',
  'emailChange.invalid': 'Geçerli bir e-posta adresi girin.',
  'emailChange.limit': 'Bugün için çok fazla kod istediniz. Daha sonra tekrar deneyin.',
  'emailChange.same': 'Bu zaten sizin adresiniz.',
  'emailChange.noMail': 'Bu sunucu e-posta gönderemediği için yeni adres doğrulanamaz. Bir yönetici sizin için değiştirebilir.',
  'emailChange.start': 'Adresi değiştir',
  'emailChange.newAddress': 'Yeni adres',
}

export default emailChange
