import type en from '../en/setup'

const setup: Record<keyof typeof en, string> = {
  'setup.checking': 'Sunucu kontrol ediliyor…',
  'setup.title': 'Sunucunuzu kurun',
  'setup.subtitle': 'Bu AVIkeep sunucusunun ilk hesabını oluşturun. Burada kimse kendi başına kayıt olamaz: sonrasında kimin hesap alacağına siz karar verirsiniz.',
  'setup.companySection': 'Şirketiniz',
  'setup.company': 'Şirket adı',
  'setup.companyHint': 'Herkes bunu giriş sayfasında görür. Daha sonra değiştirebilirsiniz.',
  'setup.adminSection': 'Hesabınız',
  'setup.adminHint': 'Sahip siz olursunuz: sunucuyu ve herkesin hesabını yönetirsiniz. Şifreniz bu tarayıcıdan asla çıkmaz.',
  'setup.fullName': 'Ad soyad',
  'setup.email': 'E-posta',
  'setup.codeSection': 'Kurulum kodu',
  'setup.code': 'Tek kullanımlık kurulum kodu',
  'setup.codeHint': 'Kurulum programı bitince bu kodu gösterdi. Kaybettiniz mi? Programı yeniden çalıştırın (hiçbir şeyi değiştirmez) veya sunucunun günlüğünde “Setup code” ifadesini arayın.',
  'setup.submit': 'Sunucuyu kur',
  'setup.submitting': 'Sunucu kuruluyor…',

  'setup.closedTitle': 'Bu sunucu kurulmuş',
  'setup.closedBody': 'Sunucunun zaten bir sahibi var, bu yüzden bu sayfa kapalı. Giriş yapın veya yöneticinizden bir hesap isteyin.',
  'setup.closedMeanwhile': 'Bu sunucu az önce kuruldu, bu yüzden bu sayfa artık kapalı.',
  'setup.goSignIn': 'Girişe git',

  'setup.doneTitle': 'Sunucunuz hazır',
  'setup.doneBody': 'Az önce oluşturduğunuz hesapla giriş yapın. İlk olarak bir kurtarma anahtarı alırsınız: bunu yazın ve güvenli bir yerde saklayın.',
  'setup.done2fa': 'Sahipler için iki adımlı doğrulama zorunludur: kurtarma anahtarınızdan hemen sonra onu bir kimlik doğrulama uygulamasıyla kurarsınız.',
  'setup.signIn': 'Giriş yap',

  'setup.err.code': 'Bu kurulum kodu doğru değil. Sunucu her yeniden başladığında yeni bir kod oluşturur: en sonuncusunu kullanın.',
  'setup.err.codeFormat': 'Kurulum kodu, beşerli dört grup halinde 20 harf ve rakamdan oluşur.',
  'setup.err.company': 'En fazla 80 karakterlik bir şirket adı girin.',
  'setup.err.name': 'Adınızı girin (en fazla 100 karakter).',
  'setup.err.email': 'Geçerli bir e-posta adresi girin.',
  'setup.err.rateLimited': 'Çok fazla deneme. Bir dakika bekleyip tekrar deneyin.',
  'setup.err.generic': 'Bir sorun oluştu. Tekrar deneyin.',
}

export default setup
