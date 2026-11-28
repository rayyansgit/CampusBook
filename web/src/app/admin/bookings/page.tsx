'use client';
// FR-BKG-16: book on behalf of a user, place blocks. FR-BKG-15: correct a no-show. One day at a time.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { runHousekeeping } from '@/lib/settings';
import { addDays, fmtDate, localTime, toISO, todayLocal } from '@/lib/time';
import type { Booking, Resource } from '@/lib/types';
import { Alert, Button, Empty, Field, Loading, Pill, StatusBadge, inputBase, inputCls } from '@/components/ui';

type Row = Booking & { resources: { name: string } | null; owner: { full_name: string | null; email: string } | null };

function NewForm({ kind, day, resources, onDone }: {
  kind: 'booking' | 'block'; day: string; resources: Resource[]; onDone: (msg: string) => void;
}) {
  const [resource, setResource] = useState(resources[0]?.id ?? '');
  const [date, setDate] = useState(day);
  const [start, setStart] = useState('10:00');
  const [end, setEnd] = useState('11:00');
  const [email, setEmail] = useState('');
  const [attendees, setAttendees] = useState(1);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const when = { p_resource: resource, p_start: toISO(date, start), p_end: toISO(date, end) };
    const { data, error: err } = kind === 'block'
      ? await supabase.rpc('admin_place_block', { ...when, p_reason: text.trim() })
      : await supabase.rpc('admin_create_booking', { ...when, p_email: email, p_attendees: attendees, p_purpose: text.trim() || null });
    setBusy(false);
    if (err) { setError(friendlyError(err)); return; }
    onDone(`${(data as Booking).reference} ${kind === 'block' ? 'blocked' : `booked for ${email.trim().toLowerCase()}`}.`);
  }

  return (
    <form onSubmit={submit} className="grid gap-3 rounded-lg border border-gray-300 bg-white p-4 sm:grid-cols-2">
      <h2 className="font-semibold sm:col-span-2">{kind === 'block' ? 'Place a block' : 'Book for a user'}</h2>
      <Field label="Resource" htmlFor="nf-res">
        <select id="nf-res" value={resource} onChange={(e) => setResource(e.target.value)} className={inputCls}>
          {resources.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </Field>
      <Field label="Date" htmlFor="nf-date"><input id="nf-date" type="date" required min={todayLocal()} value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></Field>
      <Field label="Start" htmlFor="nf-start"><input id="nf-start" type="time" required value={start} onChange={(e) => setStart(e.target.value)} className={inputCls} /></Field>
      <Field label="End" htmlFor="nf-end"><input id="nf-end" type="time" required value={end} onChange={(e) => setEnd(e.target.value)} className={inputCls} /></Field>
      {kind === 'booking' && (<>
        <Field label="User's IBA email" htmlFor="nf-email"><input id="nf-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} /></Field>
        <Field label="Attendees" htmlFor="nf-att"><input id="nf-att" type="number" min={1} required value={attendees} onChange={(e) => setAttendees(Math.max(1, Number(e.target.value) || 1))} className={inputCls} /></Field>
      </>)}
      <div className="sm:col-span-2">
        <Field label={kind === 'block' ? 'Reason (required)' : 'Purpose (optional)'} htmlFor="nf-text">
          <input id="nf-text" required={kind === 'block'} value={text} onChange={(e) => setText(e.target.value)} className={inputCls} />
        </Field>
      </div>
      {error && <div className="sm:col-span-2"><Alert>{error}</Alert></div>}
      <div className="sm:col-span-2"><Button type="submit" disabled={busy || !resource}>{busy ? 'Saving...' : kind === 'block' ? 'Block this time' : 'Book'}</Button></div>
    </form>
  );
}

export default function AdminBookingsPage() {
  const [day, setDay] = useState(todayLocal());
  const [rows, setRows] = useState<Row[] | null>(null);
  const [resources, setResources] = useState<Resource[]>([]);
  const [fResource, setFResource] = useState('');
  const [form, setForm] = useState<'booking' | 'block' | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.from('resources').select('*').eq('status', 'active').order('name').then(({ data }) => setResources((data ?? []) as Resource[]));
  }, []);

  const load = useCallback(async () => {
    await runHousekeeping();
    const { data, error: err } = await supabase.from('bookings')
      .select('*, resources(name), owner:profiles!bookings_user_id_fkey(full_name, email)')
      .gte('start_at', toISO(day, '00:00')).lt('start_at', toISO(addDays(day, 1), '00:00')).order('start_at');
    if (err) setError(friendlyError(err));
    setRows((data ?? []) as Row[]);
  }, [day]);
  useEffect(() => { load(); }, [load]);

  async function run(name: string, args: Record<string, unknown>, msg: string) {
    setError(null); setFlash(null);
    const { error: err } = await supabase.rpc(name, args);
    if (err) { setError(friendlyError(err)); return; }
    setCancelId(null); setReason(''); setFlash(msg);
    await load();
  }

  const shown = (rows ?? []).filter((r) => !fResource || r.resource_id === fResource);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">Bookings</h1>
        <Button variant="secondary" onClick={() => setForm(form === 'block' ? null : 'block')}>+ Block</Button>
        <Button onClick={() => setForm(form === 'booking' ? null : 'booking')}>+ Book for a user</Button>
      </div>
      {form && <NewForm key={form} kind={form} day={day < todayLocal() ? todayLocal() : day} resources={resources} onDone={(m) => { setForm(null); setFlash(m); load(); }} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" aria-label="Previous day" onClick={() => setDay(addDays(day, -1))}>&lsaquo;</Button>
        <input type="date" aria-label="Day" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className={inputBase} />
        <Button variant="secondary" aria-label="Next day" onClick={() => setDay(addDays(day, 1))}>&rsaquo;</Button>
        <select aria-label="Resource" value={fResource} onChange={(e) => setFResource(e.target.value)} className={inputBase}>
          <option value="">All resources</option>
          {resources.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </div>
      {flash && <Alert kind="success">{flash}</Alert>}
      {error && <Alert>{error}</Alert>}
      {rows === null ? <Loading /> : shown.length === 0 ? <Empty>Nothing booked on {fmtDate(day)}.</Empty> : (
        <ul className="divide-y rounded-lg border border-gray-300 bg-white text-sm">
          {shown.map((b) => {
            const live = b.status === 'confirmed' || b.status === 'pending_approval';
            const started = new Date(b.start_at).getTime() <= Date.now();
            return (
              <li key={b.id} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-mono text-xs">{b.reference}</span>
                  <span className="font-medium">{b.resources?.name}</span>
                  <span>{localTime(b.start_at)}-{localTime(b.end_at)}</span>
                  <span className="text-gray-600">{b.is_block ? b.purpose : b.owner?.full_name || b.owner?.email}</span>
                  <span className="ml-auto flex items-center gap-1.5">
                    {b.is_block && <Pill>Block</Pill>}
                    {b.checked_in_at && <Pill tone="green">Checked in</Pill>}
                    <StatusBadge status={b.status} />
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {live && <Button variant="danger" className="py-1" onClick={() => { setCancelId(b.id); setReason(''); }}>Cancel</Button>}
                  {started && b.status === 'no_show' && <Button variant="secondary" className="py-1" onClick={() => run('admin_set_attendance', { p_booking: b.id, p_status: 'completed' }, `${b.reference} marked as attended.`)}>They attended</Button>}
                  {started && !b.is_block && b.status === 'completed' && <Button variant="secondary" className="py-1" onClick={() => run('admin_set_attendance', { p_booking: b.id, p_status: 'no_show' }, `${b.reference} marked as no-show.`)}>Mark no-show</Button>}
                </div>
                {cancelId === b.id && (
                  <div className="flex flex-wrap gap-2">
                    <input aria-label="Reason for cancelling" placeholder="Reason (the user sees this)" value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputBase} flex-1`} />
                    <Button variant="danger" onClick={() => run('admin_cancel_booking', { p_booking: b.id, p_reason: reason }, `${b.reference} cancelled.`)}>Cancel booking</Button>
                    <Button variant="secondary" onClick={() => setCancelId(null)}>Keep</Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
