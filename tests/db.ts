import './test-env.ts';
import { randomBytes } from 'node:crypto';
import { after, before } from 'node:test';
import { Pool } from 'pg';
import type { Dataset } from '../src/domain/types.ts';
import { appPool, createPool } from '../src/server/db.ts';
import { startLogin } from '../src/server/logins.ts';
import { migrate, readSeed, seedIfEmpty } from '../src/server/setup.ts';
import { accountOf } from './fixtures.ts';

/** 시험마다 새 schema 를 만들고 끝나면 지운다. 다른 시험이나 앱의 자료와 섞이지 않는다 */
export async function openDb(data?: Dataset) {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error('TEST_DATABASE_URL 이 없습니다. 시험용 데이터베이스를 만들고 .env.local 에 적은 뒤 npm test 로 돌려 주십시오(.env.example 참고).');
  const schema = `t_${process.pid}_${randomBytes(4).toString('hex')}`;
  const url = new URL(base);
  url.searchParams.set('options', `-c search_path=${schema}`);
  const admin = new Pool({ connectionString: base, max: 1, allowExitOnIdle: true });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = createPool(url.href);
  const drop = async () => {
    await pool.end();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  };
  try {
    await migrate(pool);
    if (data) await seedIfEmpty(pool, () => data);
  } catch (error) {
    await drop();
    throw error;
  }
  return { url: url.href, pool, drop };
}

/** route.ts 를 부르는 시험에 쓴다. 앱이 여는 풀이 예시 자료를 넣은 시험용 schema 로 가게 한다 */
export function seededApp() {
  let db: Awaited<ReturnType<typeof openDb>> | undefined;
  before(async () => {
    db = await openDb(readSeed());
    process.env.DATABASE_URL = db.url;
  });
  after(async () => {
    if (!db) return;
    await appPool().end();
    await db.drop();
  });
}

/** 이 계정으로 정말 로그인한 쿠키. seededApp 을 부른 시험에서 쓴다 */
export async function loginCookie(id: string) {
  const { access, refresh } = await startLogin(accountOf(id));
  return `settlement_access=${access}; settlement_refresh=${refresh}`;
}
