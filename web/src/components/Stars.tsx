'use client';
// 1-5 star input (a radio group, so it works from the keyboard).
export default function Stars({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div role="radiogroup" aria-label="Rating" className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <label key={n} className="cursor-pointer rounded focus-within:outline focus-within:outline-2 focus-within:outline-gray-900">
          <input type="radio" name="rating" value={n} checked={value === n} onChange={() => onChange(n)} className="sr-only" aria-label={`${n} star${n === 1 ? '' : 's'}`} />
          <span aria-hidden className={`block px-1 text-4xl leading-none ${n <= value ? 'text-amber-600' : 'text-gray-300'}`}>&#9733;</span>
        </label>
      ))}
    </div>
  );
}
