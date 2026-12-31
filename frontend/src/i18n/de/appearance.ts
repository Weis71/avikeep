import type en from '../en/appearance'

const appearance: Record<keyof typeof en, string> = {
  'appearance.mode.title': 'Darstellungsmodus',
  'appearance.mode.desc': 'Der Grundfarbmodus, auf dem der Rest der App aufbaut',
  'appearance.mode.light.desc': 'Helle, klare Flächen',
  'appearance.mode.dark.desc': 'Dunkel und angenehm für die Augen',
  'appearance.mode.midnight.desc': 'Reines Schwarz, maximaler Kontrast',
  'appearance.mode.system.desc': 'Folgt deinem Gerät',

  'appearance.accent.title': 'Akzentfarbe',
  'appearance.accent.desc': 'Für Schaltflächen, Links und Auswahlen',
  'appearance.accent.ink': 'Tinte',
  'appearance.accent.blue': 'Blau',
  'appearance.accent.cyan': 'Cyan',
  'appearance.accent.emerald': 'Smaragd',
  'appearance.accent.violet': 'Violett',
  'appearance.accent.indigo': 'Indigo',
  'appearance.accent.pink': 'Pink',
  'appearance.accent.rose': 'Himbeere',
  'appearance.accent.orange': 'Orange',
  'appearance.accent.amber': 'Bernstein',

  'appearance.presets.title': 'Schnellvorlagen',
  'appearance.presets.desc': 'Wende mit einem Klick einen abgestimmten Look an',
  'appearance.preset.ink': 'Tinte',
  'appearance.preset.oledBlue': 'OLED-Blau',
  'appearance.preset.ember': 'Glut',
  'appearance.preset.cyberpunk': 'Cyberpunk',
  'appearance.preset.neonRose': 'Neon-Rosa',
  'appearance.preset.cleanLight': 'Klares Hell',
  'appearance.preset.compactDev': 'Dev kompakt',

  'appearance.font.title': 'Textgröße',
  'appearance.font.desc': 'Grundgröße aller Texte',
  'appearance.font.small': 'Klein',
  'appearance.font.default': 'Standard',
  'appearance.font.large': 'Groß',

  'appearance.radius.title': 'Ecken',
  'appearance.radius.desc': 'Wie rund Schaltflächen und Karten sind',
  'appearance.radius.sharp': 'Eckig',
  'appearance.radius.default': 'Standard',
  'appearance.radius.rounded': 'Abgerundet',
  'appearance.radius.pill': 'Pille',

  'appearance.density.title': 'Dichte',
  'appearance.density.comfortable': 'Komfortabel',
  'appearance.density.compact': 'Kompakt',
  'appearance.density.comfortable.desc': 'Großzügiges Layout für den Desktop',
  'appearance.density.compact.desc': 'Kompaktes Layout, mehr Inhalt sichtbar',

  'appearance.preview.title': 'Live-Vorschau',
  'appearance.preview.desc': 'Eine Miniatur der App mit deinen aktuellen Einstellungen',
  'appearance.preview.myFiles': 'Meine Dateien',
  'appearance.preview.folder': 'Projekte',

  'appearance.reset.title': 'Auf Standard zurücksetzen',
  'appearance.reset.desc': '{{theme}}, {{accent}}, Standard für Textgröße, Ecken und Dichte',
  'appearance.reset.action': 'Zurücksetzen',
}

export default appearance
