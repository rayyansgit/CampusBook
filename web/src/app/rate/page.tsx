'use client';
// Wireframe p.10. Rate a completed booking (FR-REV-01, 02, 03), or edit the review within 48 h (FR-REV-04). URL: /rate/?id=<booking>
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import AppShell from '@/components/AppShell';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { getSettings } from '@/lib/settings';
import { fmtRange } from '@/lib/time';
import type { Booking, Review } from '@/lib/types';
import { Alert, Button, Field, Loading, PageHeader, inputCls } from '@/components/ui';
import Stars from '@/components/Stars';

type Row = Booking & { resources: { name: string } | null };

function RateForm() {
  const id = useSearchParams().get('id') ?? '';
  const router = useRouter();
  const [booking, setBooking] = useState<Row | null | undefined>(undefined);
  const [mine, setMine] = useState<Review | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) { setBooking(null); return; }
    supabase.from('bookings').select('*, resources(name)').eq('id', id).maybeSingle()
      .then(({ data }) => setBooking(data as Row | null));
    supabase.from('reviews').select('*').eq('booking_id', id).maybeSingle().then(({ data }) => {
      const r = data as Review | null;
      if (r) { setMine(r); setRating(r.rating); setComment(r.comment ?? ''); }
    });
    getSettings(['review_window_days']).then((v) => setDays(Number(v.review_window_days ?? 7)));
  }, [id]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (rating === 0) { setError(friendlyError('REVIEW_RATING')); return; }
    setError(null);
    setBusy(true);
    const values = { p_rating: rating, p_comment: comment.trim() || null };
    const { error: err } = mine
      ? await supabase.rpc('edit_review', { p_review: mine.id, ...values })
      : await supabase.rpc('submit_review', { p_booking: id, ...values });
    setBusy(false);
    if (err) { setError(friendlyError(err)); return; }
    router.push('/bookings/');
  }

  if (booking === undefined) return <Loading />;
  if (booking === null) return (<><PageHeader title="Rate your booking" back="/bookings/" /><Alert>{friendlyError('NOT_FOUND')}</Alert></>);

  return (
    <>
      <PageHeader title="Rate your booking" back="/bookings/" />
      <div className="rounded-lg border border-gray-300 bg-white p-3">
        <p className="font-medium">{booking.resources?.name}</p>
        <p className="text-sm text-gray-600">{fmtRange(booking.start_at, booking.end_at)} - Ref {booking.reference}</p>
      </div>
      <form onSubmit={submit} className="mt-5 space-y-5">
        <div>
          <p className="mb-1 text-sm font-medium text-gray-800">How was it?</p>
          <Stars value={rating} onChange={setRating} />
        </div>
        <Field label="Comment (optional, 500 max)" htmlFor="comment">
          <textarea id="comment" rows={4} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} className={inputCls} />
          <p className="mt-1 text-right text-xs text-gray-600">{comment.length} / 500</p>
        </Field>
        <p className="text-xs text-gray-600">{mine ? 'You can change a review for a short time after posting it.' : `Open for ${days} days after the booking.`} Other users see the rating and comment without your name.</p>
        {error && <Alert>{error}</Alert>}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy} className="flex-1 py-3">{busy ? 'Sending...' : mine ? 'Save changes' : 'Submit'}</Button>
          <Button type="button" variant="secondary" onClick={() => router.push('/bookings/')} className="flex-1 py-3">Skip</Button>
        </div>
      </form>
    </>
  );
}

export default function RatePage() {
  return <AppShell><Suspense fallback={<Loading />}><RateForm /></Suspense></AppShell>;
}
