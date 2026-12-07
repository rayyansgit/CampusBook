// Admin-editable configuration (NFR-MNT-01), stored in app_settings.
import { supabase } from './supabase';

export async function getSettings(keys: string[]): Promise<Record<string, string>> {
  const { data } = await supabase.from('app_settings').select('key, value').in('key', keys);
  return Object.fromEntries(((data ?? []) as { key: string; value: string }[]).map((r) => [r.key, r.value]));
}

/** Runs the time-driven database jobs. pg_cron does this every minute; calling it again is harmless. */
export async function runHousekeeping(): Promise<void> {
  await supabase.rpc('run_housekeeping');
}
