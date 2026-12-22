'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ChevronRightIcon } from 'lucide-react';
import { Brand } from '@/components/common/brand';
import { forget } from '@/components/common/use-settlement';
import { LOGIN } from '@/components/copy';
import { forgetPrescriptions } from '@/components/prescription/use-prescriptions';
import { primaryButton } from '@/components/styles';
import { ACCOUNTS } from '@/lib/accounts';
import { pathAfterLogin } from '@/lib/routes';
import { login as requestLogin } from '@/lib/session-api';
import { cn } from '@/lib/utils';

const input = 'h-11 w-full rounded-lg border border-input bg-card px-3 text-body-md font-normal';

export function LoginScreen() {
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    forget();
    forgetPrescriptions();
  }, []);

  async function login(id: string, password: string) {
    setPending(true);
    setError('');
    const result = await requestLogin(id, password);
    if ('home' in result) {
      // 로그인 쿠키로 첫 화면부터 다시 받는다. 건네받은 주소로 왔으면 그 주소로 간다(내 화면이 아니면 proxy 가 내 화면으로 보낸다)
      window.location.assign(pathAfterLogin(window.location.search) ?? result.home);
      return;
    }
    setError(result.error || LOGIN.error);
    setPending(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void login(id, password);
  }

  return (
    <main className="flex flex-1 items-center justify-center p-4 lg:p-8">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-xl border bg-card shadow-card lg:grid-cols-2">
        <section className="flex flex-col gap-6 p-6 lg:p-8">
          <Brand />
          <div>
            <h1 className="text-heading-md font-bold">{LOGIN.title}</h1>
            <p className="text-body-sm text-muted-foreground">{LOGIN.desc}</p>
          </div>
          <form onSubmit={submit} className="flex flex-col gap-4">
            {/* 계정이 옆에 다 있으니 브라우저가 이 주소에 저장해 둔 다른 계정을 채우지 않게 한다 */}
            <label className="flex flex-col gap-1 text-body-sm font-medium">
              {LOGIN.id}
              <input className={input} value={id} onChange={(e) => setId(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} required />
            </label>
            <label className="flex flex-col gap-1 text-body-sm font-medium">
              {LOGIN.password}
              <input className={input} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
            </label>
            <button
              type="submit"
              disabled={pending}
              className={cn(primaryButton, 'h-12 text-body-md disabled:bg-primary/70')}
            >
              {LOGIN.submit}
            </button>
            {/* 버튼 아래에 한 줄 자리를 잡아 둔다. 오류가 떠도 버튼이 밀리지 않는다 */}
            <p role="alert" className="-mb-2 min-h-6 text-body-sm text-destructive">
              {error}
            </p>
          </form>
        </section>
        <section aria-labelledby="accounts" className="flex flex-col gap-4 border-t bg-muted p-6 lg:border-t-0 lg:border-l lg:p-8">
          <div>
            <h2 id="accounts" className="text-body-md font-bold">
              {LOGIN.accounts.title}
            </h2>
            <p className="text-body-sm text-muted-foreground">{LOGIN.accounts.desc}</p>
          </div>
          <ul className="divide-y overflow-hidden rounded-lg border bg-card">
            {ACCOUNTS.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void login(a.id, a.password)}
                  className="flex min-h-11 w-full items-center gap-2 px-4 text-left text-body-sm transition-colors duration-150 -outline-offset-2! hover:bg-accent"
                >
                  <span className="w-22 shrink-0 font-bold whitespace-nowrap">{a.name}</span>
                  <span className="flex min-w-0 flex-1 flex-col py-1 text-body-sm text-muted-foreground sm:flex-row sm:gap-4">
                    <span className="sm:w-24">
                      <span className="sr-only">{LOGIN.id} </span>
                      {a.id}
                    </span>
                    <span>
                      <span className="sr-only">{LOGIN.password} </span>
                      {a.password}
                    </span>
                  </span>
                  <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
