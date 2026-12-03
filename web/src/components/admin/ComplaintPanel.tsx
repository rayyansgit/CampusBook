'use client';
// One complaint: status, type, notes, resolution (wireframe p.17 right side). FR-CMP-04, 05, 07, 08, 09.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { PHOTO_BUCKET, complaintStatus } from '@/lib/complaints';
import { fmtDate, localTime } from '@/lib/time';
import type { ComplaintEvent, ComplaintRow, ComplaintStatus, ComplaintType } from '@/lib/types';
import { Alert, Button, Field, inputCls } from '@/components/ui';
import OutOfService from '@/components/admin/OutOfService';

const STATUSES: ComplaintStatus[] = ['open', 'in_progress', 'resolved', 'closed'];
const eventLabel: Record<ComplaintEvent['kind'], string> = {
  opened: 'Reported', status: 'Status', type: 'Type', note: 'Note', duplicate: 'Link', out_of_service: 'Out of service',
};

export default function ComplaintPanel({ complaint: c, all, types, onOpen, onChanged }: {
  complaint: ComplaintRow; all: ComplaintRow[]; types: ComplaintType[]; onOpen: (id: string) => void; onChanged: () => void;
}) {
  const [events, setEvents] = useState<ComplaintEvent[]>([]);
  const [status, setStatus] = useState<ComplaintStatus>(c.status);
  const [type, setType] = useState(c.type_id);
  const [note, setNote] = useState('');
  const [resolution, setResolution] = useState(c.resolution_note ?? '');
  const [photo, setPhoto] = useState<string | null>(null);
  const [original, setOriginal] = useState('');
  const [oos, setOos] = useState(false);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadEvents = useCallback(() => supabase.from('complaint_events').select('*').eq('complaint_id', c.id).order('id')
    .then(({ data }) => setEvents((data ?? []) as ComplaintEvent[])), [c.id]);
  useEffect(() => { loadEvents(); }, [loadEvents]);
  useEffect(() => { setStatus(c.status); setType(c.type_id); setResolution(c.resolution_note ?? ''); }, [c.status, c.type_id, c.resolution_note]);

  const sameResource = all.filter((x) => x.resource_id === c.resource_id);
  const openCount = sameResource.filter((x) => x.status === 'open' || x.status === 'in_progress').length;
  const duplicates = all.filter((x) => x.duplicate_of === c.id);
  const originalOf = all.find((x) => x.id === c.duplicate_of);
  const candidates = sameResource.filter((x) => x.id !== c.id && !x.duplicate_of);

  async function markDuplicate() {
    if (!original) return;
    setError(null); setFlash(null);
    const { error: err } = await supabase.rpc('mark_duplicate', { p_complaint: c.id, p_original: original });
    if (err) { setError(friendlyError(err)); return; }
    setOriginal(''); setFlash('Linked and closed.');
    await loadEvents();
    onChanged();
  }
  useEffect(() => {
    if (!c.photo_path) return;
    supabase.storage.from(PHOTO_BUCKET).createSignedUrl(c.photo_path, 600).then(({ data }) => setPhoto(data?.signedUrl ?? null));
  }, [c.photo_path]);

  async function save() {
    setError(null); setFlash(null); setBusy(true);
    const steps: [string, Record<string, unknown>][] = [];
    if (type !== c.type_id) steps.push(['set_complaint_type', { p_complaint: c.id, p_type: type }]);
    if (note.trim()) steps.push(['add_complaint_note', { p_complaint: c.id, p_note: note }]);
    if (status !== c.status || resolution.trim() !== (c.resolution_note ?? '')) {
      steps.push(['set_complaint_status', { p_complaint: c.id, p_status: status, p_resolution: resolution }]);
    }
    for (const [name, args] of steps) {
      const { error: err } = await supabase.rpc(name, args);
      if (err) { setError(friendlyError(err)); break; }
      if (name === 'add_complaint_note') setNote('');
      setFlash('Saved.');
    }
    setBusy(false);
    await loadEvents();
    onChanged();
  }

  return (
    <div className="space-y-4 text-sm">
      <div>
        <h2 className="text-base font-semibold">{c.reference} - {c.resources?.name}</h2>
        <p className="text-gray-600">Booking {c.bookings?.reference} - by {c.owner?.full_name || c.owner?.email} - {fmtDate(c.created_at)} {localTime(c.created_at)}</p>
      </div>
      <p className="whitespace-pre-wrap break-words rounded-md border border-gray-300 bg-gray-50 p-3">{c.description}</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo && <a href={photo} target="_blank" rel="noreferrer"><img src={photo} alt={`Photo for ${c.reference}`} className="max-h-60 rounded-md border" /></a>}

      <div role="radiogroup" aria-label="Status" className="grid grid-cols-2 gap-1">
        {STATUSES.map((s) => (
          <button key={s} role="radio" aria-checked={status === s} onClick={() => setStatus(s)}
            className={`rounded-md border px-2 py-1.5 ${status === s ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 bg-white'}`}>{complaintStatus[s].label}</button>
        ))}
      </div>
      <Field label="Type" htmlFor="cp-type">
        <select id="cp-type" value={type} onChange={(e) => setType(e.target.value)} className={inputCls}>
          {types.filter((t) => t.is_active || t.id === c.type_id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </Field>
      <Field label="Add an internal note (admins only)" htmlFor="cp-note"><textarea id="cp-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></Field>
      <Field label="Resolution note (the user sees this)" htmlFor="cp-res"><textarea id="cp-res" rows={2} value={resolution} onChange={(e) => setResolution(e.target.value)} className={inputCls} /></Field>
      {error && <Alert>{error}</Alert>}
      {flash && <Alert kind="success">{flash}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={save} disabled={busy}>{busy ? 'Saving...' : 'Save'}</Button>
        <Button variant="danger" onClick={() => setOos(!oos)}>Mark out of service</Button>
      </div>
      {oos && <OutOfService complaint={c} onClose={() => setOos(false)} onDone={(m) => { setOos(false); setFlash(m); loadEvents(); onChanged(); }} />}

      {originalOf && <p>Duplicate of <button className="underline" onClick={() => onOpen(originalOf.id)}>{originalOf.reference}</button></p>}
      {duplicates.length > 0 && <p>Duplicates: {duplicates.map((d) => <button key={d.id} className="mr-2 underline" onClick={() => onOpen(d.id)}>{d.reference}</button>)}</p>}
      {!originalOf && duplicates.length === 0 && candidates.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1"><Field label="Duplicate of" htmlFor="cp-dup">
            <select id="cp-dup" value={original} onChange={(e) => setOriginal(e.target.value)} className={inputCls}>
              <option value="">Choose the original...</option>
              {candidates.map((x) => <option key={x.id} value={x.id}>{x.reference} - {x.complaint_types?.name} - {fmtDate(x.created_at)}</option>)}
            </select>
          </Field></div>
          <Button variant="secondary" onClick={markDuplicate} disabled={!original}>Link and close</Button>
        </div>
      )}

      <div>
        <h3 className="font-medium">{c.resources?.name}: {openCount} open / {sameResource.length - openCount} resolved</h3>
        <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto text-xs">
          {sameResource.map((x) => (
            <li key={x.id}>{x.id === c.id ? <b>{x.reference}</b> : <button className="underline" onClick={() => onOpen(x.id)}>{x.reference}</button>} {x.complaint_types?.name} - {complaintStatus[x.status].label} - {fmtDate(x.created_at)}</li>
          ))}
        </ul>
      </div>

      <div>
        <h3 className="font-medium">History</h3>
        <ol className="mt-1 space-y-1 text-xs text-gray-700">
          {events.map((e) => <li key={e.id}><span className="text-gray-600">{fmtDate(e.at)} {localTime(e.at)}</span> {eventLabel[e.kind]}: {e.detail}</li>)}
        </ol>
      </div>
    </div>
  );
}
