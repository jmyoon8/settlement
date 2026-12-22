// 화면 시험을 실제 경로에서 시작한다. 윈도우에서 드라이브 글자가 소문자(e:)인 채로 열면
// vitest 가 자기를 두 번 읽어 시험이 하나도 돌지 않는다
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';

const cwd = realpathSync.native(process.cwd());
const { status } = spawnSync(process.execPath, [join(cwd, 'node_modules/vitest/vitest.mjs'), 'run', ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(status ?? 1);
