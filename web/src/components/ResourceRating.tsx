'use client';
// Average, count and recent comments on the resource page, without names (FR-REV-05).
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fmtDate } from '@/lib/time';

interface Summary { average: number | null; count: number; recent: { rating: number; comment: string; on: string }[] }

export default function ResourceRating({ resourceId }: { resourceId: string }) {
  const [r, setR] = useState<Summary | null>(null);
  useEffect(() => {
    supabase.rpc('resource_rating', { p_resource: resourceId }).then(({ data }) => setR((data as Summary | null) ?? null));
  }, [resourceId]);
  if (!r) return null;
  return (
    <section className="mt-4 rounded-lg border border-gray-300 bg-white p-3 text-sm">
      <h2 className="font-medium">Reviews</h2>
      {r.count === 0 ? <p className="mt-1 text-gray-600">No ratings yet.</p> : (
        <>
          <p className="mt-1"><span aria-hidden className="text-amber-700">&#9733;</span> <b>{Number(r.average).toFixed(1)}</b> out of 5 ({r.count} rating{r.count === 1 ? '' : 's'})</p>
          {r.recent.length > 0 && (
            <ul className="mt-2 divide-y">
              {r.recent.map((c, i) => (
                <li key={i} className="py-2">
                  <p className="break-words">{c.comment}</p>
                  <p className="text-xs text-gray-600">{c.rating} / 5 - {fmtDate(c.on)}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
