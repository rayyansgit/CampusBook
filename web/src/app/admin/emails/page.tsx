'use client';
// Email delivery log (FR-NOT-06: failures are logged for admins) and my alert choice (FR-NOT-08).
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { fmtDate, localTime } from '@/lib/time';
import type { Notification } from '@/lib/types';
import { Alert, Button, Empty, Loading, Pill, inputBase } from '@/components/ui';

type Row = Notification & { owner: { email: string } | null };
type Filter = 'problems' | 'pending' | 'sent';

export default function EmailLogPage() {
  const { profile, refreshProfile } = useAuth();
  const [filter, setFilter] = useState<Filter>('problems');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    let q = supabase.from('notifications').select('*, owner:profiles(email)').order('id', { ascending: false }).limit(100);
    if (filter === 'problems') q = q.or('email_status.eq.failed,and(email_status.eq.pending,attempts.gt.0)');
    if (filter === 'pending') q = q.in('email_status', ['pending', 'sending']);
    if (filter === 'sent') q = q.eq('email_status', 'sent');
    const { data, error: err } = await q;
    if (err) setError(friendlyError(err));
    setRows((data ?? []) as unknown as Row[]);
  }, [filter]);
  useEffect(() => { load(); }, [load]);

  async function setAlerts(v: string) {
    const { error: err } = await supabase.rpc('set_my_notifications', { p_admin_alerts: v });
    if (err) setError(friendlyError(err)); else await refreshProfile();
  }

  async function retry(id: number) {
    const { error: err } = await supabase.rpc('admin_retry_email', { p_id: id });
    if (err) setError(friendlyError(err));
    await load();
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Emails</h1>
      <div className="rounded-lg border border-gray-300 bg-white p-3 text-sm">
        <label className="flex flex-wrap items-center gap-2">
          <span className="font-medium">Email me about new requests and complaints</span>
          <select value={profile?.admin_alerts ?? 'each'} onChange={(e) => setAlerts(e.target.value)} className={inputBase}>
            <option value="each">Each one</option><option value="daily">Once a day</option><option value="off">Never</option>
          </select>
        </label>
        <p className="mt-1 text-xs text-gray-600">Safety issues and requests about to expire are always emailed at once.</p>
      </div>
      <h2 className="font-medium">Delivery log</h2>
      <select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className={inputBase}>
        <option value="problems">Failed or retrying</option><option value="pending">Waiting to be sent</option><option value="sent">Sent</option>
      </select>
      {error && <Alert>{error}</Alert>}
      {rows === null ? <Loading /> : rows.length === 0 ? <Empty>{filter === 'problems' ? 'No email problems.' : 'Nothing here.'}</Empty> : (
        <ul className="divide-y rounded-lg border border-gray-300 bg-white text-sm">
          {rows.map((n) => (
            <li key={n.id} className="flex flex-wrap items-start gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{n.subject}</p>
                <p className="text-gray-600">{n.owner?.email} - {fmtDate(n.created_at)} {localTime(n.created_at)}</p>
                {n.last_error && <p className="mt-1 break-words text-xs text-red-800">{n.last_error} (tries: {n.attempts})</p>}
              </div>
              <Pill tone={n.email_status === 'failed' ? 'red' : n.email_status === 'sent' ? 'green' : 'amber'}>{n.email_status}</Pill>
              {n.email_status === 'failed' && <Button variant="secondary" className="py-1" onClick={() => retry(n.id)}>Try again</Button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
