'use client';
// In-app copy of the emails (FR-NOT-09, wireframe p.9).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { NOTIFICATIONS_READ } from '@/lib/events';
import { timeAgo } from '@/lib/time';
import type { Notification } from '@/lib/types';
import { Empty, Loading } from '@/components/ui';

export default function NotificationList({ limit = 50, markRead = false }: { limit?: number; markRead?: boolean }) {
  const uid = useAuth().profile?.id;
  const [rows, setRows] = useState<Notification[] | null>(null);

  useEffect(() => {
    if (!uid) return;
    // admins may read everyone's rows (delivery log), so always ask for our own
    supabase.from('notifications').select('*').eq('user_id', uid).order('id', { ascending: false }).limit(limit)
      .then(async ({ data }) => {
        const list = (data ?? []) as Notification[];
        setRows(list);
        if (markRead && list.some((n) => !n.read_at)) {
          await supabase.rpc('mark_notifications_read');
          window.dispatchEvent(new Event(NOTIFICATIONS_READ));
        }
      });
  }, [uid, limit, markRead]);

  if (rows === null) return <Loading />;
  if (rows.length === 0) return <Empty>No notifications yet.</Empty>;
  return (
    <ul className="divide-y rounded-lg border border-gray-300 bg-white text-sm">
      {rows.map((n) => (
        <li key={n.id}>
          <details className="p-3">
            <summary className="flex cursor-pointer items-baseline gap-2">
              <span className={`flex-1 ${n.read_at ? '' : 'font-semibold'}`}>{!n.read_at && <span className="sr-only">New: </span>}{n.subject}</span>
              <span className="whitespace-nowrap text-xs text-gray-600">{timeAgo(n.created_at)}</span>
            </summary>
            <p className="mt-2 whitespace-pre-wrap break-words text-gray-800">{n.body}</p>
            {n.link && <Link href={n.link} className="mt-2 inline-block underline">Open</Link>}
          </details>
        </li>
      ))}
    </ul>
  );
}
