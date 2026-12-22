import { DatabaseError, Pool, types, type PoolClient } from 'pg';
import { AppError } from '../domain/errors.ts';

const CONNECT_MS = 3_000;
const STATEMENT_MS = 10_000;

/** bigint 는 글자로 온다. 정확히 셀 수 없는 수면 근삿값으로 바꾸지 않고 멈춘다 */
function toSafeInteger(text: string): number {
  const value = Number(text);
  if (!Number.isSafeInteger(value)) throw new AppError('data_invalid', 'unsafe integer');
  return value;
}

export function createPool(connectionString: string): Pool {
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: CONNECT_MS,
    statement_timeout: STATEMENT_MS,
    // 쉬는 연결만 남았으면 명령이 끝난다
    allowExitOnIdle: true,
    types: { getTypeParser: (oid, format) => (oid === types.builtins.INT8 ? toSafeInteger : types.getTypeParser(oid, format)) },
  });
  // 쉬는 연결이 끊긴 것까지 듣지 않으면 서버가 죽는다. 다음 요청은 새로 붙는다
  pool.on('error', (error) => console.error(`[settlement] idle connection lost (${reasonOf(error)})`));
  return pool;
}

const shared = globalThis as typeof globalThis & { settlementPool?: Pool };

/** 앱의 풀. 개발 서버는 코드를 고칠 때마다 이 파일을 다시 읽으므로, 풀이 쌓이지 않게 globalThis 에 하나만 둔다 */
export function appPool(): Pool {
  const url = process.env.DATABASE_URL;
  if (!url) throw new AppError('data_unavailable', 'DATABASE_URL 이 없습니다');
  return (shared.settlementPool ??= createPool(url));
}

export const SNAPSHOT = 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY';
export const WRITE = 'BEGIN ISOLATION LEVEL READ COMMITTED';

/** 연결 하나로 묶어서 한다. 중간에 실패하면 모두 되돌린다 */
export async function transaction<T>(pool: Pool, begin: typeof SNAPSHOT | typeof WRITE, run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect().catch((error: Error) => {
    throw new AppError('data_unavailable', reasonOf(error));
  });
  // 빌려 쓰는 동안 끊기면 기다리던 질의가 실패로 끝난다. 여기서 듣는 것은 서버가 죽지 않게 하려는 것이다
  const ignore = () => {};
  client.on('error', ignore);
  let lost: Error | undefined;
  try {
    await client.query(begin);
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    lost = await client.query('ROLLBACK').then(() => undefined, (e: Error) => e);
    // 확정한 달을 지키는 트리거가 거절한 것이다(restrict_violation). 앞에서 먼저 보지만, 지나쳐 와도 DB 의 글을 내보내지 않는다
    if (error instanceof DatabaseError && error.code === '23001') throw new AppError('month_confirmed', error.table);
    // 끊겼거나 서버가 내려가거나 시간이 넘은 것(57)은 자료 잘못이 아니다
    if (!(error instanceof AppError) && (lost || (error instanceof DatabaseError && error.code?.startsWith('57')))) throw new AppError('data_unavailable', reasonOf(error as Error));
    throw error;
  } finally {
    client.off('error', ignore);
    client.release(lost);
  }
}

const reasonOf = (error: Error & { code?: string }) => error.code ?? error.message;
