import { AppError } from '../domain/errors.ts';

/** 명령이 실패한 까닭을 말하고 실패로 끝낸다 */
export function reportFailure(what: string, error: unknown) {
  console.error(error instanceof AppError ? `${what}: ${error.message}${error.detail ? ` (${error.detail})` : ''}` : error);
  process.exitCode = 1;
}
