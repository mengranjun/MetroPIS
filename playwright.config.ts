/** 配置 Chrome 端到端测试、预览服务器和超时。 */
import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests', testMatch: '**/*.e2e.ts', timeout: 90_000, workers: 1,
  use: { baseURL: 'http://127.0.0.1:5173', channel: 'chrome', headless: true, viewport: {width:1440,height:1080}, acceptDownloads:true },
  webServer: { command: 'npm run dev', url:'http://127.0.0.1:5173/api/health', reuseExistingServer:true, timeout:30_000 },
});
