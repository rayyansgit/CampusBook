'use client';
// Wireframe p.17. Complaints list with filters (FR-CMP-05). Safety issues that are still open come first (FR-CMP-07).
// Open / resolved counts per resource (FR-CMP-08), duplicates (FR-CMP-09).
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { COMPLAINTS_CHANGED } from '@/lib/events';
import { complaintStatus } from '@/lib/complaints';
import { localDate, fmtDate, timeAgo } from '@/lib/time';
import type { ComplaintRow, ComplaintType } from '@/lib/types';
import { Alert, Button, Empty, Loading, Pill, inputBase } from '@/components/ui';
import ComplaintPanel from '@/components/admin/ComplaintPanel';

const isLive = (c: ComplaintRow) => c.status === 'open' || c.status === 'in_progress';
const isUrgent = (c: ComplaintRow) => isLive(c) && !!c.complaint_types?.is_safety;

function TypeManager({ types, onChanged }: { types: ComplaintType[]; onChanged: () => void }) {
  const [name, setName] = useState('');
  const [safety, setSafety] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const { error: err } = await supabase.from('complaint_types').insert({ name: name.trim(), is_safety: safety });
    if (err) { setError(err.code === '23505' ? 'That type already exists.' : friendlyError(err)); return; }
    setName(''); setSafety(false); onChanged();
  }
  async function toggle(t: ComplaintType) {
    const { error: err } = await supabase.from('complaint_types').update({ is_active: !t.is_active }).eq('id', t.id);
    if (err) setError(friendlyError(err)); else onChanged();
  }

  return (
    <details className="rounded-lg border border-gray-300 bg-white p-3 text-sm">
      <summary className="cursor-pointer font-medium">Issue types</summary>
      <ul className="mt-2 divide-y">
        {types.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-2 py-1.5">
            <span>{t.name} {t.is_safety && <Pill tone="red">Safety</Pill>} {!t.is_active && <Pill>Off</Pill>}</span>
            <button onClick={() => toggle(t)} className="text-xs underline">{t.is_active ? 'Turn off' : 'Turn on'}</button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-2 flex flex-wrap items-center gap-2">
        <input aria-label="New type" required placeholder="New type" value={name} onChange={(e) => setName(e.target.value)} className={inputBase} />
        <label className="flex items-center gap-1"><input type="checkbox" checked={safety} onChange={(e) => setSafety(e.target.checked)} /> Safety</label>
        <Button type="submit" variant="secondary">Add</Button>
      </form>
      {error && <div className="mt-2"><Alert>{error}</Alert></div>}
    </details>
  );
}

export default function AdminComplaintsPage() {
  const [rows, setRows] = useState<ComplaintRow[] | null>(null);
  const [types, setTypes] = useState<ComplaintType[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [f, setF] = useState({ resource: '', type: '', status: 'live', from: '', to: '' });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [list, ts] = await Promise.all([
      supabase.from('complaints').select('*, resources(name), bookings(reference), complaint_types(name, is_safety), owner:profiles(full_name, email)').order('created_at', { ascending: false }),
      supabase.from('complaint_types').select('*').order('sort').order('name'),
    ]);
    if (list.error) setError(friendlyError(list.error));
    setRows((list.data ?? []) as unknown as ComplaintRow[]);
    setTypes((ts.data ?? []) as ComplaintType[]);
    window.dispatchEvent(new Event(COMPLAINTS_CHANGED));
  }, []);
  useEffect(() => {
    load();
    const id = new URLSearchParams(window.location.search).get('id'); // link from an email
    if (id) { setSelected(id); setF((x) => ({ ...x, status: '' })); }
  }, [load]);

  const resources = Array.from(new Map((rows ?? []).map((c) => [c.resource_id, c.resources?.name ?? ''])).entries()).sort((a, b) => a[1].localeCompare(b[1]));
  const shown = (rows ?? []).filter((c) => {
    const day = localDate(c.created_at);
    return (!f.resource || c.resource_id === f.resource) && (!f.type || c.type_id === f.type)
      && (f.status === '' || (f.status === 'live' ? isLive(c) : c.status === f.status))
      && (!f.from || day >= f.from) && (!f.to || day <= f.to);
  }).sort((a, b) => Number(isUrgent(b)) - Number(isUrgent(a)));
  const current = (rows ?? []).find((c) => c.id === selected) ?? null;
  const urgent = (rows ?? []).filter(isUrgent).length;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Complaints</h1>
      {urgent > 0 && <Alert>{urgent} safety issue{urgent === 1 ? ' needs' : 's need'} attention.</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Status" value={f.status} onChange={set('status')} className={inputBase}>
          <option value="live">Open and in progress</option>
          <option value="">Any status</option>
          {Object.entries(complaintStatus).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select aria-label="Resource" value={f.resource} onChange={set('resource')} className={inputBase}>
          <option value="">All resources</option>
          {resources.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <select aria-label="Type" value={f.type} onChange={set('type')} className={inputBase}>
          <option value="">All types</option>
          {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <input aria-label="From date" type="date" value={f.from} onChange={set('from')} className={inputBase} />
        <input aria-label="To date" type="date" value={f.to} onChange={set('to')} className={inputBase} />
      </div>
      {error && <Alert>{error}</Alert>}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-4">
          {rows === null ? <Loading /> : shown.length === 0 ? <Empty>No complaints match.</Empty> : (
            <div className="overflow-x-auto rounded-lg border border-gray-300 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-gray-600"><tr>{['#', 'Resource', 'Type', 'Status', 'Opened', 'Age'].map((h) => <th key={h} className="border-b px-3 py-2 font-medium">{h}</th>)}</tr></thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.id} className={`border-b last:border-0 ${c.id === selected ? 'bg-gray-100' : ''}`}>
                      <td className="px-3 py-2"><button onClick={() => setSelected(c.id)} className="font-mono underline">{c.reference}</button></td>
                      <td className="px-3 py-2">{c.resources?.name}</td>
                      <td className="px-3 py-2">{c.complaint_types?.name} {isUrgent(c) && <Pill tone="red">!</Pill>}</td>
                      <td className="px-3 py-2"><Pill tone={complaintStatus[c.status].tone}>{complaintStatus[c.status].label}</Pill></td>
                      <td className="whitespace-nowrap px-3 py-2">{fmtDate(c.created_at)}</td>
                      <td className="whitespace-nowrap px-3 py-2">{isLive(c) ? timeAgo(c.created_at) : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {resources.length > 0 && (
            <section className="rounded-lg border border-gray-300 bg-white p-3 text-sm">
              <h2 className="font-medium">Per resource</h2>
              <ul className="mt-1 divide-y">
                {resources.map(([id, name]) => {
                  const mine = (rows ?? []).filter((c) => c.resource_id === id);
                  const open = mine.filter(isLive).length;
                  return (
                    <li key={id} className="flex justify-between gap-2 py-1.5">
                      <button className="underline" onClick={() => setF({ ...f, resource: id, status: '' })}>{name}</button>
                      <span>{open} open / {mine.length - open} resolved</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <TypeManager types={types} onChanged={load} />
        </div>
        <aside className="rounded-lg border border-gray-300 bg-white p-4">
          {current ? <ComplaintPanel key={current.id} complaint={current} all={rows ?? []} types={types} onOpen={setSelected} onChanged={load} />
            : <p className="text-sm text-gray-600">Select a complaint to work on it.</p>}
        </aside>
      </div>
    </div>
  );
}
