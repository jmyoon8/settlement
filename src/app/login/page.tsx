import type { Metadata } from 'next';
import { LoginScreen } from '@/components/login/login-screen';

export const metadata: Metadata = { title: '로그인 | 역할별 정산' };

export default function LoginPage() {
  return <LoginScreen />;
}
