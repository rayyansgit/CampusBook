'use client';
// Wireframe p.5 "Recurring" tab. FR-BKG-11 (daily / weekly, ends on a date or after N),
// FR-BKG-12 (every date is checked and conflicts are listed; skip them or abandon - nothing is dropped silently).
import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { fmtDate } from '@/lib/time';
import { Alert, Button, Field, inputCls } from '@/components/ui';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface Occurrence { occurs_on: string; start_at: string; end_at: string; ok: boolean; reason: string | null }

/** ISO weekday (1 = Monday) of a 'YYYY-MM-DD' date. */
function isoDow(date: string): number {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export default function RecurringPanel({ resourceId, date, start, end, attendees, purpose, needsApproval, onBack, onBooked }: {
  resourceId: string; date: string; start: string; end: string; attendees: number; purpose: string;
  needsApproval: boolean; onBack: () => void; onBooked: (dates: number) => void;
}) {
  const [freq, setFreq] = useState<'daily' | 'weekly'>('weekly');
  const [weekdays, setWeekdays] = useState<number[]>([isoDow(date)]);
  const [endsBy, setEndsBy] = useState<'count' | 'date'>('count');
  const [count, setCount] = useState(4);
  const [until, setUntil] = useState(date);
  const [preview, setPreview] = useState<Occurrence[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const args = () => ({
    p_resource: resourceId, p_freq: freq, p_weekdays: freq === 'weekly' ? weekdays : [],
    p_first: date, p_until: endsBy === 'date' ? until : null, p_count: endsBy === 'count' ? count : null,
    p_start: start, p_end: end, p_attendees: attendees, p_purpose: purpose.trim() || null,
  });

  async function check() {
    setError(null);
    if (needsApproval && !purpose.trim()) { setError(friendlyError('PURPOSE_REQUIRED')); return; }
    if (freq === 'weekly' && weekdays.length === 0) { setError('Pick at least one weekday.'); return; }
    setBusy(true);
    const { data, error: err } = await supabase.rpc('preview_series', args());
    setBusy(false);
    if (err) { setError(friendlyError(err)); return; }
    setPreview((data ?? []) as Occurrence[]);
  }

  async function book() {
    if (!preview) return;
    setError(null);
    setBusy(true);
    const skip = preview.filter((o) => !o.ok).map((o) => o.occurs_on);
    const { error: err } = await supabase.rpc('create_series', { ...args(), p_skip: skip });
    setBusy(false);
    if (err) {
      setError(`${friendlyError(err)} Nothing was booked - check the dates again.`);
      setPreview(null);
      return;
    }
    onBooked(preview.length - skip.length);
  }

  const okCount = preview?.filter((o) => o.ok).length ?? 0;
  const bad = preview?.filter((o) => !o.ok) ?? [];

  return (
    <div className="space-y-4">
      <Field label="Repeat" htmlFor="freq">
        <select id="freq" value={freq} onChange={(e) => { setFreq(e.target.value as 'daily' | 'weekly'); setPreview(null); }} className={inputCls}>
          <option value="weekly">Weekly</option>
          <option value="daily">Daily</option>
        </select>
      </Field>
      {freq === 'weekly' && (
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-gray-800">On</legend>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((d, i) => {
              const on = weekdays.includes(i + 1);
              return (
                <button key={d} type="button" aria-pressed={on} onClick={() => { setWeekdays(on ? weekdays.filter((w) => w !== i + 1) : [...weekdays, i + 1]); setPreview(null); }}
                  className={`min-w-[2.75rem] rounded-md border px-2 py-1.5 text-sm ${on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 bg-white'}`}>
                  {d}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium text-gray-800">Ends</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="ends" checked={endsBy === 'count'} onChange={() => { setEndsBy('count'); setPreview(null); }} />
          After
          <input type="number" min={1} max={52} value={count} aria-label="Number of dates" disabled={endsBy !== 'count'}
            onChange={(e) => { setCount(Math.max(1, Number(e.target.value) || 1)); setPreview(null); }} className={`${inputCls} w-20`} />
          dates
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="ends" checked={endsBy === 'date'} onChange={() => { setEndsBy('date'); setPreview(null); }} />
          On
          <input type="date" min={date} value={until} aria-label="Last date" disabled={endsBy !== 'date'}
            onChange={(e) => { setUntil(e.target.value); setPreview(null); }} className={`${inputCls} w-44`} />
        </label>
      </fieldset>

      {error && <Alert>{error}</Alert>}

      {!preview ? (
        <Button type="button" onClick={check} disabled={busy || !start || !end} className="w-full py-3">{busy ? 'Checking...' : 'Check dates'}</Button>
      ) : (
        <div className="space-y-3">
          <ul className="divide-y rounded-lg border border-gray-300 bg-white text-sm">
            {preview.map((o) => (
              <li key={o.occurs_on} className="flex items-center justify-between gap-3 px-3 py-2">
                <span>{fmtDate(o.occurs_on)} {start}-{end}</span>
                {o.ok ? <span className="text-green-700">Free</span> : <span className="text-right text-red-700">{friendlyError(o.reason)}</span>}
              </li>
            ))}
          </ul>
          {bad.length > 0 && (
            <Alert kind="info">{bad.length} of {preview.length} dates cannot be booked. Book the other {okCount} and skip these, or abandon the series.</Alert>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" onClick={book} disabled={busy || okCount === 0} className="flex-1 py-3">
              {busy ? 'Booking...' : bad.length ? `Book ${okCount}, skip ${bad.length}` : `Book all ${okCount}`}
            </Button>
            <Button type="button" variant="secondary" onClick={() => { setPreview(null); onBack(); }} className="flex-1 py-3">Abandon</Button>
          </div>
        </div>
      )}
    </div>
  );
}
