/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#0a0612',
        panel: '#130e20',
        border: '#241a38',
        magenta: '#e25bff',
        cyan: '#00d4ff',
        vm: {
          bg: '#0a0612',
          panel: '#130e20',
          border: '#241a38',
          accent: '#e25bff',
          cyan: '#00d4ff',
          good: '#10b981',
          warn: '#f59e0b',
          bad: '#ef4444',
        },
      },
      fontFamily: {
        sans: ['Inter', 'sans-serif'],
        display: ['Outfit', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
