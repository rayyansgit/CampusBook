'use client';
// Let one user or society off a quota rule (FR-QUO-09).
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import type { QuotaExemption, QuotaRule } from '@/lib/types';
import { Alert, Button, inputBase } from '@/components/ui';

type Row = QuotaExemption & { profiles: { email: string } | null };

export default function Exemptions({ rule }: { rule: QuotaRule }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [who, setWho] = useState('');
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => supabase.from('quota_exemptions').select('*, profiles(email)').eq('rule_id', rule.id).order('created_at')
    .then(({ data }) => setRows((data ?? []) as unknown as Row[])), [rule.id]);
  useEffect(() => { load(); }, [load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const value = who.trim();
    let row: { rule_id: string; user_id?: string; society?: string } = { rule_id: rule.id, society: value };
    if (value.includes('@')) {
      const { data } = await supabase.from('profiles').select('id').eq('email', value.toLowerCase()).maybeSingle();
      if (!data) { setError(friendlyError('USER_NOT_FOUND')); return; }
      row = { rule_id: rule.id, user_id: (data as { id: string }).id };
    }
    const { error: err } = await supabase.from('quota_exemptions').insert(row);
    if (err) { setError(err.code === '23505' ? 'Already exempt.' : friendlyError(err)); return; }
    setWho(''); load();
  }
  async function remove(id: string) {
    const { error: err } = await supabase.from('quota_exemptions').delete().eq('id', id);
    if (err) setError(friendlyError(err)); else load();
  }

  return (
    <div className="space-y-2 text-sm">
      <h3 className="font-medium">Exempt from this rule</h3>
      {rows.length === 0 && <p className="text-gray-600">Nobody.</p>}
      <ul className="divide-y">
        {rows.map((r) => (
          <li key={r.id} className="flex justify-between gap-2 py-1.5"><span>{r.society ?? r.profiles?.email}</span><button className="text-xs text-red-700 underline" onClick={() => remove(r.id)}>Remove</button></li>
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <input aria-label="User email or society name" required placeholder="User email or society name" value={who} onChange={(e) => setWho(e.target.value)} className={`${inputBase} flex-1`} />
        <Button type="submit" variant="secondary">Add</Button>
      </form>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}
