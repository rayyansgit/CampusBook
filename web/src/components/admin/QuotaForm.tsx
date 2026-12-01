'use client';
// Add or edit one quota rule (wireframe p.15, FR-QUO-01, 02).
import { useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { quotaMetrics } from '@/lib/quota';
import type { Category, QuotaMetric, QuotaRule, Resource, UserRole } from '@/lib/types';
import { Alert, Button, Field, inputCls, roleLabel } from '@/components/ui';

export default function QuotaForm({ rule, resources, categories, onSaved, onClose }: {
  rule: QuotaRule | null; resources: Resource[]; categories: Category[]; onSaved: (msg: string) => void; onClose: () => void;
}) {
  const [name, setName] = useState(rule?.name ?? '');
  const [scope, setScope] = useState(rule ? (rule.resource_id ? `r:${rule.resource_id}` : `c:${rule.category_id}`) : '');
  const [subject, setSubject] = useState(rule ? (rule.subject === 'role' ? `role:${rule.role}` : rule.subject) : 'user');
  const [metric, setMetric] = useState<QuotaMetric>(rule?.metric ?? 'hours_per_week');
  const [max, setMax] = useState(String(rule?.max_value ?? 2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    const n = Number(max);
    if (!(n > 0) || (!metric.startsWith('hours') && !Number.isInteger(n))) { setError('The limit must be above 0, and a whole number for bookings.'); return; }
    setBusy(true);
    const row = {
      name: name.trim(),
      resource_id: scope.startsWith('r:') ? scope.slice(2) : null, category_id: scope.startsWith('c:') ? scope.slice(2) : null,
      subject: subject.startsWith('role:') ? 'role' : subject, role: subject.startsWith('role:') ? (subject.slice(5) as UserRole) : null,
      metric, max_value: n,
    };
    const { error: err } = rule ? await supabase.from('quota_rules').update(row).eq('id', rule.id) : await supabase.from('quota_rules').insert(row);
    setBusy(false);
    if (err) { setError(err.code === '23505' ? 'Another rule already has that name.' : friendlyError(err)); return; }
    onSaved(`${row.name} saved. It applies to new bookings only.`);
  }

  return (
    <form onSubmit={save} className="space-y-3 text-sm">
      <h2 className="text-base font-semibold">{rule ? 'Edit rule' : 'New rule'}</h2>
      <Field label="Name" htmlFor="q-name" hint="Users see this when the rule stops them."><input id="q-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Bloomberg weekly limit" className={inputCls} /></Field>
      <Field label="Scope" htmlFor="q-scope">
        <select id="q-scope" required value={scope} onChange={(e) => setScope(e.target.value)} className={inputCls}>
          <option value="">Choose...</option>
          <optgroup label="All of a category">{categories.map((c) => <option key={c.id} value={`c:${c.id}`}>{c.name}</option>)}</optgroup>
          <optgroup label="One resource">{resources.map((r) => <option key={r.id} value={`r:${r.id}`}>{r.name}</option>)}</optgroup>
        </select>
      </Field>
      <Field label="Who" htmlFor="q-subject">
        <select id="q-subject" value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls}>
          <option value="user">Each user</option>
          {(['student', 'faculty', 'society'] as UserRole[]).map((r) => <option key={r} value={`role:${r}`}>Each {roleLabel[r].toLowerCase()}</option>)}
          <option value="society">Each society or team, counted together</option>
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Metric" htmlFor="q-metric">
          <select id="q-metric" value={metric} onChange={(e) => setMetric(e.target.value as QuotaMetric)} className={inputCls}>
            {Object.entries(quotaMetrics).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="Limit" htmlFor="q-max"><input id="q-max" type="number" min="0" step="0.5" required value={max} onChange={(e) => setMax(e.target.value)} className={inputCls} /></Field>
      </div>
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2"><Button type="submit" disabled={busy}>Save</Button><Button type="button" variant="secondary" onClick={onClose}>Close</Button></div>
    </form>
  );
}
