'use client';
// Timing defaults and other settings (wireframe p.15, NFR-MNT-01). The database checks every value again.
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { getSettings } from '@/lib/settings';
import { Alert, Button, inputBase } from '@/components/ui';

type Item = { key: string; label: string; unit?: string; fallback: string; options?: [string, string][] };
const GROUPS: { title: string; items: Item[] }[] = [
  { title: 'Waitlist', items: [
    { key: 'claim_window_minutes', label: 'Time to claim an offer', unit: 'minutes', fallback: '120' },
    { key: 'claim_window_short_minutes', label: 'Time to claim when it starts soon', unit: 'minutes', fallback: '30' },
    { key: 'claim_short_within_hours', label: '"Soon" means it starts within', unit: 'hours', fallback: '24' },
  ] },
  { title: 'Approvals', items: [
    { key: 'pending_alert_hours', label: 'Warn about undecided requests', unit: 'hours before', fallback: '48' },
    { key: 'large_space_capacity', label: 'Society requests need approval above', unit: 'people', fallback: '30' },
    { key: 'digest_hour', label: 'Daily summary is sent at', unit: "o'clock", fallback: '8' },
  ] },
  { title: 'Check-in', items: [
    { key: 'checkin_required', label: 'No check-in counts as a no-show', fallback: 'true', options: [['true', 'Yes'], ['false', 'No']] },
    { key: 'checkin_before_minutes', label: 'Check-in opens', unit: 'minutes before', fallback: '15' },
    { key: 'checkin_after_minutes', label: 'Check-in closes', unit: 'minutes after', fallback: '15' },
  ] },
  { title: 'Reviews and complaints', items: [
    { key: 'review_window_days', label: 'Time to rate a booking', unit: 'days', fallback: '7' },
    { key: 'review_edit_hours', label: 'Time to change a rating', unit: 'hours', fallback: '48' },
    { key: 'complaint_window_days', label: 'Time to report an issue', unit: 'days', fallback: '7' },
  ] },
  { title: 'Other', items: [
    { key: 'max_occurrences', label: 'Most dates in one series', unit: 'dates', fallback: '26' },
    { key: 'week_starts_on', label: 'Weekly quotas start on', fallback: '1', options: [['1', 'Monday'], ['2', 'Tuesday'], ['3', 'Wednesday'], ['4', 'Thursday'], ['5', 'Friday'], ['6', 'Saturday'], ['7', 'Sunday']] },
  ] },
];
const ALL = GROUPS.flatMap((g) => g.items);

export default function SettingsForm() {
  const [saved, setSaved] = useState<Record<string, string> | null>(null);
  const [v, setV] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    getSettings(ALL.map((i) => i.key)).then((got) => {
      const full = Object.fromEntries(ALL.map((i) => [i.key, got[i.key] ?? i.fallback]));
      setSaved(full); setV(full);
    });
  }, []);
  if (!saved) return null;
  const changed = ALL.filter((i) => v[i.key] !== saved[i.key]);

  async function save() {
    const done = { ...saved };
    for (const i of changed) {
      const { error } = await supabase.rpc('set_setting', { p_key: i.key, p_value: v[i.key] });
      if (error) { setSaved(done as Record<string, string>); setMsg({ ok: false, text: `${i.label}: ${friendlyError(error)}` }); return; }
      done[i.key] = v[i.key];
    }
    setSaved(done as Record<string, string>); setMsg({ ok: true, text: 'Saved.' });
  }

  return (
    <section className="rounded-lg border border-gray-300 bg-white p-4 text-sm">
      <h2 className="text-base font-semibold">Timing and other defaults</h2>
      <div className="mt-3 grid gap-5 lg:grid-cols-2">
        {GROUPS.map((g) => (
          <div key={g.title}>
            <h3 className="font-medium">{g.title}</h3>
            {g.items.map((i) => (
              <label key={i.key} className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                <span>{i.label}</span>
                <span className="flex items-center gap-1.5">
                  {i.options ? (
                    <select value={v[i.key]} onChange={(e) => setV({ ...v, [i.key]: e.target.value })} className={`${inputBase} py-1`}>
                      {i.options.map(([val, text]) => <option key={val} value={val}>{text}</option>)}
                    </select>
                  ) : <input inputMode="numeric" value={v[i.key]} onChange={(e) => setV({ ...v, [i.key]: e.target.value })} className={`${inputBase} w-20 py-1 text-right`} />}
                  {i.unit && <span className="w-24 text-xs text-gray-600">{i.unit}</span>}
                </span>
              </label>
            ))}
          </div>
        ))}
      </div>
      {msg && <div className="mt-3"><Alert kind={msg.ok ? 'success' : 'error'}>{msg.text}</Alert></div>}
      <Button onClick={save} disabled={changed.length === 0} className="mt-3">Save {changed.length > 0 ? `(${changed.length})` : ''}</Button>
      <p className="mt-2 text-xs text-gray-600">Reminder times are set per category in the Catalog.</p>
    </section>
  );
}
