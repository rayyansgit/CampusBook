'use client';
// FR-NOT-09: notification list, and opting out of reminders (never of booking messages).
import { useState } from 'react';
import AppShell from '@/components/AppShell';
import NotificationList from '@/components/NotificationList';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { friendlyError } from '@/lib/errors';
import { Alert, PageHeader } from '@/components/ui';

function ReminderChoice() {
  const { profile, refreshProfile } = useAuth();
  const [error, setError] = useState<string | null>(null);
  if (!profile) return null;
  async function set(on: boolean) {
    const { error: err } = await supabase.rpc('set_my_notifications', { p_reminders: on });
    if (err) setError(friendlyError(err)); else await refreshProfile();
  }
  return (
    <div className="mt-6 rounded-lg border border-gray-300 bg-white p-3 text-sm">
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={profile.reminders_on} onChange={(e) => set(e.target.checked)} />
        <span>Send me reminders and rating prompts</span>
      </label>
      <p className="mt-1 text-xs text-gray-600">Messages about your own bookings, requests and reports are always sent.</p>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

export default function NotificationsPage() {
  return (
    <AppShell>
      <PageHeader title="Notifications" back="/me/" />
      <NotificationList markRead />
      <ReminderChoice />
    </AppShell>
  );
}
