'use client';

import { useEffect, useRef, useState } from 'react';
import { COPY } from '@/components/copy';
import { downloadSettlement, type Query } from '@/lib/settlement-api';

/** 지금 보는 목록을 엑셀 파일로 받는다 */
export function useDownload(query: Query, fileName: string) {
  const { role, dealerId, month } = query;
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  // 떠나면 내려받기도 끊는다. 늦게 도착한 이전 화면의 파일이 저장되지 않게 한다
  const leaving = useRef<AbortController | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    leaving.current = ctrl;
    return () => {
      ctrl.abort();
      setError('');
    };
  }, [role, dealerId, month]);

  async function download() {
    setError('');
    setDownloading(true);
    const signal = leaving.current?.signal;
    try {
      const blob = await downloadSettlement(query, signal);
      if (signal?.aborted) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      if (signal?.aborted) return;
      setError((error as Error).message || COPY.downloadError);
    } finally {
      setDownloading(false);
    }
  }
  return { download, downloading, error };
}
