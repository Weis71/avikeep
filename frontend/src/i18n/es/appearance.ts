import type en from '../en/appearance'

const appearance: Record<keyof typeof en, string> = {
  'appearance.mode.title': 'Modo de visualización',
  'appearance.mode.desc': 'El modo de color base sobre el que se construye el resto de la app',
  'appearance.mode.light.desc': 'Superficies claras y limpias',
  'appearance.mode.dark.desc': 'Profundo y cómodo para la vista',
  'appearance.mode.midnight.desc': 'Negro puro, contraste máximo',
  'appearance.mode.system.desc': 'Sigue a tu dispositivo',

  'appearance.accent.title': 'Color de acento',
  'appearance.accent.desc': 'Se usa en botones, enlaces y selecciones',
  'appearance.accent.ink': 'Tinta',
  'appearance.accent.blue': 'Azul',
  'appearance.accent.cyan': 'Cian',
  'appearance.accent.emerald': 'Esmeralda',
  'appearance.accent.violet': 'Violeta',
  'appearance.accent.indigo': 'Índigo',
  'appearance.accent.pink': 'Rosa',
  'appearance.accent.rose': 'Frambuesa',
  'appearance.accent.orange': 'Naranja',
  'appearance.accent.amber': 'Ámbar',

  'appearance.presets.title': 'Ajustes rápidos',
  'appearance.presets.desc': 'Aplica un estilo cuidado con un clic',
  'appearance.preset.ink': 'Tinta',
  'appearance.preset.oledBlue': 'Azul OLED',
  'appearance.preset.ember': 'Brasa',
  'appearance.preset.cyberpunk': 'Cyberpunk',
  'appearance.preset.neonRose': 'Rosa neón',
  'appearance.preset.cleanLight': 'Claro limpio',
  'appearance.preset.compactDev': 'Dev compacto',

  'appearance.font.title': 'Tamaño del texto',
  'appearance.font.desc': 'Tamaño base de todo el texto',
  'appearance.font.small': 'Pequeño',
  'appearance.font.default': 'Predeterminado',
  'appearance.font.large': 'Grande',

  'appearance.radius.title': 'Esquinas',
  'appearance.radius.desc': 'Cuánto se redondean botones y tarjetas',
  'appearance.radius.sharp': 'Rectas',
  'appearance.radius.default': 'Predeterminadas',
  'appearance.radius.rounded': 'Redondeadas',
  'appearance.radius.pill': 'Píldora',

  'appearance.density.title': 'Densidad',
  'appearance.density.comfortable': 'Cómoda',
  'appearance.density.compact': 'Compacta',
  'appearance.density.comfortable.desc': 'Diseño espacioso para escritorio',
  'appearance.density.compact.desc': 'Diseño compacto, más contenido visible',

  'appearance.preview.title': 'Vista previa en vivo',
  'appearance.preview.desc': 'Una miniatura de la app con tu configuración actual',
  'appearance.preview.myFiles': 'Mis archivos',
  'appearance.preview.folder': 'Proyectos',

  'appearance.reset.title': 'Restablecer valores predeterminados',
  'appearance.reset.desc': '{{theme}}, {{accent}}, tamaño de texto, esquinas y densidad predeterminados',
  'appearance.reset.action': 'Restablecer',
}

export default appearance
