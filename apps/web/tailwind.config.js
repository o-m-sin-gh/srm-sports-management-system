/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        chalk: '#F5F8FC',
        ink: '#102443',
        muted: '#53657C',
        line: '#D8E2EF',
        pitch: { DEFAULT: '#0054A6', dark: '#00366D', soft: '#E6F1FF' },
        turf: '#1674CA',
        whistle: { DEFAULT: '#F0B429', soft: '#FBF0D2', ink: '#7A5600' },
        brick: { DEFAULT: '#B4412F', soft: '#F6E3DF' },
        tide: { DEFAULT: '#3B5BA9', soft: '#E3E9F6' },
        medal: { gold: '#C9961A', silver: '#8E9A94', bronze: '#A9623A' },
      },
      fontFamily: {
        display: ['"Barlow Condensed"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        sans: ['"Hanken Grotesk"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
