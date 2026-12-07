'use client';
// Hide or restore a review (FR-REV-06). Hidden ones leave the public list and the average; the action is audited.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { fmtDate } from '@/lib/time';
import type { Review } from '@/lib/types';
import { Alert, Button, Empty, Loading, Pill, inputBase } from '@/components/ui';

type Row = Review & { resources: { name: string } | null };

export default function AdminReviewsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [show, setShow] = useState<'all' | 'visible' | 'hidden'>('all');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('reviews').select('*, resources(name)').order('created_at', { ascending: false }).limit(200);
    if (err) setError(friendlyError(err));
    setRows((data ?? []) as Row[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function hide(r: Row) {
    setError(null);
    const { error: err } = await supabase.rpc('hide_review', { p_review: r.id, p_hidden: !r.hidden });
    if (err) setError(friendlyError(err));
    await load();
  }

  const shown = (rows ?? []).filter((r) => show === 'all' || r.hidden === (show === 'hidden'));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Reviews</h1>
      <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value as typeof show)} className={inputBase}>
        <option value="all">All reviews</option><option value="visible">Visible</option><option value="hidden">Hidden</option>
      </select>
      {error && <Alert>{error}</Alert>}
      {rows === null ? <Loading /> : shown.length === 0 ? <Empty>No reviews here.</Empty> : (
        <ul className="divide-y rounded-lg border border-gray-300 bg-white text-sm">
          {shown.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{r.resources?.name} - {r.rating} / 5 {r.hidden && <Pill tone="red">Hidden</Pill>}</p>
                {r.comment && <p className="mt-1 break-words text-gray-800">{r.comment}</p>}
                <p className="mt-1 text-xs text-gray-600">{fmtDate(r.created_at)}</p>
              </div>
              <Button variant="secondary" className="py-1" onClick={() => hide(r)}>{r.hidden ? 'Show again' : 'Hide'}</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
