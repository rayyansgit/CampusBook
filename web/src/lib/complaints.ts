// Shared bits of the complaints feature.
import type { ComplaintStatus } from './types';

export const PHOTO_BUCKET = 'complaint-photos';
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024; // the bucket enforces the same limit

export const complaintStatus: Record<ComplaintStatus, { label: string; tone: 'gray' | 'green' | 'amber' | 'red' }> = {
  open: { label: 'Open', tone: 'red' },
  in_progress: { label: 'In progress', tone: 'amber' },
  resolved: { label: 'Resolved', tone: 'green' },
  closed: { label: 'Closed', tone: 'gray' },
};
