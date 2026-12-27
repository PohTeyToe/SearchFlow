interface AnimatedSparklineProps {
  data: number[];
  width?: number;
  height?: number;
  color?: string;
  className?: string;
}

/** A small line. It is simply there: waiting to be scrolled into view left it out of print, pictures and slow pages. */
export function AnimatedSparkline({
  data,
  width = 80,
  height = 24,
  color = 'var(--accent)',
  className,
}: AnimatedSparklineProps) {
  if (data.length < 2) return <svg width={width} height={height} className={className} />;

  const padding = 2;
  const min = Math.min(...data);
  const range = Math.max(...data) - min || 1;
  const d = data
    .map((v, i) => {
      const x = padding + (i / (data.length - 1)) * (width - padding * 2);
      const y = padding + (1 - (v - min) / range) * (height - padding * 2);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} aria-hidden="true">
      <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" opacity="1" />
    </svg>
  );
}
