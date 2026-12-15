export interface ChartPoint { at: string; y: number }

/** Small dependency-free line chart. Always paired with a text summary by the caller. */
export function LineChart({ points, format, label }: { points: ChartPoint[]; format: (y: number) => string; label: string }) {
  const W = 640, H = 230, L = 56, R = 16, T = 16, B = 34;
  if (points.length === 0) return null;
  const ys = points.map((p) => p.y);
  const lo = Math.min(...ys), hi = Math.max(...ys);
  const pad = (hi - lo || Math.max(1, hi * 0.1)) * 0.15;
  const min = Math.max(0, lo - pad), max = hi + pad;
  const t = points.map((p) => new Date(p.at).getTime());
  const t0 = Math.min(...t), t1 = Math.max(...t);
  const x = (i: number) => (points.length === 1 || t1 === t0 ? L + (W - L - R) / 2 : L + ((t[i] - t0) / (t1 - t0)) * (W - L - R));
  const y = (v: number) => T + (1 - (v - min) / (max - min || 1)) * (H - T - B);
  const d = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ');

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="h-auto w-full text-ink">
      {[min, (min + max) / 2, max].map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#D8E2EF" strokeDasharray="3 4" />
          <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#53657C">{format(v)}</text>
        </g>
      ))}
      <path d={line} fill="none" stroke="#0054A6" strokeWidth="2.5" strokeLinejoin="round" />
      {points.map((p, i) => (
        <circle key={p.at} cx={x(i)} cy={y(p.y)} r="4.5" fill="#fff" stroke="#0054A6" strokeWidth="2.5"><title>{`${d(p.at)}: ${format(p.y)}`}</title></circle>
      ))}
      <text x={x(0)} y={H - 10} textAnchor={points.length === 1 ? 'middle' : 'start'} fontSize="11" fill="#53657C">{d(points[0].at)}</text>
      {points.length > 1 && <text x={x(points.length - 1)} y={H - 10} textAnchor="end" fontSize="11" fill="#53657C">{d(points[points.length - 1].at)}</text>}
    </svg>
  );
}
