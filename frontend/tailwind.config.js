import colors from 'tailwindcss/colors'

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // One neutral family everywhere. Tailwind's default `gray` and `slate`
        // are both blue-tinted, and ~800 hand-written `text-gray-*` / `bg-slate-*`
        // classes across the app reached for them. Pointing both at zinc turns
        // every one of those neutral without editing each call site, which is
        // what keeps text, borders and surfaces from drifting apart in hue.
        gray:  colors.zinc,
        slate: colors.zinc,
        // The old navy scale. 700-950 are the dark surfaces a few standalone
        // pages (share view, admin) still paint with, so they follow the
        // neutral palette; 50-600 stay as the sky tints they always were.
        avikeep: {
          50:  '#f0f9ff',
          100: '#e0f2fe',
          200: '#bae6fd',
          300: '#7dd3fc',
          400: '#38bdf8',
          500: '#0ea5e9',
          600: '#0284c7',
          700: '#17171b',
          800: '#101013',
          900: '#0c0c0f',
          950: '#09090b',
        },
        // Dynamic accent colour — value injected at runtime by AppearanceContext
        // into the CSS variable --color-accent on document.documentElement.
        accent: {
          DEFAULT: 'var(--color-accent)',
          light:   'var(--color-accent-light)',
          dark:    'var(--color-accent-dark)',
        },
        // Semantic theme tokens (also injected at runtime)
        theme: {
          base:    'var(--bg-base)',
          surface: 'var(--bg-surface)',
          elevated:'var(--bg-elevated)',
        },
        // Semantic surface / text / border aliases. Exposing these as Tailwind
        // colours is what lets a component write `bg-surface text-secondary
        // border-default` instead of an inline style object — which is how
        // ~250 raw hex literals ended up in components in the first place.
        surface: {
          DEFAULT:  'var(--bg-surface)',
          base:     'var(--bg-base)',
          elevated: 'var(--bg-elevated)',
          overlay:  'var(--bg-overlay)',
          // The product rail sits one step below the canvas, so it reads as the
          // frame of the app rather than as a panel inside it.
          rail:     'var(--bg-rail)',
          // Translucent overlays rather than fixed colours, so a hover or a
          // selection lifts whatever it sits on instead of painting over it.
          hover:    'var(--bg-hover)',
          selected: 'var(--bg-selected)',
        },
        // The high-contrast "inverse" pair: near-white on dark themes, near-black
        // on light. It is the primary button and the active product tile, which
        // is what lets a monochrome accent still produce an unmistakable
        // primary action (the old zinc gradient read as disabled).
        inverse: {
          DEFAULT: 'var(--inverse-bg)',
          fg:      'var(--inverse-fg)',
          hover:   'var(--inverse-hover)',
        },
        content: {
          DEFAULT:   'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          tertiary:  'var(--text-tertiary)',
          muted:     'var(--text-muted)',
        },
        line: {
          subtle:  'var(--border-subtle)',
          DEFAULT: 'var(--border-default)',
          strong:  'var(--border-strong)',
        },
        // State colours. Each has a solid value plus `soft` (tinted
        // background) and `border` companions, so a status pill is one
        // decision instead of three hand-picked rgba() literals.
        success: {
          DEFAULT: 'var(--color-success)',
          soft:    'var(--color-success-soft)',
          border:  'var(--color-success-border)',
        },
        warning: {
          DEFAULT: 'var(--color-warning)',
          soft:    'var(--color-warning-soft)',
          border:  'var(--color-warning-border)',
        },
        danger: {
          DEFAULT: 'var(--color-danger)',
          soft:    'var(--color-danger-soft)',
          border:  'var(--color-danger-border)',
        },
        info: {
          DEFAULT: 'var(--color-info)',
          soft:    'var(--color-info-soft)',
          border:  'var(--color-info-border)',
        },
      },
      // Eight-step scale replacing 21 ad-hoc sizes. Each entry carries its own
      // line height so vertical rhythm can't drift per call site.
      fontSize: {
        '2xs':  ['var(--text-2xs)',  { lineHeight: 'var(--text-2xs-lh)' }],
        xs:     ['var(--text-xs)',   { lineHeight: 'var(--text-xs-lh)' }],
        sm:     ['var(--text-sm)',   { lineHeight: 'var(--text-sm-lh)' }],
        base:   ['var(--text-base)', { lineHeight: 'var(--text-base-lh)' }],
        lg:     ['var(--text-lg)',   { lineHeight: 'var(--text-lg-lh)' }],
        xl:     ['var(--text-xl)',   { lineHeight: 'var(--text-xl-lh)' }],
        '2xl':  ['var(--text-2xl)',  { lineHeight: 'var(--text-2xl-lh)' }],
        '3xl':  ['var(--text-3xl)',  { lineHeight: 'var(--text-3xl-lh)' }],
        // Graphite: page titles and the display headline (Home, sign-in).
        title:   ['var(--text-title)',   { lineHeight: 'var(--text-title-lh)' }],
        display: ['var(--text-display)', { lineHeight: 'var(--text-display-lh)' }],
      },
      fontFamily: {
        sans: ['Inter Variable', 'Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      borderRadius: {
        none: '0px',
        sm:      'var(--radius-sm, 4px)',
        DEFAULT: 'var(--radius-sm, 4px)',
        md:      'var(--radius-md, 8px)',
        lg:      'var(--radius-md, 8px)',
        xl:      'var(--radius-lg, 12px)',
        '2xl':   'var(--radius-xl, 16px)',
        '3xl':   'var(--radius-xl, 16px)',
        full:    'var(--radius-full, 9999px)',
      },
      boxShadow: {
        // One elevation scale, theme-aware via the CSS vars. Replaces ad-hoc
        // shadow-lg / shadow-2xl picks, and is what carries depth now that
        // backdrop-blur is being removed.
        //   xs  hairline separation (inputs, list rows)
        //   sm  cards at rest
        //   md  dropdowns, popovers, tooltips
        //   lg  dialogs, sheets, command palette
        xs: 'var(--shadow-xs)',
        sm: 'var(--shadow-sm)',
        md: 'var(--shadow-md)',
        lg: 'var(--shadow-lg)',
        accent:    '0 4px 14px 0 var(--color-accent-shadow)',
        'accent-lg':'0 8px 30px 0 var(--color-accent-shadow)',
      },
      animation: {
        'pulse-slow':   'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'float':        'float 6s ease-in-out infinite',
        'fade-in':      'fadeIn 0.2s ease forwards',
        'slide-up':     'slideUp 0.25s ease forwards',
        'scale-in':     'scaleIn 0.15s ease forwards',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%':      { transform: 'translateY(-10px)' },
        },
        fadeIn: {
          from: { opacity: '0' },
          to:   { opacity: '1' },
        },
        slideUp: {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to:   { opacity: '1', transform: 'translateY(0)' },
        },
        scaleIn: {
          from: { opacity: '0', transform: 'scale(0.95)' },
          to:   { opacity: '1', transform: 'scale(1)' },
        },
      },
      transitionDuration: {
        // Tied to the CSS var so .no-animations can kill everything
        DEFAULT: 'var(--transition-speed, 200ms)',
        fast: 'var(--duration-fast)',
        base: 'var(--duration-base)',
        slow: 'var(--duration-slow)',
      },
      transitionTimingFunction: {
        // Two curves, matching --ease-* in index.css. `out` for anything
        // arriving on screen, `in-out` for movement between known states.
        out:     'var(--ease-out)',
        'in-out':'var(--ease-in-out)',
      },
    },
  },
  plugins: [
    // `light:` variant — ThemeContext/AppearanceContext adds the `light` class on <html>
    function ({ addVariant }) {
      addVariant('light', 'html.light &')
    },
    // `midnight:` variant — for midnight-specific overrides
    function ({ addVariant }) {
      addVariant('midnight', 'html.theme-midnight &')
    },
    // `compact:` variant — density-compact is set on <html>
    function ({ addVariant }) {
      addVariant('compact', '[data-density="compact"] &')
    },
  ],
}
