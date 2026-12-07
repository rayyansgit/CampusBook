'use client';
// Student navigation (wireframe p.3). Waitlist is hidden while its flag is off.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { flags } from '@/lib/flags';
import UnreadBadge from './UnreadBadge';
const items = [
  { href: '/browse/', label: 'Browse' },
  { href: '/bookings/', label: 'Bookings' },
  ...(flags.waitlist ? [{ href: '/waitlist/', label: 'Waitlist' }] : []),
  { href: '/me/', label: 'Me' },
];
export default function BottomNav() {
  const path = usePathname() ?? '';
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 flex border-t bg-white pb-[env(safe-area-inset-bottom)]">
      {items.map((i) => {
        const here = path.startsWith(i.href.slice(0, -1));
        return (
          <Link key={i.href} href={i.href} aria-current={here ? 'page' : undefined}
            className={`flex min-h-[44px] flex-1 items-center justify-center px-1 py-3 text-center text-sm ${here ? 'font-semibold text-gray-900 underline underline-offset-4' : 'text-gray-700'}`}>
            {i.label}{i.href === '/me/' && <UnreadBadge />}
          </Link>
        );
      })}
    </nav>
  );
}
