import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Caminhos relativos: o site funciona também numa subpasta.
  base: './',
  plugins: [react()],
})
