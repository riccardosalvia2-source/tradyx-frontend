/** @type {import('tailwindcss').Config} */

// Theme colours: values are RGB triples defined in src/index.css per data-theme.
const themeColor = (name) => `rgb(var(--${name}) / <alpha-value>)`;

module.exports = {
  // Accent classes are written as `tone-${tone}` in src/components/ui/kit.tsx
  safelist: ['blue', 'violet', 'amber', 'teal', 'rose', 'positive', 'negative'].map((t) => `tone-${t}`),
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
    "./security/**/*.js"
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        'bg': themeColor('bg'),
        'surface': themeColor('surface'),
        'raised': themeColor('raised'),
        'line': themeColor('line'),
        'text': themeColor('text'),
        'muted': themeColor('muted'),
        'positive': themeColor('positive'),
        'negative': themeColor('negative'),
        'primary': themeColor('primary'),
        'on-primary': themeColor('on-primary'),
        'link': themeColor('link'),
        'blue': themeColor('blue'),
        'violet': themeColor('violet'),
        'amber': themeColor('amber'),
        'teal': themeColor('teal'),
        'rose': themeColor('rose'),
        'cat-1': themeColor('cat-1'),
        'cat-2': themeColor('cat-2'),
        'cat-3': themeColor('cat-3'),
        'cat-4': themeColor('cat-4'),
        'cat-5': themeColor('cat-5'),
        'cat-6': themeColor('cat-6'),
        slate: {
          950: '#020617',
          900: '#0f172a',
          800: '#1e293b',
          700: '#334155',
        }
      }
    },
  },
  plugins: [],
}
