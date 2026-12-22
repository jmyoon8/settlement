// Stop: 코드가 바뀌었으면 타입·린트·테스트를 돌리고, 실패하면 한 번 되돌려 보내 고치게 한다.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const input = JSON.parse(readFileSync(0, 'utf8'));
const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
process.chdir(root);
if (!existsSync('node_modules/next')) process.exit(0);
// 에이전트가 고치는 중이면 중간 상태라 실패가 당연하다. 모두 끝난 뒤의 차례에서 검사한다
if (input.background_tasks?.some((task) => task.type === 'subagent')) process.exit(0);

const walk = (path) => {
  if (!existsSync(path)) return [];
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).flatMap((name) => walk(join(path, name)));
};
const hash = createHash('sha256');
for (const file of ['src', 'tests', 'data', 'db', 'package.json', 'tsconfig.json', 'next.config.ts', 'eslint.config.mjs', 'vitest.config.ts'].flatMap(walk).sort())
  hash.update(file).update(readFileSync(file));
const now = hash.digest('hex');
const stampPath = 'node_modules/.cache/claude-check';
if (existsSync(stampPath) && readFileSync(stampPath, 'utf8') === now) process.exit(0);

const steps = [
  ['타입 준비', ['node_modules/next/dist/bin/next', 'typegen']],
  ['타입 검사', ['node_modules/typescript/bin/tsc', '--noEmit', '--pretty', 'false']],
  ['린트', ['node_modules/eslint/bin/eslint.js']],
  ['테스트', ['--env-file-if-exists=.env.local', '--import', './tests/test-env.ts', '--test', 'tests/**/*.test.ts']],
  ['화면 테스트', ['tests/ui/run.mjs']],
];
for (const [name, args] of steps) {
  const run = spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', NEXT_TELEMETRY_DISABLED: '1' } });
  if (run.status === 0) continue;
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`.trim().slice(-3000);
  if (input.stop_hook_active) {
    // 한 번 고쳤는데도 실패하면 붙잡지 않고 사용자에게 알린다
    console.log(JSON.stringify({ systemMessage: `자동 확인: ${name} 실패가 남아 있어요.\n${output.slice(-600)}` }));
  } else {
    console.log(JSON.stringify({ decision: 'block', reason: `자동 확인에서 ${name} 실패. 이번 작업 때문이면 고치고, 아니면 사용자에게 그대로 알린다.\n${output}` }));
  }
  process.exit(0);
}
mkdirSync('node_modules/.cache', { recursive: true });
writeFileSync(stampPath, now);
