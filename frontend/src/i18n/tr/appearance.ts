import type en from '../en/appearance'

const appearance: Record<keyof typeof en, string> = {
  'appearance.mode.title': 'Görüntü modu',
  'appearance.mode.desc': 'Uygulamanın geri kalanının üzerine kurulduğu temel renk modu',
  'appearance.mode.light.desc': 'Parlak, temiz yüzeyler',
  'appearance.mode.dark.desc': 'Derin ve göz yormayan',
  'appearance.mode.midnight.desc': 'Saf siyah, en yüksek kontrast',
  'appearance.mode.system.desc': 'Cihazınıza uyar',

  'appearance.accent.title': 'Vurgu rengi',
  'appearance.accent.desc': 'Düğmelerde, bağlantılarda ve seçimlerde kullanılır',
  'appearance.accent.ink': 'Mürekkep',
  'appearance.accent.blue': 'Mavi',
  'appearance.accent.cyan': 'Camgöbeği',
  'appearance.accent.emerald': 'Zümrüt',
  'appearance.accent.violet': 'Mor',
  'appearance.accent.indigo': 'Çivit',
  'appearance.accent.pink': 'Pembe',
  'appearance.accent.rose': 'Ahududu',
  'appearance.accent.orange': 'Turuncu',
  'appearance.accent.amber': 'Kehribar',

  'appearance.presets.title': 'Hızlı ön ayarlar',
  'appearance.presets.desc': 'Özenle hazırlanmış bir görünümü tek tıkla uygulayın',
  'appearance.preset.ink': 'Mürekkep',
  'appearance.preset.oledBlue': 'OLED Mavi',
  'appearance.preset.ember': 'Kor',
  'appearance.preset.cyberpunk': 'Cyberpunk',
  'appearance.preset.neonRose': 'Neon Pembe',
  'appearance.preset.cleanLight': 'Temiz Aydınlık',
  'appearance.preset.compactDev': 'Kompakt Geliştirici',

  'appearance.font.title': 'Yazı boyutu',
  'appearance.font.desc': 'Tüm metnin temel boyutu',
  'appearance.font.small': 'Küçük',
  'appearance.font.default': 'Varsayılan',
  'appearance.font.large': 'Büyük',

  'appearance.radius.title': 'Köşeler',
  'appearance.radius.desc': 'Düğmelerin ve kartların ne kadar yuvarlak olduğu',
  'appearance.radius.sharp': 'Keskin',
  'appearance.radius.default': 'Varsayılan',
  'appearance.radius.rounded': 'Yuvarlak',
  'appearance.radius.pill': 'Hap',

  'appearance.density.title': 'Yoğunluk',
  'appearance.density.comfortable': 'Rahat',
  'appearance.density.compact': 'Sıkı',
  'appearance.density.comfortable.desc': 'Masaüstü için ferah düzen',
  'appearance.density.compact.desc': 'Sıkı düzen, daha fazla içerik görünür',

  'appearance.preview.title': 'Canlı önizleme',
  'appearance.preview.desc': 'Uygulamanın geçerli ayarlarınızla küçük bir önizlemesi',
  'appearance.preview.myFiles': 'Dosyalarım',
  'appearance.preview.folder': 'Projeler',

  'appearance.reset.title': 'Varsayılanlara sıfırla',
  'appearance.reset.desc': '{{theme}}, {{accent}}, varsayılan yazı boyutu, köşeler ve yoğunluk',
  'appearance.reset.action': 'Sıfırla',
}

export default appearance
