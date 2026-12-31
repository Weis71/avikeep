import type en from '../en/errors'

const errors: Record<keyof typeof en, string> = {
  'crash.pageTitle': 'Bu sayfada bir sorun oluştu',
  'crash.pageBody': 'AVIkeep bu sayfayı gösterirken beklenmeyen bir sorunla karşılaştı. Yeniden denemek genellikle sorunu çözer.',
  'crash.panelTitle': 'Bu bölüm gösterilemedi',
  'crash.panelBody': 'Sayfanın bu kısmında bir sorun oluştu. AVIkeep’in geri kalanı çalışmaya devam ediyor.',
  'crash.failedAgain': 'Sorun tekrarlandı. Sayfayı yeniden yüklemek genellikle çözer.',
  'crash.safe': 'Dosyalarınız, şifreleriniz ve ayarlarınız güvende. Ekrandaki bir hata, hesabınızda saklanan hiçbir şeyi değiştirmez.',
  'crash.updatingTitle': 'AVIkeep yeniden yükleniyor',
  'crash.updatingBody': 'Bu sekme, AVIkeep’in en son sürümünü almak için yeniden yükleniyor. Yalnızca bir an sürer.',
  'crash.staleTitle': 'AVIkeep’in bu bölümü yüklenmedi',
  'crash.staleBody': 'Bu sekme açıkken AVIkeep güncellenmiş ya da bağlantı kısa bir süre kesilmiş olabilir. Devam etmek için sayfayı yeniden yükleyin.',
  'crash.offlineTitle': 'Çevrimdışısınız',
  'crash.offlineBody': 'AVIkeep’in bu bölümünün yüklenmesi için bağlantı gerekiyor. Yeniden bağlanın, ardından sayfayı yeniden yükleyin.',
  'crash.tryAgain': 'Tekrar dene',
  'crash.reload': 'Sayfayı yeniden yükle',
  'crash.home': 'AVIkeep’e dön',
  'crash.details': 'Teknik ayrıntılar',
  'crash.detailsHint': 'Bu sorun devam ederse bu ayrıntıları bu sunucunun yöneticisine gönderin.',
  'crash.copy': 'Ayrıntıları kopyala',
  'crash.copied': 'Kopyalandı',
}

export default errors
