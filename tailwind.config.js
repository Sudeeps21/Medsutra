/** @type {import('tailwindcss').Config} */
import colors from 'tailwindcss/colors';

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        medsutra: {
          50:  '#F0FDF4',
          100: '#DCFCE7',
          200: '#BBF7D0',
          500: '#22C55E',
          600: '#16A34A',
          700: '#15803D',
          900: '#14532D',
        },
        primary: colors.teal[600],
        draft: colors.amber[500],
        gap: colors.amber[500],
        safety: colors.red[600],
        stop: colors.red[600],
        verified: colors.green[600],
      },
      fontSize: {
        base: ['18px', { lineHeight: '1.5' }],
        sm: ['16px', { lineHeight: '1.45' }],
        xs: ['16px', { lineHeight: '1.4' }],
      },
      minHeight: {
        tap: '56px',
      },
      minWidth: {
        tap: '56px',
      },
    },
  },
  plugins: [],
};
