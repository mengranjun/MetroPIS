/** 配置 Vite 及 React 插件。 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === 'pages' ? './' : '/',
  // Keep the framework reusable when a new vehicle preset or editor changes the application bundle.
  build: { rollupOptions: { output: { manualChunks(id) {
    if (/\/node_modules\/(?:react|react-dom|scheduler)\//.test(id.replaceAll('\\', '/'))) return 'react-runtime';
  } } } },
  server: {
    watch: { ignored: ['**/.voice-runtime/**', '**/.tmp/**'] },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.voice-runtime/**'] },
  },
}));
