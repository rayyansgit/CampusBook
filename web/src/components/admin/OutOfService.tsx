'use client';
// From a complaint: take the resource out of service for a period (FR-CMP-07).
// The admin first sees every booking that will be cancelled, then confirms.
import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { fmtRange, fromLocalInput } from '@/lib/time';
import type { Booking, Complaint } from '@/lib/types';
import { Alert, Button, Field, inputCls } from '@/components/ui';

export default function OutOfService({ complaint, onDone, onClose }: { complaint: Complaint; onDone: (msg: string) => void; onClose: () => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [affected, setAffected] = useState<Booking[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const period = () => ({ p_from: fromLocalInput(from), p_to: fromLocalInput(to) });

  async function preview() {
    setError(null);
    if (!from || !to || to <= from) { setError(friendlyError('INVALID_RANGE')); return; }
    if (!reason.trim()) { setError(friendlyError('CANCEL_REASON_REQUIRED')); return; }
    setBusy(true);
    const { data, error: err } = await supabase.rpc('bookings_in_period', { p_resource: complaint.resource_id, ...period() });
    setBusy(false);
    if (err) setError(friendlyError(err)); else setAffected((data ?? []) as Booking[]);
  }

  async function confirm() {
    if (!affected) return;
    setBusy(true);
    const { data, error: err } = await supabase.rpc('take_out_of_service', {
      p_complaint: complaint.id, ...period(), p_reason: reason.trim(), p_expected: affected.length,
    });
    setBusy(false);
    if (err) { setError(friendlyError(err)); setAffected(null); return; }
    onDone(`Out of service for that period. ${data} booking(s) cancelled.`);
  }

  const edit = (set: (v: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setAffected(null); };

  return (
    <div className="space-y-3 rounded-lg border border-gray-400 p-3">
      <h3 className="font-medium">Mark out of service</h3>
      <Field label="From" htmlFor="oos-from"><input id="oos-from" type="datetime-local" value={from} onChange={edit(setFrom)} className={inputCls} /></Field>
      <Field label="To" htmlFor="oos-to"><input id="oos-to" type="datetime-local" value={to} onChange={edit(setTo)} className={inputCls} /></Field>
      <Field label="Reason (sent to the people affected)" htmlFor="oos-reason"><input id="oos-reason" value={reason} onChange={edit(setReason)} className={inputCls} /></Field>
      {error && <Alert>{error}</Alert>}
      {affected && (
        affected.length === 0 ? <Alert kind="info">No bookings are affected.</Alert> : (
          <div>
            <Alert>{affected.length} booking(s) will be cancelled and their users told:</Alert>
            <ul className="mt-2 max-h-48 divide-y overflow-y-auto text-xs">
              {affected.map((b) => <li key={b.id} className="py-1">{b.reference} - {fmtRange(b.start_at, b.end_at)}</li>)}
            </ul>
          </div>
        )
      )}
      <div className="flex flex-wrap gap-2">
        {affected === null
          ? <Button onClick={preview} disabled={busy}>Check bookings</Button>
          : <Button variant="danger" onClick={confirm} disabled={busy}>{affected.length ? `Confirm and cancel ${affected.length}` : 'Confirm'}</Button>}
        <Button variant="secondary" onClick={onClose}>Back</Button>
      </div>
    </div>
  );
}
