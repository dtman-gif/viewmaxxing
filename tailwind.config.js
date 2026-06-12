/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        vm: {
          bg: '#0a0a0b',
          panel: '#13131a',
          border: '#222230',
          accent: '#7c3aed',
          good: '#10b981',
          warn: '#f59e0b',
          bad: '#ef4444',
        },
      },
    },
  },
  plugins: [],
};
