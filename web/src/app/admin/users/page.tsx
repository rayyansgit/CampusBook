'use client';
// Wireframe p.16. List users, change role, society and access (FR-ACC-06, 07); phone (FR-ACC-10); allowed domains (FR-ACC-01, 05).
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { showPhone } from '@/lib/phone';
import type { AdminUser, UserRole } from '@/lib/types';
import UserHistory from '@/components/admin/UserHistory';
import { Alert, Button, Empty, Field, Loading, Pill, inputBase, inputCls, roleLabel } from '@/components/ui';

const ROLES: UserRole[] = ['student', 'faculty', 'society', 'admin'];

function UserPanel({ user, onSaved }: { user: AdminUser; onSaved: (msg: string) => void }) {
  const { profile } = useAuth();
  const [role, setRole] = useState<UserRole>(user.role);
  const [society, setSociety] = useState(user.society ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const self = profile?.id === user.id;

  async function save(active: boolean) {
    setError(null);
    setBusy(true);
    const { error: err } = await supabase.rpc('admin_update_user', { p_user: user.id, p_role: role, p_society: society, p_active: active });
    setBusy(false);
    if (err) { setError(friendlyError(err)); return; }
    onSaved(active === user.is_active ? `${user.email} saved.` : `${user.email} ${active ? 'reactivated' : 'deactivated'}.`);
  }

  return (
    <div className="space-y-3 text-sm">
      <div>
        <h2 className="text-base font-semibold">{user.full_name || 'No name'}</h2>
        <p className="break-words text-gray-600">{user.email}</p>
        <p className="text-gray-600">{showPhone(user.phone)}</p>
      </div>
      {self && <Alert kind="info">This is you. Another admin has to change your role or access.</Alert>}
      <Field label="Role" htmlFor="u-role">
        <select id="u-role" value={role} disabled={self} onChange={(e) => setRole(e.target.value as UserRole)} className={inputCls}>
          {ROLES.map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}
        </select>
      </Field>
      {role === 'society' && (
        <Field label="Society (required)" htmlFor="u-soc"><input id="u-soc" value={society} onChange={(e) => setSociety(e.target.value)} className={inputCls} /></Field>
      )}
      {error && <Alert>{error}</Alert>}
      {!self && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => save(user.is_active)} disabled={busy}>Save</Button>
          <Button variant={user.is_active ? 'danger' : 'secondary'} onClick={() => save(!user.is_active)} disabled={busy}>{user.is_active ? 'Deactivate' : 'Reactivate'}</Button>
        </div>
      )}
      <UserHistory userId={user.id} />
    </div>
  );
}

function Domains() {
  const [rows, setRows] = useState<{ domain: string; default_role: UserRole }[]>([]);
  const [domain, setDomain] = useState('');
  const [role, setRole] = useState<UserRole>('student');
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => supabase.from('allowed_domains').select('*').order('domain').then(({ data }) => setRows((data ?? []) as typeof rows)), []);
  useEffect(() => { load(); }, [load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const clean = domain.trim().toLowerCase().replace(/^@/, '');
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(clean)) { setError('Enter a domain such as khi.iba.edu.pk.'); return; }
    const { error: err } = await supabase.from('allowed_domains').insert({ domain: clean, default_role: role });
    if (err) { setError(err.code === '23505' ? 'That domain is already on the list.' : friendlyError(err)); return; }
    setDomain(''); load();
  }
  async function remove(d: string) {
    setError(null);
    if (rows.length === 1) { setError('Keep at least one domain, or nobody can register.'); return; }
    const { error: err } = await supabase.from('allowed_domains').delete().eq('domain', d);
    if (err) setError(friendlyError(err)); else load();
  }

  return (
    <section className="rounded-lg border border-gray-300 bg-white p-3 text-sm">
      <h2 className="font-medium">Allowed email domains</h2>
      <p className="text-xs text-gray-600">Only these can register. Removing one does not affect accounts that already exist.</p>
      <ul className="mt-2 divide-y">
        {rows.map((r) => (
          <li key={r.domain} className="flex items-center justify-between gap-2 py-1.5">
            <span>{r.domain} = {roleLabel[r.default_role]}</span>
            <button className="text-xs text-red-700 underline" onClick={() => remove(r.domain)}>Remove</button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-2 flex flex-wrap gap-2">
        <input aria-label="Domain" required placeholder="domain" value={domain} onChange={(e) => setDomain(e.target.value)} className={inputBase} />
        <select aria-label="Role for this domain" value={role} onChange={(e) => setRole(e.target.value as UserRole)} className={inputBase}>
          <option value="student">Student</option><option value="faculty">Faculty / Staff</option>
        </select>
        <Button type="submit" variant="secondary">Add</Button>
      </form>
      {error && <div className="mt-2"><Alert>{error}</Alert></div>}
    </section>
  );
}

export default function AdminUsersPage() {
  const [rows, setRows] = useState<AdminUser[] | null>(null);
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('admin_users');
    if (err) setError(friendlyError(err));
    setRows((data ?? []) as AdminUser[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const words = q.trim().toLowerCase();
  const digits = words.replace(/\D/g, '').replace(/^0/, '');
  const shown = (rows ?? []).filter((u) => (!role || u.role === role) && (!words
    || `${u.full_name ?? ''} ${u.email} ${u.society ?? ''}`.toLowerCase().includes(words)
    || (digits.length > 2 && !!u.phone?.includes(digits))));
  const current = (rows ?? []).find((u) => u.id === selected) ?? null;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Users and roles</h1>
      <div className="flex flex-wrap gap-2">
        <input aria-label="Search users" type="search" placeholder="Name, email, phone or society" value={q} onChange={(e) => setQ(e.target.value)} className={`${inputBase} w-64`} />
        <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)} className={inputBase}>
          <option value="">All roles</option>
          {ROLES.map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}
        </select>
      </div>
      {flash && <Alert kind="success">{flash}</Alert>}
      {error && <Alert>{error}</Alert>}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          {rows === null ? <Loading /> : shown.length === 0 ? <Empty>No users match.</Empty> : (
            <div className="overflow-x-auto rounded-lg border border-gray-300 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-gray-600"><tr>{['Name', 'Email', 'Phone', 'Role', 'Society', 'Verified', 'Active'].map((h) => <th key={h} className="border-b px-3 py-2 font-medium">{h}</th>)}</tr></thead>
                <tbody>
                  {shown.map((u) => (
                    <tr key={u.id} className={`border-b last:border-0 ${u.id === selected ? 'bg-gray-100' : ''}`}>
                      <td className="px-3 py-2"><button onClick={() => { setSelected(u.id); setFlash(null); }} className="text-left underline">{u.full_name || 'No name'}</button></td>
                      <td className="px-3 py-2">{u.email}</td>
                      <td className="whitespace-nowrap px-3 py-2">{showPhone(u.phone)}</td>
                      <td className="whitespace-nowrap px-3 py-2">{roleLabel[u.role]}</td>
                      <td className="px-3 py-2">{u.society ?? '-'}</td>
                      <td className="px-3 py-2">{u.verified ? 'Yes' : <Pill tone="amber">No</Pill>}</td>
                      <td className="px-3 py-2">{u.is_active ? 'Yes' : <Pill tone="red">No</Pill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Domains />
        </div>
        <aside className="rounded-lg border border-gray-300 bg-white p-4">
          {current ? <UserPanel key={`${current.id}-${current.role}-${current.is_active}`} user={current} onSaved={(m) => { setFlash(m); load(); }} />
            : <p className="text-sm text-gray-600">Select a user to change their role or access.</p>}
        </aside>
      </div>
    </div>
  );
}
