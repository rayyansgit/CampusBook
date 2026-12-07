// One headline number.
export default function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-gray-300 bg-white p-3">
      <p className="text-xs text-gray-600">{label}</p>
      <p className="mt-0.5 text-2xl font-semibold">{value}</p>
      {note && <p className="text-xs text-gray-600">{note}</p>}
    </div>
  );
}
