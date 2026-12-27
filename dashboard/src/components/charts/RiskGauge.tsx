import { useRef } from 'react';
import { motion, useInView } from 'framer-motion';
import { MetricNumber } from '../motion/MetricNumber';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { churnRiskLevel } from '../../utils';

interface RiskGaugeProps {
  probability: number;
  size?: number;
}

const RISK_DISPLAY = {
  low: { label: 'Low demo score', color: 'var(--xr-down)', textColor: 'var(--down-text)' },
  medium: { label: 'Medium demo score', color: 'var(--text-muted)', textColor: 'var(--text-secondary)' },
  high: { label: 'High demo score', color: 'var(--xr-up)', textColor: 'var(--up-text)' },
};

function describeArc(cx: number, cy: number, r: number): string {
  // Semi-circle from 180° (left) to 0° (right)
  const startX = cx - r;
  const startY = cy;
  const endX = cx + r;
  const endY = cy;
  return `M ${startX} ${startY} A ${r} ${r} 0 0 1 ${endX} ${endY}`;
}

export function RiskGauge({ probability, size = 180 }: RiskGaugeProps) {
  const ref = useRef<SVGSVGElement>(null);
  const inView = useInView(ref, { once: true });
  const reducedMotion = useReducedMotion();

  const { label, color, textColor } = RISK_DISPLAY[churnRiskLevel(probability)];

  const cx = size / 2;
  const cy = size / 2;
  const r = (size - 14) / 2; // leave room for stroke
  const arcPath = describeArc(cx, cy, r);

  const viewHeight = size / 2 + 2;

  return (
    <div style={{ width: size, textAlign: 'center', position: 'relative' }}>
      <svg
        ref={ref}
        width={size}
        height={viewHeight}
        viewBox={`0 0 ${size} ${viewHeight}`}
      >
        {/* Background arc */}
        <path
          d={arcPath}
          fill="none"
          stroke="var(--border-default)"
          strokeWidth={13}
          strokeLinecap="butt"
        />

        {/* Foreground arc */}
        <motion.path
          d={arcPath}
          fill="none"
          stroke={color}
          strokeWidth={13}
          strokeLinecap="butt"
          initial={{ pathLength: 0 }}
          animate={
            inView
              ? { pathLength: probability }
              : { pathLength: 0 }
          }
          transition={
            reducedMotion
              ? { duration: 0 }
              : { duration: 1.2, ease: [0.05, 0.7, 0.1, 1] }
          }
        />
      </svg>

      {/* Center content */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: cy - 35,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        <MetricNumber
          value={Math.round(probability * 100)}
          format={(n) => `${Math.round(n)} pts`}
          className="text-3xl font-bold tracking-tight"
        />
      </div>
      <span className="block" style={{ color: textColor, fontSize: 14, fontWeight: 700, marginTop: 6 }}>{label}</span>
    </div>
  );
}
