import type en from '../en/appearance'

const appearance: Record<keyof typeof en, string> = {
  'appearance.mode.title': 'Modo de exibição',
  'appearance.mode.desc': 'O modo de cor base sobre o qual o resto do app é construído',
  'appearance.mode.light.desc': 'Superfícies claras e limpas',
  'appearance.mode.dark.desc': 'Profundo e confortável para os olhos',
  'appearance.mode.midnight.desc': 'Preto puro, contraste máximo',
  'appearance.mode.system.desc': 'Acompanha o seu dispositivo',

  'appearance.accent.title': 'Cor de destaque',
  'appearance.accent.desc': 'Usada em botões, links e seleções',
  'appearance.accent.ink': 'Tinta',
  'appearance.accent.blue': 'Azul',
  'appearance.accent.cyan': 'Ciano',
  'appearance.accent.emerald': 'Esmeralda',
  'appearance.accent.violet': 'Violeta',
  'appearance.accent.indigo': 'Índigo',
  'appearance.accent.pink': 'Rosa',
  'appearance.accent.rose': 'Framboesa',
  'appearance.accent.orange': 'Laranja',
  'appearance.accent.amber': 'Âmbar',

  'appearance.presets.title': 'Predefinições rápidas',
  'appearance.presets.desc': 'Aplique um visual pronto com um clique',
  'appearance.preset.ink': 'Tinta',
  'appearance.preset.oledBlue': 'Azul OLED',
  'appearance.preset.ember': 'Brasa',
  'appearance.preset.cyberpunk': 'Cyberpunk',
  'appearance.preset.neonRose': 'Rosa neon',
  'appearance.preset.cleanLight': 'Claro limpo',
  'appearance.preset.compactDev': 'Dev compacto',

  'appearance.font.title': 'Tamanho do texto',
  'appearance.font.desc': 'Tamanho base de todo o texto',
  'appearance.font.small': 'Pequeno',
  'appearance.font.default': 'Padrão',
  'appearance.font.large': 'Grande',

  'appearance.radius.title': 'Cantos',
  'appearance.radius.desc': 'O quanto botões e cartões são arredondados',
  'appearance.radius.sharp': 'Retos',
  'appearance.radius.default': 'Padrão',
  'appearance.radius.rounded': 'Arredondados',
  'appearance.radius.pill': 'Pílula',

  'appearance.density.title': 'Densidade',
  'appearance.density.comfortable': 'Confortável',
  'appearance.density.compact': 'Compacta',
  'appearance.density.comfortable.desc': 'Layout espaçoso para desktop',
  'appearance.density.compact.desc': 'Layout compacto, mais conteúdo visível',

  'appearance.preview.title': 'Pré-visualização ao vivo',
  'appearance.preview.desc': 'Uma miniatura do app com as suas configurações atuais',
  'appearance.preview.myFiles': 'Meus arquivos',
  'appearance.preview.folder': 'Projetos',

  'appearance.reset.title': 'Restaurar padrões',
  'appearance.reset.desc': '{{theme}}, {{accent}}, tamanho do texto, cantos e densidade padrão',
  'appearance.reset.action': 'Restaurar',
}

export default appearance
