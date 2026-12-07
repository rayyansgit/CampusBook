'use client';
// Change your phone number on the Me page (FR-ACC-10).
import { useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { normalizePhone, showPhone } from '@/lib/phone';
import { Alert, Button, inputBase } from '@/components/ui';

export default function PhoneForm() {
  const { profile, refreshProfile } = useAuth();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!profile) return null;

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!normalizePhone(value)) { setError(friendlyError('PHONE_INVALID')); return; }
    setBusy(true);
    const { error: err } = await supabase.rpc('update_my_phone', { p_phone: value });
    setBusy(false);
    if (err) { setError(friendlyError(err)); return; }
    await refreshProfile();
    setEditing(false);
  }

  if (!editing) {
    return (
      <span>
        {showPhone(profile.phone)}{' '}
        <button className="underline" onClick={() => { setValue(profile.phone ? showPhone(profile.phone) : ''); setEditing(true); }}>{profile.phone ? 'Change' : 'Add'}</button>
      </span>
    );
  }
  return (
    <form onSubmit={save} className="space-y-2">
      <input aria-label="Phone number" type="tel" autoComplete="tel" placeholder="03XX-XXXXXXX" value={value} onChange={(e) => setValue(e.target.value)} className={`${inputBase} w-full`} />
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy} className="py-1.5">Save</Button>
        <Button type="button" variant="secondary" onClick={() => { setEditing(false); setError(null); }} className="py-1.5">Cancel</Button>
      </div>
    </form>
  );
}
