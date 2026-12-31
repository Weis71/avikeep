import type en from '../en/appearance'

const appearance: Record<keyof typeof en, string> = {
  'appearance.mode.title': 'Режим отображения',
  'appearance.mode.desc': 'Базовый цветовой режим, на котором строится всё приложение',
  'appearance.mode.light.desc': 'Светлые, чистые поверхности',
  'appearance.mode.dark.desc': 'Глубокая и не утомляет глаза',
  'appearance.mode.midnight.desc': 'Чистый чёрный, максимальный контраст',
  'appearance.mode.system.desc': 'Как на вашем устройстве',

  'appearance.accent.title': 'Акцентный цвет',
  'appearance.accent.desc': 'Для кнопок, ссылок и выделения',
  'appearance.accent.ink': 'Чернила',
  'appearance.accent.blue': 'Синий',
  'appearance.accent.cyan': 'Бирюзовый',
  'appearance.accent.emerald': 'Изумрудный',
  'appearance.accent.violet': 'Фиолетовый',
  'appearance.accent.indigo': 'Индиго',
  'appearance.accent.pink': 'Розовый',
  'appearance.accent.rose': 'Малиновый',
  'appearance.accent.orange': 'Оранжевый',
  'appearance.accent.amber': 'Янтарный',

  'appearance.presets.title': 'Быстрые пресеты',
  'appearance.presets.desc': 'Примените готовый стиль одним нажатием',
  'appearance.preset.ink': 'Чернила',
  'appearance.preset.oledBlue': 'OLED синий',
  'appearance.preset.ember': 'Угли',
  'appearance.preset.cyberpunk': 'Киберпанк',
  'appearance.preset.neonRose': 'Неоновый розовый',
  'appearance.preset.cleanLight': 'Чистая светлая',
  'appearance.preset.compactDev': 'Компактная для разработчиков',

  'appearance.font.title': 'Размер текста',
  'appearance.font.desc': 'Базовый размер всего текста',
  'appearance.font.small': 'Мелкий',
  'appearance.font.default': 'Обычный',
  'appearance.font.large': 'Крупный',

  'appearance.radius.title': 'Углы',
  'appearance.radius.desc': 'Насколько скруглены кнопки и карточки',
  'appearance.radius.sharp': 'Острые',
  'appearance.radius.default': 'Обычные',
  'appearance.radius.rounded': 'Скруглённые',
  'appearance.radius.pill': 'Таблетка',

  'appearance.density.title': 'Плотность',
  'appearance.density.comfortable': 'Свободная',
  'appearance.density.compact': 'Компактная',
  'appearance.density.comfortable.desc': 'Просторная компоновка для компьютера',
  'appearance.density.compact.desc': 'Компактная компоновка, видно больше',

  'appearance.preview.title': 'Живой предпросмотр',
  'appearance.preview.desc': 'Миниатюра приложения с вашими текущими настройками',
  'appearance.preview.myFiles': 'Мои файлы',
  'appearance.preview.folder': 'Проекты',

  'appearance.reset.title': 'Сбросить настройки',
  'appearance.reset.desc': '{{theme}}, {{accent}}, обычные размер текста, углы и плотность',
  'appearance.reset.action': 'Сбросить',
}

export default appearance
