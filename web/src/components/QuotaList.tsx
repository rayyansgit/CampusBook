'use client';
// What is left of my limits (FR-QUO-08): on one resource and day, or on everything.
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { quotaAmount, quotaText } from '@/lib/quota';
import { toISO } from '@/lib/time';
import type { MyQuota } from '@/lib/types';

export default function QuotaList({ resourceId, date, empty }: { resourceId?: string; date?: string; empty?: string }) {
  const [rows, setRows] = useState<MyQuota[] | null>(null);
  useEffect(() => {
    if (date !== undefined && !date) return; // the date field is being edited
    supabase.rpc('my_quotas', { ...(resourceId ? { p_resource: resourceId } : {}), ...(date ? { p_at: toISO(date, '12:00') } : {}) })
      .then(({ data }) => setRows((data ?? []) as MyQuota[]));
  }, [resourceId, date]);

  if (!rows) return null;
  if (rows.length === 0) return empty ? <p className="text-sm text-gray-600">{empty}</p> : null;
  return (
    <ul className="divide-y rounded-lg border border-gray-300 bg-white text-sm">
      {rows.map((q) => {
        const left = Math.max(0, q.max_value - q.used);
        return (
          <li key={q.id} className="p-3">
            <div className="flex justify-between gap-2">
              <span>{q.name}{!resourceId && q.name !== q.scope ? ` (${q.scope})` : ''}</span>
              <b className={left === 0 ? 'text-red-700' : ''}>{quotaAmount(q.metric, left)} left</b>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded bg-gray-200" aria-hidden>
              <div className="h-full bg-gray-800" style={{ width: `${Math.min(100, (q.used / q.max_value) * 100)}%` }} />
            </div>
            <p className="mt-1 text-xs text-gray-600">{Number(q.used)} of {quotaText(q.metric, Number(q.max_value))}{q.subject === 'society' ? ', shared by your society' : ''}</p>
          </li>
        );
      })}
    </ul>
  );
}
