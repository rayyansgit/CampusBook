'use client';
// FR-BKG-13: cancel or change this occurrence, this and all following, or the whole series.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { localDate, localTime } from '@/lib/time';
import type { Booking } from '@/lib/types';
import { Alert, Button, inputCls } from '@/components/ui';

type Scope = 'one' | 'following' | 'all';
const SCOPES: [Scope, string][] = [['one', 'This one only'], ['following', 'This and all following'], ['all', 'The whole series']];

export function changeHref(b: Booking): string {
  return `/book/?id=${b.resource_id}&change=${b.id}&date=${localDate(b.start_at)}&start=${localTime(b.start_at)}&end=${localTime(b.end_at)}`;
}

export default function SeriesActions({ booking, action, onClose, onDone }: {
  booking: Booking; action: 'cancel' | 'change'; onClose: () => void; onDone: (msg: string) => void;
}) {
  const router = useRouter();
  const [scope, setScope] = useState<Scope>('one');
  const [start, setStart] = useState(localTime(booking.start_at));
  const [end, setEnd] = useState(localTime(booking.end_at));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function apply() {
    setError(null);
    if (action === 'change' && scope === 'one') { router.push(changeHref(booking)); return; }
    setBusy(true);
    const { data, error: err } = action === 'cancel'
      ? await supabase.rpc('cancel_series', { p_booking: booking.id, p_scope: scope })
      : await supabase.rpc('change_series', { p_booking: booking.id, p_scope: scope, p_start: start, p_end: end });
    setBusy(false);
    if (err) { setError(`${friendlyError(err)}${action === 'change' ? ' Nothing was moved.' : ''}`); return; }
    const n = Number(data);
    onDone(`${n} booking${n === 1 ? '' : 's'} ${action === 'cancel' ? 'cancelled' : 'moved'}.`);
  }

  return (
    <div className="mt-3 space-y-3 rounded-md border border-gray-300 bg-gray-50 p-3 text-sm">
      <fieldset className="space-y-1">
        <legend className="mb-1 font-medium">{action === 'cancel' ? 'Cancel which dates?' : 'Change which dates?'}</legend>
        {SCOPES.map(([s, label]) => (
          <label key={s} className="flex items-center gap-2 py-0.5">
            <input type="radio" name={`scope-${booking.id}`} checked={scope === s} onChange={() => setScope(s)} /> {label}
          </label>
        ))}
        <p className="text-xs text-gray-600">Dates already past are never changed.</p>
      </fieldset>
      {action === 'change' && scope !== 'one' && (
        <div className="flex flex-wrap items-center gap-2">
          <input type="time" step={300} aria-label="New start" value={start} onChange={(e) => setStart(e.target.value)} className={`${inputCls} w-32`} />
          <span>to</span>
          <input type="time" step={300} aria-label="New end" value={end} onChange={(e) => setEnd(e.target.value)} className={`${inputCls} w-32`} />
        </div>
      )}
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <Button variant={action === 'cancel' ? 'danger' : 'primary'} onClick={apply} disabled={busy} className="py-1.5">
          {busy ? 'Saving...' : action === 'cancel' ? 'Cancel these' : scope === 'one' ? 'Pick a new time' : 'Move these'}
        </Button>
        <Button variant="secondary" onClick={onClose} className="py-1.5">Keep</Button>
      </div>
    </div>
  );
}
