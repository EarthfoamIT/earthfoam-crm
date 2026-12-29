/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Manrope', 'Segoe UI', 'sans-serif'],
      },
      colors: {
        brand: 'var(--ef-brand)',
        'brand-hover': 'var(--ef-brand-hover)',
        'brand-solid': 'var(--ef-tonal-brand-solid)',
        'brand-bg': 'var(--ef-tonal-brand-bg)',
        'brand-text': 'var(--ef-tonal-brand-text)',
        ink: 'var(--ef-ink)',
        body: 'var(--ef-text)',
        muted: 'var(--ef-text-muted)',
        surface: 'var(--ef-surface)',
        'surface-muted': 'var(--ef-surface-muted)',
        'surface-subtle': 'var(--ef-surface-subtle)',
        border: 'var(--ef-border)',
        'border-subtle': 'var(--ef-border-subtle)',
      },
    },
  },
  plugins: [],
};
