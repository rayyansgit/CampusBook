// CSV export (FR-RPT-09).
type Cell = string | number | null;

/** Quotes every cell. A leading = + - @ in text would run as a formula in Excel, so it gets an apostrophe. */
function cell(v: Cell): string {
  if (v === null) return '';
  const text = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return `"${text.replace(/"/g, '""')}"`;
}

export function downloadCsv(name: string, header: string[], rows: Cell[][]): void {
  const csv = '\ufeff' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n'); // the BOM makes Excel read UTF-8
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
