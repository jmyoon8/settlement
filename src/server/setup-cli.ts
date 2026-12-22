import { appPool } from './db.ts';
import { reportFailure } from './cli.ts';
import { migrate, readSeed, seedIfEmpty } from './setup.ts';

// npm run db:setup — 표를 만들고, 비어 있으면 예시 자료를 넣는다. 여러 번 돌려도 있는 자료를 바꾸지 않는다
try {
  const pool = appPool();
  const names = await migrate(pool);
  console.log(names.length ? `표를 만들었습니다: ${names.join(', ')}` : '표가 이미 최신입니다.');
  console.log((await seedIfEmpty(pool, readSeed)) ? '예시 자료를 넣었습니다.' : '이미 자료가 있어 그대로 두었습니다.');
} catch (error) {
  reportFailure('준비하지 못했습니다', error);
}
