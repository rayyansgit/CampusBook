'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { AuthProvider } from '@/lib/auth';
export default function Providers({ children }: { children: ReactNode }) {
  // Clickjacking: never run inside someone else's page (GitHub Pages cannot send frame-ancestors).
  const [framed, setFramed] = useState(false);
  useEffect(() => { setFramed(window.top !== window.self); }, []);
  if (framed) return null;
  return <AuthProvider>{children}</AuthProvider>;
}
