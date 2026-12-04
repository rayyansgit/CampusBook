'use client';
// Busiest times, day by hour (FR-RPT-04). Each cell also holds its number, so the colour is never the only cue.
import type { HeatCell } from '@/lib/types';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const STEPS = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e']; // light to dark = few to many

export default function Heatmap({ cells }: { cells: HeatCell[] }) {
  if (cells.length === 0) return <p className="text-sm text-gray-600">No bookings in this period.</p>;
  const n = new Map(cells.map((c) => [`${c.dow}-${c.hour}`, c.bookings]));
  const max = Math.max(...cells.map((c) => c.bookings));
  const first = Math.min(8, ...cells.map((c) => c.hour));
  const last = Math.max(17, ...cells.map((c) => c.hour));
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  return (
    <div className="relative overflow-x-auto">{/* relative: keeps the hidden labels inside the scroller */}
      <table className="w-full table-fixed border-separate border-spacing-0.5 text-center text-xs" style={{ minWidth: 340 }}>
        <thead><tr><th className="w-12"><span className="sr-only">Hour</span></th>{DAYS.map((d) => <th key={d} className="font-medium text-gray-600">{d}</th>)}</tr></thead>
        <tbody>
          {hours.map((h) => (
            <tr key={h}>
              <th className="pr-1 text-right font-normal text-gray-600">{String(h).padStart(2, '0')}:00</th>
              {DAYS.map((d, i) => {
                const v = n.get(`${i + 1}-${h}`) ?? 0;
                const step = v === 0 ? -1 : Math.min(STEPS.length - 1, Math.ceil((v / max) * STEPS.length) - 1);
                return (
                  <td key={d} title={`${d} ${String(h).padStart(2, '0')}:00: ${v} booking${v === 1 ? '' : 's'}`}
                    className="h-6 rounded-sm tabular-nums hover:outline hover:outline-2 hover:outline-gray-900"
                    style={{ background: step < 0 ? '#f3f4f6' : STEPS[step], color: step >= 4 ? '#fff' : '#111827' }}>
                    {v || <span className="sr-only">0</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
