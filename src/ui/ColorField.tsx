import { useId } from 'react';
import { rgbOf } from '../engine/palette';

export function ColorField({
  label,
  value,
  onChange,
  note,
  pass,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  note: string;
  pass: boolean;
}) {
  const id = useId(),
    noteId = useId();
  const real = !!rgbOf(value);
  const hex = real
    ? value.replace('#', '').length === 3
      ? `#${value
          .replace('#', '')
          .split('')
          .map(c => c + c)
          .join('')}`
      : `#${value.replace('#', '')}`
    : '#000000';
  return (
    <div className="ctl colorfield">
      <label htmlFor={id}>{label}</label>
      <span className="row" style={{ gap: 6 }}>
        <input
          id={id}
          type="color"
          value={hex.toLowerCase()}
          aria-describedby={noteId}
          onChange={e => onChange(e.target.value)}
        />
        <input
          value={value}
          aria-label={`${label}, as a hex colour`}
          aria-invalid={!real || !pass || undefined}
          aria-describedby={noteId}
          style={{ width: 92 }}
          onChange={e => onChange(e.target.value.trim())}
        />
      </span>
      <span id={noteId} className={`small ${pass && real ? '' : 'pd-bad'}`}>
        {!real ? '✕ That is not a colour (try #f0ebe6).' : `${pass ? '' : '✕ '}${note}`}
      </span>
    </div>
  );
}
