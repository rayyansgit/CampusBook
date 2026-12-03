'use client';
// Admin shell (wireframe p.13 sidebar). Admin role only (FR-ACC-08); RLS enforces it again in the database.
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import RoleGuard from '@/components/RoleGuard';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import UnreadBadge from '@/components/UnreadBadge';
import { APPROVALS_CHANGED, COMPLAINTS_CHANGED } from '@/lib/events';

function PendingCount() {
  const [n, setN] = useState<number | null>(null);
  const [urgent, setUrgent] = useState(0);
  useEffect(() => {
    const pending = () => supabase.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'pending_approval');
    const load = () => {
      pending().then(({ count }) => setN(count ?? 0));
      pending().not('alerted_at', 'is', null).then(({ count }) => setUrgent(count ?? 0)); // FR-APR-09
    };
    load();
    window.addEventListener(APPROVALS_CHANGED, load);
    return () => window.removeEventListener(APPROVALS_CHANGED, load);
  }, []);
  return n ? <span title={urgent ? `${urgent} urgent` : undefined} className={`ml-1 rounded-full px-1.5 text-xs ${urgent ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>{n}</span> : null;
}

function ComplaintCount() {
  const [n, setN] = useState(0);
  const [safety, setSafety] = useState(false);
  useEffect(() => {
    const load = () => supabase.from('complaints').select('id, complaint_types(is_safety)').in('status', ['open', 'in_progress'])
      .then(({ data }) => {
        const rows = (data ?? []) as unknown as { complaint_types: { is_safety: boolean } | null }[];
        setN(rows.length);
        setSafety(rows.some((r) => r.complaint_types?.is_safety));
      });
    load();
    window.addEventListener(COMPLAINTS_CHANGED, load);
    return () => window.removeEventListener(COMPLAINTS_CHANGED, load);
  }, []);
  return n ? <span title={safety ? 'Includes a safety issue' : undefined} className={`ml-1 rounded-full px-1.5 text-xs ${safety ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>{n}</span> : null;
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  const { profile, signOut } = useAuth();
  const path = usePathname();
  const nav = [
    { href: '/admin/approvals/', label: 'Approvals', extra: <PendingCount /> },
    { href: '/admin/bookings/', label: 'Bookings', extra: null },
    { href: '/admin/catalog/', label: 'Catalog', extra: null },
    { href: '/admin/rules/', label: 'Rules + quotas', extra: null },
    { href: '/admin/users/', label: 'Users', extra: null },
    { href: '/admin/complaints/', label: 'Complaints', extra: <ComplaintCount /> },
    { href: '/admin/reviews/', label: 'Reviews', extra: null },
    { href: '/admin/reports/', label: 'Reports', extra: null },
    { href: '/admin/emails/', label: 'Emails', extra: null },
    { href: '/admin/audit/', label: 'Audit log', extra: null },
  ];
  return (
    <RoleGuard roles={['admin']}>
      <div className="flex min-h-screen flex-col md:flex-row">
        <aside className="border-b bg-white p-3 md:w-52 md:shrink-0 md:border-b-0 md:border-r">
          <div className="mb-3">
            <div className="font-semibold">CampusBook</div>
            <div className="text-xs text-gray-500">admin - {profile?.email}</div>
          </div>
          <nav aria-label="Admin" className="flex flex-wrap gap-2 md:flex-col">
            {nav.map((l) => (
              <Link key={l.href} href={l.href} aria-current={path?.startsWith(l.href.slice(0, -1)) ? 'page' : undefined}
                className={`rounded-md border px-3 py-2 text-sm ${path?.startsWith(l.href.slice(0, -1)) ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 bg-white hover:bg-gray-50'}`}>
                {l.label}{l.extra}
              </Link>
            ))}
          </nav>
          <div className="mt-4 flex gap-3 text-xs md:flex-col md:gap-1">
            <Link href="/notifications/" className="underline">Notifications<UnreadBadge /></Link>
            <Link href="/browse/" className="underline">Student view</Link>
            <button onClick={signOut} className="text-left underline">Sign out</button>
          </div>
        </aside>
        <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
      </div>
    </RoleGuard>
  );
}
