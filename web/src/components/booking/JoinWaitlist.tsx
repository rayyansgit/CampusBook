'use client';
// Wireframe p.7 "Or wait for this slot" (FR-CON-03, FR-CON-04).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { Alert, Button } from '@/components/ui';

export default function JoinWaitlist({ resourceId, startIso, endIso, attendees, purpose }: {
  resourceId: string; startIso: string; endIso: string; attendees: number; purpose: string;
}) {
  const [ahead, setAhead] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc('waitlist_ahead', { p_resource: resourceId, p_start: startIso, p_end: endIso })
      .then(({ data }) => setAhead(typeof data === 'number' ? data : null));
  }, [resourceId, startIso, endIso]);

  async function join() {
    setError(null);
    setBusy(true);
    const { error: err } = await supabase.rpc('join_waitlist', {
      p_resource: resourceId, p_start: startIso, p_end: endIso, p_attendees: attendees, p_purpose: purpose.trim() || null,
    });
    setBusy(false);
    if (err) setError(friendlyError(err)); else setJoined(true);
  }

  return (
    <section className="mt-5 rounded-lg border border-dashed border-gray-400 p-3 text-sm">
      <h2 className="font-medium">Or wait for this slot</h2>
      {joined ? (
        <p className="mt-1">You are on the waitlist. <Link href="/waitlist/" className="underline">See your place in the queue</Link></p>
      ) : (<>
        {ahead !== null && <p className="mt-1 text-gray-600">{ahead === 0 ? 'Nobody is waiting yet.' : `Queue: ${ahead} ahead of you.`}</p>}
        {error && <div className="mt-2"><Alert>{error}</Alert></div>}
        <Button type="button" variant="secondary" onClick={join} disabled={busy} className="mt-2 w-full">{busy ? 'Joining...' : 'Join waitlist'}</Button>
      </>)}
    </section>
  );
}
