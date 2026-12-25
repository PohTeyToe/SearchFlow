import { useRef } from 'react';
import { motion, useInView } from 'framer-motion';
import { AnimatedNumber } from '../motion/AnimatedNumber';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { formatShare } from '../../utils';

interface FunnelStep {
  label: string;
  value: number;
  color: string;
}

interface AnimatedFunnelProps {
  steps: FunnelStep[];
  className?: string;
}

export function AnimatedFunnel({ steps, className }: AnimatedFunnelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-60px' });
  const reducedMotion = useReducedMotion();

  const maxValue = Math.max(0, ...steps.map((s) => s.value));

  return (
    <div ref={ref} className={className} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {steps.map((step, i) => {
        const pct = maxValue > 0 ? (step.value / maxValue) * 100 : 0;
        const previous = steps[i - 1];
        const isIncrease = previous !== undefined && step.value > previous.value;

        return (
          <div key={step.label}>
            {/* Change from the previous step. One search can have several clicks, so a step can grow. */}
            {previous !== undefined && previous.value > 0 && (
              <div
                style={{
                  textAlign: 'right',
                  paddingLeft: '12ch',
                  fontSize: 11,
                  color: isIncrease ? 'var(--text-muted)' : 'var(--danger-text)',
                  marginBottom: 2,
                }}
              >
                {isIncrease
                  ? `${formatShare(step.value - previous.value, previous.value, 0)} more than ${previous.label.toLowerCase()}`
                  : `${formatShare(previous.value - step.value, previous.value, 0)} drop-off`}
              </div>
            )}

            {/* Step row */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {/* Label */}
              <span
                style={{
                  width: '12ch',
                  textAlign: 'right',
                  flexShrink: 0,
                  fontSize: 13,
                  fontWeight: 500,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {step.label}
              </span>

              {/* Bar */}
              <div style={{ flex: 1, height: 24, borderRadius: 4, overflow: 'hidden', background: 'var(--border-subtle)' }}>
                <motion.div
                  style={{
                    height: '100%',
                    borderRadius: 4,
                    backgroundColor: step.color,
                  }}
                  initial={{ width: 0 }}
                  animate={inView ? { width: `${pct}%` } : { width: 0 }}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: 0.6, delay: i * 0.15, ease: [0.2, 0, 0, 1] }
                  }
                />
              </div>

              {/* Value */}
              <AnimatedNumber
                value={step.value}
                className="text-sm font-medium"
                duration={0.8}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
