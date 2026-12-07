'use client';
// Per resource: no-shows, ratings, complaints, waitlist demand and approvals (FR-RPT-05 to 08).
import type { QualityRow } from '@/lib/types';
import { num, pct, ratio } from '@/lib/reports';

const COLUMNS = ['Resource', 'No-show rate', 'Rating', 'Complaints open / resolved', 'Days to resolve', 'Waitlist joins', 'Requests', 'Approved', 'Days to decide'];

export default function QualityTable({ rows }: { rows: QualityRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-gray-600"><tr>{COLUMNS.map((c, i) => <th key={c} className={`py-1.5 pr-3 align-bottom font-medium ${i ? 'text-right' : ''}`}>{c}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.resource_id} className="border-t tabular-nums hover:bg-gray-50">
              <td className="py-1.5 pr-3">{r.name}</td>
              <td className="py-1.5 pr-3 text-right">{pct(ratio(r.no_shows, r.no_shows + r.attended))}</td>
              <td className="py-1.5 pr-3 text-right">{r.rating_count ? `${num(ratio(r.rating_sum, r.rating_count))} (${r.rating_count})` : '-'}</td>
              <td className="py-1.5 pr-3 text-right">{r.complaints_open} / {r.complaints_resolved}</td>
              <td className="py-1.5 pr-3 text-right">{num(ratio(Number(r.resolve_days), r.complaints_resolved))}</td>
              <td className="py-1.5 pr-3 text-right">{r.waitlisted}</td>
              <td className="py-1.5 pr-3 text-right">{r.approved + r.rejected + r.undecided}</td>
              <td className="py-1.5 pr-3 text-right">{pct(ratio(r.approved, r.approved + r.rejected))}</td>
              <td className="py-1.5 pr-3 text-right">{num(ratio(Number(r.decide_days), r.approved + r.rejected))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
