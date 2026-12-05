'use client';
// One person's bookings, for handling a dispute. The database logs the lookup and its reason (FR-RPT-10).
import { useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { fmtRange } from '@/lib/time';
import type { BookingStatus } from '@/lib/types';
import { Alert, Button, StatusBadge, inputBase } from '@/components/ui';

interface Row { reference: string; resource: string; start_at: string; end_at: string; status: BookingStatus }

export default function UserHistory({ userId }: { userId: string }) {
  const [reason, setReason] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function look(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const { data, error: err } = await supabase.rpc('admin_user_history', { p_user: userId, p_reason: reason });
    if (err) setError(friendlyError(err)); else setRows((data ?? []) as Row[]);
  }

  return (
    <div className="border-t pt-3">
      <h3 className="font-medium">Booking history</h3>
      {rows === null ? (
        <form onSubmit={look} className="mt-1 space-y-2">
          <p className="text-xs text-gray-600">For disputes only. Your name and reason go in the audit log.</p>
          <div className="flex flex-wrap gap-2">
            <input aria-label="Reason for the lookup" required placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputBase} flex-1`} />
            <Button type="submit" variant="secondary">Look up</Button>
          </div>
          {error && <Alert>{error}</Alert>}
        </form>
      ) : rows.length === 0 ? <p className="mt-1 text-gray-600">No bookings.</p> : (
        <ul className="mt-1 max-h-80 divide-y overflow-y-auto">
          {rows.map((r) => (
            <li key={r.reference} className="py-2">
              <div className="flex items-start justify-between gap-2"><span>{r.resource}</span><StatusBadge status={r.status} /></div>
              <p className="text-xs text-gray-600">{r.reference} - {fmtRange(r.start_at, r.end_at)}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
