import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react({ compiler: true }), tailwindcss()],
  resolve: { alias: { '~': '/src', '@core': '/core' } },
  server: { port: 5190, strictPort: true },
  build: { target: 'baseline-widely-available' },
});
