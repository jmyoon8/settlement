'use client';

import { useLinkStatus } from 'next/link';
import { LoadingBar } from '@/components/common/load-state';

/** 누른 링크의 화면을 기다리는 동안 로딩바를 보인다. Link 안에 둔다 */
export const LinkPending = () => (useLinkStatus().pending ? <LoadingBar /> : null);
