import { MetricNumber } from '../motion/MetricNumber';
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
  const maxValue = Math.max(0, ...steps.map((s) => s.value));

  return (
    <div className={className} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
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
                  fontSize: 13,
                  color: 'var(--text-secondary)',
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
                  fontSize: 14,
                  fontWeight: 400,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {step.label}
              </span>

              {/* Bar */}
              <div style={{ flex: 1, height: 40, overflow: 'hidden', background: 'var(--border-subtle)' }}>
                {/* The width is there from the start, and growing is only decoration. A bar must never wait for a frame to be true. */}
                <div
                  className="funnel-bar"
                  style={{ height: '100%', width: `${pct}%`, backgroundColor: step.color, animationDelay: `${i * 90}ms` }}
                />
              </div>

              {/* Value */}
              <MetricNumber
                value={step.value}
                className="funnel-value"
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
