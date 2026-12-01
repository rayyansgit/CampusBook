'use client';
// Wireframe p.15. Quota rules (FR-QUO-01), exemptions (FR-QUO-09) and editable settings (NFR-MNT-01).
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { quotaMetrics } from '@/lib/quota';
import type { Category, QuotaRule, Resource } from '@/lib/types';
import { Alert, Button, Empty, Loading, Pill, roleLabel } from '@/components/ui';
import Exemptions from '@/components/admin/Exemptions';
import QuotaForm from '@/components/admin/QuotaForm';
import SettingsForm from '@/components/admin/SettingsForm';

const who = (q: QuotaRule) => (q.subject === 'user' ? 'Each user' : q.subject === 'role' ? `Each ${roleLabel[q.role ?? ''].toLowerCase()}` : 'Each society together');

export default function RulesPage() {
  const [rules, setRules] = useState<QuotaRule[] | null>(null);
  const [resources, setResources] = useState<Resource[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [editing, setEditing] = useState<string | null>(null); // a rule id, or 'new'
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [q, r, c] = await Promise.all([
      supabase.from('quota_rules').select('*').order('name'),
      supabase.from('resources').select('*').neq('status', 'retired').order('name'),
      supabase.from('categories').select('*').order('name'),
    ]);
    if (q.error) setError(friendlyError(q.error));
    setRules((q.data ?? []) as QuotaRule[]);
    setResources((r.data ?? []) as Resource[]);
    setCategories((c.data ?? []) as Category[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function toggle(q: QuotaRule) {
    const { error: err } = await supabase.from('quota_rules').update({ is_active: !q.is_active }).eq('id', q.id);
    if (err) setError(friendlyError(err));
    await load();
  }
  async function remove(q: QuotaRule) {
    if (!window.confirm(`Delete the rule "${q.name}" and its exemptions?`)) return;
    const { error: err } = await supabase.from('quota_rules').delete().eq('id', q.id);
    if (err) setError(friendlyError(err)); else { setEditing(null); setFlash(`${q.name} deleted.`); }
    await load();
  }

  const scope = (q: QuotaRule) => resources.find((r) => r.id === q.resource_id)?.name ?? categories.find((c) => c.id === q.category_id)?.name ?? '-';
  const current = (rules ?? []).find((q) => q.id === editing) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold">Rules and quotas</h1>
        <Button onClick={() => { setEditing('new'); setFlash(null); }}>+ Rule</Button>
      </div>
      {flash && <Alert kind="success">{flash}</Alert>}
      {error && <Alert>{error}</Alert>}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-2">
          {rules === null ? <Loading /> : rules.length === 0 ? <Empty>No quota rules yet. Without rules, people can book as much as the resource allows.</Empty> : (
            <div className="overflow-x-auto rounded-lg border border-gray-300 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-gray-600"><tr>{['Rule', 'Scope', 'Who', 'Metric', 'Limit', 'On', ''].map((h) => <th key={h} className="border-b px-3 py-2 font-medium">{h}</th>)}</tr></thead>
                <tbody>
                  {rules.map((q) => (
                    <tr key={q.id} className={`border-b last:border-0 ${q.id === editing ? 'bg-gray-100' : ''}`}>
                      <td className="px-3 py-2"><button className="text-left underline" onClick={() => { setEditing(q.id); setFlash(null); }}>{q.name}</button></td>
                      <td className="px-3 py-2">{scope(q)}</td>
                      <td className="px-3 py-2">{who(q)}</td>
                      <td className="px-3 py-2">{quotaMetrics[q.metric]}</td>
                      <td className="px-3 py-2">{Number(q.max_value)}</td>
                      <td className="px-3 py-2"><button onClick={() => toggle(q)} aria-label={`${q.name}: ${q.is_active ? 'on, turn off' : 'off, turn on'}`}><Pill tone={q.is_active ? 'green' : 'gray'}>{q.is_active ? 'On' : 'Off'}</Pill></button></td>
                      <td className="px-3 py-2"><button className="text-xs text-red-700 underline" onClick={() => remove(q)}>Delete</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-gray-600">Rules apply to new bookings only. Approval by category is set in the <Link href="/admin/catalog/" className="underline">Catalog</Link>.</p>
        </div>
        {(editing === 'new' || current) && (
          <aside className="space-y-5 rounded-lg border border-gray-300 bg-white p-4">
            <QuotaForm key={editing} rule={current} resources={resources} categories={categories} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); setFlash(m); load(); }} />
            {current && <Exemptions key={current.id} rule={current} />}
          </aside>
        )}
      </div>
      <SettingsForm />
    </div>
  );
}
