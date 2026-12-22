import { defineConfig } from '@playwright/test';

// 빌드한 앱을 실제 브라우저로 눌러 본다. 처음 한 번 npx playwright install chromium 이 필요하다
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  // 화면을 보는 시험이라 한 번 실패를 다시 돌려 덮지 않는다
  retries: 0,
  workers: 3,
  reporter: 'list',
  use: { baseURL: 'http://localhost:3200', viewport: { width: 1440, height: 900 }, locale: 'ko-KR' },
  webServer: { command: 'npm run build && npm start -- -p 3200', url: 'http://localhost:3200/login', timeout: 600_000 },
});
