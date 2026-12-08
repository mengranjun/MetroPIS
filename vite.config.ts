/** 配置 Vite 及 React 插件。 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === 'pages' ? './' : '/',
  server: {
    watch: { ignored: ['**/.voice-runtime/**', '**/.tmp/**'] },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.voice-runtime/**'] },
  },
}));
