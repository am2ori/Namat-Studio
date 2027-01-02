/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./mobile/web/index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Tajawal"', '"Cairo"', '"IBM Plex Sans Arabic"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        namat: {
          ink: '#111318',
          darkBg: '#0B0C0F',
          darkCard: '#14161D',
          lightBg: '#FAF9F6',
          lightInk: '#111216',
          crimson: '#E11D48',
          crimsonLight: '#FB7185',
          emerald: '#059669',
          emeraldLight: '#34D399',
        },
      },
    },
  },
  plugins: [],
};
