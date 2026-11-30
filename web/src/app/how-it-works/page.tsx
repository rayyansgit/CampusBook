'use client';
// Wireframe p.12. Plain-language explanation of the waitlist and quotas (FR-CON-10).
// The numbers come from the admin's settings, so this page is always true.
import { useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import { getSettings } from '@/lib/settings';
import QuotaList from '@/components/QuotaList';
import { PageHeader } from '@/components/ui';

const mins = (m: number) => (m % 60 === 0 && m > 0 ? `${m / 60} hour${m === 60 ? '' : 's'}` : `${m} minutes`);

export default function HowItWorksPage() {
  const [v, setV] = useState<Record<string, string>>({});
  useEffect(() => {
    getSettings(['claim_window_minutes', 'claim_window_short_minutes', 'claim_short_within_hours', 'checkin_before_minutes', 'checkin_after_minutes']).then(setV);
  }, []);
  const n = (k: string, d: number) => Number(v[k] ?? d);
  const steps: [string, string][] = [
    ['Join: first come, first served', 'When a slot is taken, choose Join waitlist. Your place depends only on when you joined.'],
    ['A slot frees: you get an offer', 'If the whole time you asked for becomes free, the first person in line gets it. If you cannot take it right now, for example you already have another booking then, you are skipped but keep your place.'],
    [`Claim it within ${mins(n('claim_window_minutes', 120))}`, `The slot is held for you alone. If it starts within ${n('claim_short_within_hours', 24)} hours you have ${mins(n('claim_window_short_minutes', 30))} instead. For rooms that need approval, claiming sends a request to the admin.`],
    ['Miss it: next in line', 'An offer you do not claim goes to the next person. Join again if you still want the slot.'],
  ];
  return (
    <AppShell>
      <PageHeader title="How it works" back />
      <section>
        <h2 className="font-medium">Waitlist</h2>
        <ol className="mt-2 space-y-2">
          {steps.map(([t, d], i) => (
            <li key={t} className="flex gap-3 rounded-lg border border-gray-300 bg-white p-3 text-sm">
              <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gray-900 font-semibold text-white">{i + 1}</span>
              <div><p className="font-medium">{t}</p><p className="mt-0.5 text-gray-700">{d}</p></div>
            </li>
          ))}
        </ol>
      </section>
      <section className="mt-6 text-sm">
        <h2 className="font-medium">Quotas</h2>
        <p className="mt-2 text-gray-700">Some resources limit how much one person or one society can book, so everyone gets a turn. Confirmed and pending bookings count, and so do no-shows. Cancelled, rejected and expired ones do not. If a limit changes, the bookings you already have stay.</p>
        <h3 className="mb-1 mt-3 font-medium">Your quotas now</h3>
        <QuotaList empty="You have no limits at the moment." />
      </section>
      <section className="mt-6 space-y-2 text-sm">
        <h2 className="font-medium">Questions</h2>
        {([
          ['Can I leave the waitlist?', 'Yes, any time, from the Waitlist page.'],
          ['When does my entry end?', 'When the slot you asked for starts.'],
          ['What is a no-show?', `Check in from ${n('checkin_before_minutes', 15)} minutes before to ${n('checkin_after_minutes', 15)} minutes after the start, or the booking counts as a no-show.`],
        ] as const).map(([q, a]) => (
          <details key={q} className="rounded-lg border border-gray-300 bg-white p-3"><summary className="cursor-pointer font-medium">{q}</summary><p className="mt-1 text-gray-700">{a}</p></details>
        ))}
      </section>
    </AppShell>
  );
}
