import type en from '../en/appearance'

const appearance: Record<keyof typeof en, string> = {
  'appearance.mode.title': 'Mode d’affichage',
  'appearance.mode.desc': 'Le mode de couleur de base sur lequel repose le reste de l’app',
  'appearance.mode.light.desc': 'Surfaces claires et nettes',
  'appearance.mode.dark.desc': 'Profond et reposant pour les yeux',
  'appearance.mode.midnight.desc': 'Noir pur, contraste maximal',
  'appearance.mode.system.desc': 'Suit votre appareil',

  'appearance.accent.title': 'Couleur d’accent',
  'appearance.accent.desc': 'Utilisée pour les boutons, les liens et les sélections',
  'appearance.accent.ink': 'Encre',
  'appearance.accent.blue': 'Bleu',
  'appearance.accent.cyan': 'Cyan',
  'appearance.accent.emerald': 'Émeraude',
  'appearance.accent.violet': 'Violet',
  'appearance.accent.indigo': 'Indigo',
  'appearance.accent.pink': 'Rose',
  'appearance.accent.rose': 'Framboise',
  'appearance.accent.orange': 'Orange',
  'appearance.accent.amber': 'Ambre',

  'appearance.presets.title': 'Préréglages rapides',
  'appearance.presets.desc': 'Appliquez un style soigné en un clic',
  'appearance.preset.ink': 'Encre',
  'appearance.preset.oledBlue': 'Bleu OLED',
  'appearance.preset.ember': 'Braise',
  'appearance.preset.cyberpunk': 'Cyberpunk',
  'appearance.preset.neonRose': 'Rose néon',
  'appearance.preset.cleanLight': 'Clair épuré',
  'appearance.preset.compactDev': 'Dev compact',

  'appearance.font.title': 'Taille du texte',
  'appearance.font.desc': 'Taille de base de tout le texte',
  'appearance.font.small': 'Petite',
  'appearance.font.default': 'Par défaut',
  'appearance.font.large': 'Grande',

  'appearance.radius.title': 'Angles',
  'appearance.radius.desc': 'L’arrondi des boutons et des cartes',
  'appearance.radius.sharp': 'Nets',
  'appearance.radius.default': 'Par défaut',
  'appearance.radius.rounded': 'Arrondis',
  'appearance.radius.pill': 'Pilule',

  'appearance.density.title': 'Densité',
  'appearance.density.comfortable': 'Confortable',
  'appearance.density.compact': 'Compacte',
  'appearance.density.comfortable.desc': 'Disposition aérée pour ordinateur',
  'appearance.density.compact.desc': 'Disposition compacte, plus de contenu visible',

  'appearance.preview.title': 'Aperçu en direct',
  'appearance.preview.desc': 'Une miniature de l’app avec vos réglages actuels',
  'appearance.preview.myFiles': 'Mes fichiers',
  'appearance.preview.folder': 'Projets',

  'appearance.reset.title': 'Rétablir les réglages par défaut',
  'appearance.reset.desc': '{{theme}}, {{accent}}, taille du texte, angles et densité par défaut',
  'appearance.reset.action': 'Rétablir',
}

export default appearance
