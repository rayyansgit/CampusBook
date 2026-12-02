'use client';
// Wireframe p.11. Report an issue on a booked resource (FR-CMP-01, 02, 03). URL: /report/?id=<booking>
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import AppShell from '@/components/AppShell';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { PHOTO_BUCKET, PHOTO_TYPES, PHOTO_MAX_BYTES } from '@/lib/complaints';
import { fmtRange } from '@/lib/time';
import type { Booking, Complaint, ComplaintType } from '@/lib/types';
import { Alert, Button, Field, Loading, PageHeader, inputCls } from '@/components/ui';

type Row = Booking & { resources: { name: string } | null };

function ReportForm() {
  const id = useSearchParams().get('id') ?? '';
  const { profile } = useAuth();
  const [booking, setBooking] = useState<Row | null | undefined>(undefined);
  const [types, setTypes] = useState<ComplaintType[]>([]);
  const [type, setType] = useState('');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<Complaint | null>(null);

  useEffect(() => {
    if (!id) { setBooking(null); return; }
    supabase.from('bookings').select('*, resources(name)').eq('id', id).maybeSingle().then(({ data }) => setBooking(data as Row | null));
    supabase.from('complaint_types').select('*').eq('is_active', true).order('sort').then(({ data }) => setTypes((data ?? []) as ComplaintType[]));
  }, [id]);

  function pick(f: File | null) {
    setError(null);
    if (f && (!PHOTO_TYPES.includes(f.type) || f.size > PHOTO_MAX_BYTES)) {
      setPhoto(null);
      setError('The photo must be a JPG, PNG or WebP of 5 MB or less.');
      return;
    }
    setPhoto(f);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!type) { setError(friendlyError('COMPLAINT_TYPE')); return; }
    if (!description.trim()) { setError(friendlyError('COMPLAINT_DESCRIPTION')); return; }
    setError(null);
    setBusy(true);
    let path: string | null = null;
    if (photo && profile) {
      path = `${profile.id}/${crypto.randomUUID()}.${photo.type.split('/')[1]}`;
      const { error: upErr } = await supabase.storage.from(PHOTO_BUCKET).upload(path, photo, { contentType: photo.type });
      if (upErr) { setBusy(false); setError('The photo could not be uploaded. Remove it or try again.'); return; }
    }
    const { data, error: err } = await supabase.rpc('submit_complaint', { p_booking: id, p_type: type, p_description: description.trim(), p_photo: path });
    setBusy(false);
    if (err) { setError(friendlyError(err)); return; }
    setSent(data as Complaint);
  }

  if (booking === undefined) return <Loading />;
  if (booking === null) return (<><PageHeader title="Report an issue" back="/bookings/" /><Alert>{friendlyError('NOT_FOUND')}</Alert></>);
  if (sent) {
    return (
      <div className="space-y-3 pt-6 text-center">
        <h1 className="text-2xl font-semibold">Report sent</h1>
        <p className="text-sm text-gray-600">Reference {sent.reference}. You can follow its status under the booking.</p>
        <Link href="/bookings/" className="block rounded-md bg-gray-900 py-2.5 text-sm font-medium text-white">My bookings</Link>
      </div>
    );
  }

  return (
    <>
      <PageHeader title="Report an issue" back="/bookings/" />
      <div className="rounded-lg border border-gray-300 bg-white p-3">
        <p className="font-medium">{booking.resources?.name}</p>
        <p className="text-sm text-gray-600">{fmtRange(booking.start_at, booking.end_at)} - Ref {booking.reference}</p>
      </div>
      <form onSubmit={submit} className="mt-5 space-y-5">
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-gray-800">Issue type</legend>
          <div className="grid grid-cols-2 gap-2">
            {types.map((t) => (
              <button key={t.id} type="button" aria-pressed={type === t.id} onClick={() => setType(t.id)}
                className={`rounded-md border px-3 py-2.5 text-sm ${type === t.id ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 bg-white'}`}>{t.name}</button>
            ))}
          </div>
        </fieldset>
        {types.find((t) => t.id === type)?.is_safety && <Alert kind="info">Safety issues alert the admins immediately. In an emergency, call campus security first.</Alert>}
        <Field label="Description (required)" htmlFor="desc">
          <textarea id="desc" required rows={4} value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} />
        </Field>
        <Field label="Photo (optional)" htmlFor="photo" hint="JPG, PNG or WebP, up to 5 MB.">
          <input id="photo" type="file" accept={PHOTO_TYPES.join(',')} onChange={(e) => pick(e.target.files?.[0] ?? null)} className="block w-full text-sm" />
        </Field>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" disabled={busy} className="w-full py-3">{busy ? 'Sending...' : 'Submit'}</Button>
      </form>
    </>
  );
}

export default function ReportPage() {
  return <AppShell><Suspense fallback={<Loading />}><ReportForm /></Suspense></AppShell>;
}
