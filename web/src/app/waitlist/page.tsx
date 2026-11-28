'use client';
// Wireframe p.9. My waitlist entries and my place in each queue (FR-CON-04, FR-CON-05), offers with a claim countdown (FR-CON-06, 07),
// accept / decline / leave (FR-CON-08).
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import AppShell from '@/components/AppShell';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { runHousekeeping } from '@/lib/settings';
import { fmtRange } from '@/lib/time';
import type { Booking, WaitlistEntry } from '@/lib/types';
import NotificationList from '@/components/NotificationList';
import { Alert, Button, Empty, Loading, PageHeader, Pill } from '@/components/ui';

/** Time left to claim: '1:42' hours:minutes, or '42s' in the last minute. */
function left(iso: string, now: number): string {
  const secs = Math.max(0, Math.floor((new Date(iso).getTime() - now) / 1000));
  if (secs < 60) return `${secs}s`;
  return `${Math.floor(secs / 3600)}:${String(Math.floor((secs % 3600) / 60)).padStart(2, '0')}`;
}

export default function WaitlistPage() {
  const [rows, setRows] = useState<WaitlistEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [flash, setFlash] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    await runHousekeeping(); // passes on offers that ran out
    const { data, error: err } = await supabase.rpc('my_waitlist');
    if (err) setError(friendlyError(err));
    setRows((data ?? []) as WaitlistEntry[]);
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const refresh = setInterval(load, 30000);
    return () => { clearInterval(tick); clearInterval(refresh); };
  }, [load]);

  async function act(w: WaitlistEntry, kind: 'accept' | 'decline' | 'leave') {
    setError(null); setFlash(null); setBusy(w.id);
    const { data, error: err } = kind === 'accept'
      ? await supabase.rpc('accept_offer', { p_entry: w.id })
      : await supabase.rpc('leave_waitlist', { p_entry: w.id, p_decline: kind === 'decline' });
    setBusy(null);
    if (err) setError(friendlyError(err));
    else if (kind === 'accept') {
      const b = data as Booking;
      setFlash(b.status === 'pending_approval' ? `Request ${b.reference} sent for approval.` : `Booked: ${b.reference}.`);
    } else setFlash(kind === 'decline' ? 'Offer declined.' : 'You left the waitlist.');
    await load();
  }

  const live = (rows ?? []).filter((w) => w.status === 'waiting' || w.status === 'offered');

  return (
    <AppShell>
      <PageHeader title="Waitlist" action={<Link href="/how-it-works/" className="text-sm underline">How it works</Link>} />
      <div className="space-y-3">
        {error && <Alert>{error}</Alert>}
        {flash && <Alert kind="success">{flash}</Alert>}
        {rows === null ? <Loading /> : live.length === 0 ? (
          <Empty>You are not waiting for anything. When a slot is taken, choose Join waitlist. <Link href="/browse/" className="underline">Browse</Link></Empty>
        ) : live.map((w) => (
          <article key={w.id} className={`rounded-lg border bg-white p-3 ${w.status === 'offered' ? 'border-2 border-green-700' : 'border-gray-300'}`}>
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-medium">{w.resource_name}{w.status === 'offered' && ' - Offer!'}</h2>
              {w.status === 'offered' && w.offer_expires_at
                ? <Pill tone="green">claim in {left(w.offer_expires_at, now)}</Pill>
                : <Pill>#{w.queue_position} in queue</Pill>}
            </div>
            <p className="mt-1 text-sm text-gray-600">{fmtRange(w.start_at, w.end_at)}</p>
            <div className="mt-3 flex gap-2">
              {w.status === 'offered' ? (<>
                <Button onClick={() => act(w, 'accept')} disabled={busy === w.id} className="flex-1">Accept</Button>
                <Button variant="secondary" onClick={() => act(w, 'decline')} disabled={busy === w.id} className="flex-1">Decline</Button>
              </>) : <Button variant="secondary" onClick={() => act(w, 'leave')} disabled={busy === w.id} className="py-1.5">Leave</Button>}
            </div>
          </article>
        ))}
      </div>
      <section className="mt-8">
        <div className="mb-2 flex items-center justify-between"><h2 className="font-medium">Notifications</h2><Link href="/notifications/" className="text-sm underline">See all</Link></div>
        <NotificationList limit={5} />
      </section>
    </AppShell>
  );
}
