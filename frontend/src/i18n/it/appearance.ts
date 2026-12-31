import type en from '../en/appearance'

const appearance: Record<keyof typeof en, string> = {
  'appearance.mode.title': 'Modalità di visualizzazione',
  'appearance.mode.desc': 'La modalità colore di base su cui si costruisce il resto dell’app',
  'appearance.mode.light.desc': 'Superfici chiare e pulite',
  'appearance.mode.dark.desc': 'Profondo e riposante per gli occhi',
  'appearance.mode.midnight.desc': 'Nero puro, contrasto massimo',
  'appearance.mode.system.desc': 'Segue il tuo dispositivo',

  'appearance.accent.title': 'Colore di accento',
  'appearance.accent.desc': 'Usato per pulsanti, link e selezioni',
  'appearance.accent.ink': 'Inchiostro',
  'appearance.accent.blue': 'Blu',
  'appearance.accent.cyan': 'Ciano',
  'appearance.accent.emerald': 'Smeraldo',
  'appearance.accent.violet': 'Viola',
  'appearance.accent.indigo': 'Indaco',
  'appearance.accent.pink': 'Rosa',
  'appearance.accent.rose': 'Lampone',
  'appearance.accent.orange': 'Arancione',
  'appearance.accent.amber': 'Ambra',

  'appearance.presets.title': 'Preimpostazioni rapide',
  'appearance.presets.desc': 'Applica uno stile curato con un clic',
  'appearance.preset.ink': 'Inchiostro',
  'appearance.preset.oledBlue': 'Blu OLED',
  'appearance.preset.ember': 'Brace',
  'appearance.preset.cyberpunk': 'Cyberpunk',
  'appearance.preset.neonRose': 'Rosa neon',
  'appearance.preset.cleanLight': 'Chiaro pulito',
  'appearance.preset.compactDev': 'Dev compatto',

  'appearance.font.title': 'Dimensione del testo',
  'appearance.font.desc': 'Dimensione di base di tutto il testo',
  'appearance.font.small': 'Piccola',
  'appearance.font.default': 'Predefinita',
  'appearance.font.large': 'Grande',

  'appearance.radius.title': 'Angoli',
  'appearance.radius.desc': 'Quanto sono arrotondati pulsanti e schede',
  'appearance.radius.sharp': 'Netti',
  'appearance.radius.default': 'Predefiniti',
  'appearance.radius.rounded': 'Arrotondati',
  'appearance.radius.pill': 'Pillola',

  'appearance.density.title': 'Densità',
  'appearance.density.comfortable': 'Comoda',
  'appearance.density.compact': 'Compatta',
  'appearance.density.comfortable.desc': 'Layout spazioso per desktop',
  'appearance.density.compact.desc': 'Layout compatto, più contenuti visibili',

  'appearance.preview.title': 'Anteprima dal vivo',
  'appearance.preview.desc': 'Una miniatura dell’app con le tue impostazioni attuali',
  'appearance.preview.myFiles': 'I miei file',
  'appearance.preview.folder': 'Progetti',

  'appearance.reset.title': 'Ripristina le impostazioni predefinite',
  'appearance.reset.desc': '{{theme}}, {{accent}}, dimensione del testo, angoli e densità predefiniti',
  'appearance.reset.action': 'Ripristina',
}

export default appearance
