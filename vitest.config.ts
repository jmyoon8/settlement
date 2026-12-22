import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// 화면 부품의 시험만 여기서 돌린다. 계산·공개 범위·API 는 node --test 로 돌린다
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { environment: 'jsdom', include: ['tests/ui/**/*.test.tsx'], testTimeout: 15_000 },
});
