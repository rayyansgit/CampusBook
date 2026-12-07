// FR-ACC-10. Mirrors normalize_phone() in the database, which has the final say.
export function normalizePhone(input: string): string | null {
  const d = input.replace(/\D/g, '');
  if (/^03\d{9}$/.test(d)) return `+92${d.slice(1)}`;
  if (/^923\d{9}$/.test(d)) return `+${d}`;
  if (/^00923\d{9}$/.test(d)) return `+${d.slice(2)}`;
  return null;
}

/** '+923001234567' -> '0300-1234567' */
export function showPhone(phone: string | null): string {
  return phone ? `0${phone.slice(3, 6)}-${phone.slice(6)}` : '-';
}
