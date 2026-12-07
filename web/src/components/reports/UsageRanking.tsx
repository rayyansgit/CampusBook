'use client';
// Resources from most to least booked, with utilization (FR-RPT-02, 03). A table, so every number is readable without the bars.
import type { UsageRow } from '@/lib/types';
import { pct, utilization } from '@/lib/reports';

export default function UsageRanking({ rows }: { rows: UsageRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-gray-600">
          <tr><th className="py-1.5 pr-2 font-medium">#</th><th className="py-1.5 pr-3 font-medium">Resource</th><th className="w-1/2 py-1.5 pr-3 font-medium">Utilization</th>
            <th className="py-1.5 pr-3 text-right font-medium">Bookings</th><th className="py-1.5 text-right font-medium">Hours</th></tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const u = utilization(r);
            const tip = `${r.name}: ${Number(r.booked_hours)} of ${Number(r.bookable_hours)} bookable hours`;
            return (
              <tr key={r.resource_id} title={tip} className="border-t hover:bg-gray-50">
                <td className="py-1.5 pr-2 text-gray-600">{i + 1}</td>
                <td className="py-1.5 pr-3"><span className="block">{r.name}</span><span className="block text-xs text-gray-600">{r.category}</span></td>
                <td className="py-1.5 pr-3">
                  <div className="flex items-center gap-2">
                    <div className="h-3 min-w-[4rem] flex-1 bg-gray-100" aria-hidden>
                      <div className="h-3 rounded-r" style={{ width: `${Math.min(100, (u ?? 0) * 100)}%`, background: '#2370cd' }} />
                    </div>
                    <span className="w-10 text-right tabular-nums">{pct(u)}</span>
                  </div>
                </td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{r.bookings}</td>
                <td className="py-1.5 text-right tabular-nums">{Number(r.booked_hours)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
