'use client';
// Wireframe p.18. Admin dashboard with date, category and resource filters (FR-RPT-01). Totals only, no individuals (FR-RPT-10). CSV export (FR-RPT-09).
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { downloadCsv } from '@/lib/csv';
import { num, pct, ratio, sum, utilization } from '@/lib/reports';
import { addDays, todayLocal } from '@/lib/time';
import type { Category, HeatCell, QualityRow, Resource, UsageRow } from '@/lib/types';
import { Alert, Button, Empty, Loading, inputBase } from '@/components/ui';
import Heatmap from '@/components/reports/Heatmap';
import QualityTable from '@/components/reports/QualityTable';
import Tile from '@/components/reports/Tile';
import UsageRanking from '@/components/reports/UsageRanking';

const PRESETS: [string, number][] = [['Last 7 days', 7], ['Last 30 days', 30], ['Last 90 days', 90], ['Last year', 365]];
interface Data { usage: UsageRow[]; heat: HeatCell[]; quality: QualityRow[] }

export default function ReportsPage() {
  const today = todayLocal();
  const [from, setFrom] = useState(addDays(today, -29));
  const [to, setTo] = useState(today);
  const [category, setCategory] = useState('');
  const [resource, setResource] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.from('categories').select('*').order('name').then((r) => setCategories((r.data ?? []) as Category[]));
    supabase.from('resources').select('*').order('name').then((r) => setResources((r.data ?? []) as Resource[]));
  }, []);

  useEffect(() => {
    if (!from || !to) return;
    let stale = false; // a slower answer for older filters must not replace a newer one
    const args = { p_from: from, p_to: to, p_category: category || null, p_resource: resource || null };
    setError(null);
    Promise.all([
      supabase.rpc('report_usage', args), supabase.rpc('report_heatmap', args), supabase.rpc('report_quality', args),
    ]).then(([usage, heat, quality]) => {
      if (stale) return;
      const err = usage.error ?? heat.error ?? quality.error;
      if (err) { setError(friendlyError(err)); return; }
      const list = (usage.data ?? []) as UsageRow[];
      const shown = new Set(list.map((r) => r.resource_id)); // leaves out retired resources nobody used
      setData({ usage: list, heat: (heat.data ?? []) as HeatCell[], quality: ((quality.data ?? []) as QualityRow[]).filter((r) => shown.has(r.resource_id)) });
    });
    return () => { stale = true; };
  }, [from, to, category, resource]);

  const days = (n: number) => { setFrom(addDays(today, 1 - n)); setTo(today); };
  const preset = to === today ? PRESETS.find(([, n]) => from === addDays(today, 1 - n))?.[1] ?? '' : '';
  const usage = data?.usage ?? [];
  const q = data?.quality ?? [];
  const noShows = sum(q, (r) => r.no_shows);
  const resolved = sum(q, (r) => r.complaints_resolved);

  function exportResources() {
    const byId = new Map(q.map((r) => [r.resource_id, r]));
    const round = (x: number | null) => (x === null ? null : Math.round(x * 1000) / 1000);
    downloadCsv(`campusbook-resources-${from}-to-${to}`,
      ['Resource', 'Category', 'Bookings', 'Booked hours', 'Bookable hours', 'Utilization', 'Attended', 'No-shows', 'No-show rate', 'Average rating', 'Ratings',
        'Complaints open', 'Complaints resolved', 'Average days to resolve', 'Waitlist joins', 'Requests approved', 'Requests rejected', 'Requests undecided', 'Average days to decide'],
      usage.map((u) => {
        const r = byId.get(u.resource_id);
        const base = [u.name, u.category, u.bookings, Number(u.booked_hours), Number(u.bookable_hours), round(utilization(u))];
        return !r ? base : [...base, r.attended, r.no_shows, round(ratio(r.no_shows, r.no_shows + r.attended)), round(ratio(r.rating_sum, r.rating_count)), r.rating_count,
          r.complaints_open, r.complaints_resolved, round(ratio(Number(r.resolve_days), r.complaints_resolved)), r.waitlisted,
          r.approved, r.rejected, r.undecided, round(ratio(Number(r.decide_days), r.approved + r.rejected))];
      }));
  }
  function exportTimes() {
    const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    downloadCsv(`campusbook-busiest-times-${from}-to-${to}`, ['Day', 'Hour', 'Bookings'],
      (data?.heat ?? []).map((c) => [names[c.dow - 1], `${String(c.hour).padStart(2, '0')}:00`, c.bookings]));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">Reports</h1>
        <Button variant="secondary" onClick={exportResources} disabled={usage.length === 0}>Export resources (CSV)</Button>
        <Button variant="secondary" onClick={exportTimes} disabled={!data?.heat.length}>Export busiest times (CSV)</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Period" value={preset} onChange={(e) => e.target.value && days(Number(e.target.value))} className={inputBase}>
          <option value="">Custom dates</option>
          {PRESETS.map(([l, n]) => <option key={n} value={n}>{l}</option>)}
        </select>
        <input aria-label="From" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={inputBase} />
        <input aria-label="To" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={inputBase} />
        <select aria-label="Category" value={category} onChange={(e) => { setCategory(e.target.value); setResource(''); }} className={inputBase}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select aria-label="Resource" value={resource} onChange={(e) => setResource(e.target.value)} className={inputBase}>
          <option value="">All resources</option>
          {resources.filter((r) => !category || r.category_id === category).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </div>
      {error && <Alert>{error}</Alert>}
      {!data ? (error ? null : <Loading />) : usage.length === 0 ? <Empty>No resources match.</Empty> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            <Tile label="Bookings" value={String(sum(usage, (r) => r.bookings))} />
            <Tile label="Utilization" value={pct(ratio(sum(usage, (r) => r.booked_hours), sum(usage, (r) => r.bookable_hours)))} note="of bookable hours" />
            <Tile label="No-show rate" value={pct(ratio(noShows, noShows + sum(q, (r) => r.attended)))} />
            <Tile label="Average rating" value={num(ratio(sum(q, (r) => r.rating_sum), sum(q, (r) => r.rating_count)))} note={`${sum(q, (r) => r.rating_count)} ratings`} />
            <Tile label="Open complaints" value={String(sum(q, (r) => r.complaints_open))} />
            <Tile label="Average time to resolve" value={num(ratio(sum(q, (r) => r.resolve_days), resolved), ' days')} />
          </div>
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
            <section className="min-w-0 rounded-lg border border-gray-300 bg-white p-4">
              <h2 className="mb-2 font-medium">Most to least booked</h2>
              <UsageRanking rows={usage} />
            </section>
            <section className="min-w-0 rounded-lg border border-gray-300 bg-white p-4">
              <h2 className="font-medium">Busiest times</h2>
              <p className="mb-2 text-xs text-gray-600">Bookings under way in each hour, over the whole period</p>
              <Heatmap cells={data.heat} />
            </section>
          </div>
          <section className="min-w-0 rounded-lg border border-gray-300 bg-white p-4">
            <h2 className="mb-2 font-medium">Quality and demand per resource</h2>
            <QualityTable rows={q} />
          </section>
        </>
      )}
      <p className="text-xs text-gray-600">Totals only. Looking up one person is done from Users, and is logged.</p>
    </div>
  );
}
