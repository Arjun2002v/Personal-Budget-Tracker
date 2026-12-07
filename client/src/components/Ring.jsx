const R = 52;
const C = 2 * Math.PI * R;

/** Circular progress ring. `pct` is 0..100. */
export default function Ring({ pct, color = 'var(--blue)', size = 140, children }) {
  const p = Math.max(0, Math.min(100, pct || 0));
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120">
        <circle className="ring-track" cx="60" cy="60" r={R} />
        <circle
          className="ring-fill" cx="60" cy="60" r={R}
          style={{ stroke: color, strokeDasharray: C, strokeDashoffset: C * (1 - p / 100) }}
        />
      </svg>
      <div className="ring-label">{children}</div>
    </div>
  );
}
