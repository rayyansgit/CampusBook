'use client';
// Audit log of admin actions, newest first (NFR-SEC-04). Read-only: the database writes it.
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { fmtDate, localTime } from '@/lib/time';
import { Alert, Button, Empty, Loading, inputBase } from '@/components/ui';

interface Entry { id: number; at: string; action: string; target_id: string | null; details: Record<string, unknown>; actor: { full_name: string | null; email: string } | null }
const AREAS = ['bookings', 'resources', 'categories', 'blackouts', 'profiles', 'app_settings', 'allowed_domains', 'quota_rules', 'quota_exemptions', 'reviews', 'complaints', 'users'];
const PAGE = 50;

const text = (v: unknown) => (v === null || v === undefined ? '-' : typeof v === 'object' ? JSON.stringify(v) : String(v));
/** {col: [old, new]} from the trigger, or free-form details such as a lookup. */
function describe(d: Record<string, unknown>): string {
  return Object.entries(d).filter(([k]) => !['id', 'created_at'].includes(k))
    .map(([k, v]) => (Array.isArray(v) && v.length === 2 ? (v[0] === null ? `${k}: ${text(v[1])}` : `${k}: ${text(v[0])} to ${text(v[1])}`) : `${k}: ${text(v)}`)).join('; ');
}

export default function AuditPage() {
  const [area, setArea] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let q = supabase.from('audit_log').select('*, actor:profiles(full_name, email)').order('id', { ascending: false }).limit(limit);
    if (area) q = q.like('action', `${area}.%`);
    q.then(({ data, error: err }) => {
      if (err) setError(friendlyError(err));
      setRows((data ?? []) as unknown as Entry[]);
    });
  }, [area, limit]);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Audit log</h1>
      <select aria-label="Area" value={area} onChange={(e) => { setArea(e.target.value); setLimit(PAGE); }} className={inputBase}>
        <option value="">Everything</option>
        {AREAS.map((a) => <option key={a} value={a}>{a.replace(/_/g, ' ')}</option>)}
      </select>
      {error && <Alert>{error}</Alert>}
      {rows === null ? <Loading /> : rows.length === 0 ? <Empty>No admin actions recorded yet.</Empty> : (
        <div className="overflow-x-auto rounded-lg border border-gray-300 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-600"><tr>{['When', 'Admin', 'Action', 'On', 'Details'].map((h) => <th key={h} className="border-b px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b align-top last:border-0">
                  <td className="whitespace-nowrap px-3 py-2">{fmtDate(r.at)} {localTime(r.at)}</td>
                  <td className="px-3 py-2">{r.actor?.full_name || r.actor?.email || '-'}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{r.action}</td>
                  <td className="px-3 py-2">{r.target_id}</td>
                  <td className="max-w-md break-words px-3 py-2 text-xs text-gray-700">{describe(r.details)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows && rows.length === limit && <Button variant="secondary" onClick={() => setLimit(limit + PAGE)}>Show more</Button>}
    </div>
  );
}
