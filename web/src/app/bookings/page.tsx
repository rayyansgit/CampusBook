'use client';
// Wireframe p.8. My bookings (FR-BKG-07/08), cancel (FR-BKG-09), decision reason (FR-APR-08).
// Change time (FR-BKG-10), series actions (FR-BKG-13), check-in (FR-BKG-15), rate and edit a review (FR-REV-01, 04),
// report an issue and follow it (FR-CMP-01, 06).
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import AppShell from '@/components/AppShell';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { getSettings, runHousekeeping } from '@/lib/settings';
import { fmtRange } from '@/lib/time';
import { complaintStatus } from '@/lib/complaints';
import type { Booking, Complaint } from '@/lib/types';
import { Alert, Button, Empty, Loading, PageHeader, Pill, StatusBadge } from '@/components/ui';
import SeriesActions, { changeHref } from '@/components/booking/SeriesActions';

type Row = Booking & { resources: { name: string; building: string | null } | null; reviews: Stub | Stub[] | null; complaints: Issue[] | null };
type Issue = Pick<Complaint, 'id' | 'reference' | 'status' | 'resolution_note'>;
type Stub = { id: string; created_at: string };
/** One review per booking, so PostgREST returns an object (or null), not a list. */
const reviewOf = (b: Row) => (Array.isArray(b.reviews) ? b.reviews[0] : b.reviews) ?? null;
const LIVE = ['confirmed', 'pending_approval'];

function isUpcoming(b: Row, now: number): boolean {
  return new Date(b.end_at).getTime() >= now && (LIVE.includes(b.status) || b.status === 'rejected');
}

export default function BookingsPage() {
  const { profile } = useAuth();
  const uid = profile?.id;
  const [grace, setGrace] = useState({ before: 15, after: 15 });
  const [reviewDays, setReviewDays] = useState(7);
  const [reportDays, setReportDays] = useState(7);
  const [editHours, setEditHours] = useState(48);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [series, setSeries] = useState<{ id: string; action: 'cancel' | 'change' } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!uid) return;
    await runHousekeeping();
    const { data, error: err } = await supabase.from('bookings')
      .select('*, resources(name, building), reviews(id, created_at), complaints(id, reference, status, resolution_note)')
      .eq('is_block', false).eq('user_id', uid) // admins can read everyone's bookings; this page is only their own
      .order('start_at', { ascending: true });
    if (err) { setError(friendlyError(err)); setRows([]); return; }
    setRows((data ?? []) as Row[]);
  }, [uid]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    getSettings(['checkin_before_minutes', 'checkin_after_minutes', 'review_window_days', 'review_edit_hours', 'complaint_window_days']).then((v) => {
      setGrace({ before: Number(v.checkin_before_minutes ?? 15), after: Number(v.checkin_after_minutes ?? 15) });
      setReviewDays(Number(v.review_window_days ?? 7));
      setReportDays(Number(v.complaint_window_days ?? 7));
      setEditHours(Number(v.review_edit_hours ?? 48));
    });
  }, []);

  async function checkIn(b: Row) {
    setError(null);
    const { error: err } = await supabase.rpc('check_in', { p_booking: b.id });
    if (err) { setError(friendlyError(err)); return; }
    setFlash(`Checked in to ${b.resources?.name ?? 'your booking'}.`);
    await load();
  }

  async function cancel(b: Row) {
    if (!window.confirm(`Cancel ${b.resources?.name ?? 'this booking'}, ${fmtRange(b.start_at, b.end_at)}?`)) return;
    setError(null);
    setCancelling(b.id);
    const { error: err } = await supabase.rpc('cancel_booking', { p_booking: b.id });
    setCancelling(null);
    if (err) { setError(friendlyError(err)); return; }
    await load();
  }

  const now = Date.now();
  const upcoming = (rows ?? []).filter((b) => isUpcoming(b, now));
  const past = (rows ?? []).filter((b) => !isUpcoming(b, now)).reverse();
  const list = tab === 'upcoming' ? upcoming : past;

  return (
    <AppShell>
      <PageHeader title="My bookings" />
      <div className="grid grid-cols-2 overflow-hidden rounded-md border border-gray-300 text-sm">
        {(['upcoming', 'past'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`py-2 capitalize ${tab === t ? 'bg-gray-900 text-white' : 'bg-white'}`}>
            {t} {t === 'upcoming' && rows ? `(${upcoming.length})` : ''}
          </button>
        ))}
      </div>

      <div className="mt-4 space-y-3">
        {error && <Alert>{error}</Alert>}
        {flash && <Alert kind="success">{flash}</Alert>}
        {rows === null ? <Loading /> : list.length === 0 ? (
          <Empty>
            {tab === 'upcoming' ? <>No upcoming bookings. <Link href="/browse/" className="underline">Find a space</Link></> : 'No past bookings yet.'}
          </Empty>
        ) : list.map((b) => {
          const canCancel = LIVE.includes(b.status) && new Date(b.start_at).getTime() > now;
          const startMs = new Date(b.start_at).getTime();
          const canCheckIn = b.status === 'confirmed' && !b.checked_in_at
            && now >= startMs - grace.before * 60000 && now <= startMs + grace.after * 60000;
          const review = reviewOf(b);
          const canRate = review
            ? now <= new Date(review.created_at).getTime() + editHours * 36e5
            : b.status === 'completed' && now <= new Date(b.end_at).getTime() + reviewDays * 864e5;
          const canReport = ['confirmed', 'completed', 'no_show'].includes(b.status) && now >= startMs && now <= new Date(b.end_at).getTime() + reportDays * 864e5;
          const dashed = b.status === 'rejected' || tab === 'past';
          return (
            <article key={b.id} className={`rounded-lg border bg-white p-3 ${dashed ? 'border-dashed border-gray-400' : 'border-gray-300'}`}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-medium">{b.resources?.name ?? 'Resource'}</h2>
                <span className="flex items-center gap-1.5">{b.series_id && <Pill>Series</Pill>}<StatusBadge status={b.status} /></span>
              </div>
              <p className="mt-1 text-sm text-gray-600">
                {fmtRange(b.start_at, b.end_at)} - Ref {b.reference}
                {b.status === 'pending_approval' && ' - awaiting admin'}
              </p>
              {b.decision_reason && ['rejected', 'confirmed', 'cancelled', 'expired'].includes(b.status) && (
                <p className="mt-1 text-sm"><span className="text-gray-500">{b.status === 'confirmed' ? 'Admin note' : 'Reason'}:</span> {b.decision_reason}</p>
              )}
              {b.checked_in_at && b.status === 'confirmed' && <p className="mt-1 text-sm text-green-700">Checked in</p>}
              {b.status === 'confirmed' && !b.checked_in_at && !canCheckIn && startMs > now && (
                <p className="mt-1 text-xs text-gray-600">Check in from {grace.before} min before to {grace.after} min after the start, or it counts as a no-show.</p>
              )}
              {canCheckIn && <Button onClick={() => checkIn(b)} className="mt-3 w-full">Check in</Button>}
              {canCancel && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => (b.series_id ? setSeries({ id: b.id, action: 'cancel' }) : cancel(b))} disabled={cancelling === b.id} className="py-1.5">
                    {cancelling === b.id ? 'Cancelling...' : 'Cancel'}
                  </Button>
                  {b.series_id ? (
                    <Button variant="secondary" onClick={() => setSeries({ id: b.id, action: 'change' })} className="py-1.5">Change</Button>
                  ) : (
                    <Link href={changeHref(b)} className="rounded-md border border-gray-300 bg-white px-4 py-1.5 text-sm font-medium hover:bg-gray-50">Change</Link>
                  )}
                </div>
              )}
              {(b.complaints ?? []).map((c) => (
                <p key={c.id} className="mt-2 text-sm">
                  Issue {c.reference} <Pill tone={complaintStatus[c.status].tone}>{complaintStatus[c.status].label}</Pill>
                  {c.resolution_note && <span className="mt-0.5 block text-gray-700">{c.resolution_note}</span>}
                </p>
              ))}
              {(canRate || canReport) && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {canReport && <Link href={`/report/?id=${b.id}`} className="rounded-md border border-gray-300 bg-white px-4 py-1.5 text-sm font-medium hover:bg-gray-50">Report issue</Link>}
                  {canRate && <Link href={`/rate/?id=${b.id}`} className="rounded-md border border-gray-300 bg-white px-4 py-1.5 text-sm font-medium hover:bg-gray-50">{review ? 'Edit rating' : 'Rate'}</Link>}
                </div>
              )}
              {series?.id === b.id && (
                <SeriesActions key={series.action} booking={b} action={series.action} onClose={() => setSeries(null)}
                  onDone={(msg) => { setSeries(null); setFlash(msg); load(); }} />
              )}
            </article>
          );
        })}
      </div>
    </AppShell>
  );
}
