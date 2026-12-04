'use client';
import { useEffect } from 'react';
import { reportUnhandled } from '@/lib/live/report';
export default function ProblemReporter() {
  useEffect(() => {
    const failed = (event: ErrorEvent) => reportUnhandled(event.error ?? event.message);
    const rejected = (event: PromiseRejectionEvent) => reportUnhandled(event.reason);
    window.addEventListener('error', failed);
    window.addEventListener('unhandledrejection', rejected);
    return () => {
      window.removeEventListener('error', failed);
      window.removeEventListener('unhandledrejection', rejected);
    };
  }, []);
  return null;
}
