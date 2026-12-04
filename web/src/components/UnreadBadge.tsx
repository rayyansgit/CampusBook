'use client';
// Number of unread notifications; nothing when there are none.
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { NOTIFICATIONS_READ } from '@/lib/events';

export default function UnreadBadge() {
  const uid = useAuth().profile?.id;
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!uid) return;
    const load = () => supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', uid).is('read_at', null)
      .then(({ count }) => setN(count ?? 0));
    load();
    const t = setInterval(load, 60000);
    window.addEventListener(NOTIFICATIONS_READ, load);
    return () => { clearInterval(t); window.removeEventListener(NOTIFICATIONS_READ, load); };
  }, [uid]);
  return n ? <span aria-label={`${n} unread`} className="ml-1 rounded-full bg-red-100 px-1.5 text-xs text-red-800">{n > 99 ? '99+' : n}</span> : null;
}
