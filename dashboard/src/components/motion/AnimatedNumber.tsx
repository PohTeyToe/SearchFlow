import { useRef, useEffect } from 'react';
import { useSpring, useTransform, motion, useInView } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';

interface CountingNumberProps {
  value: number;
  format?: (n: number) => string;
  className?: string;
  duration?: number;
}

function CountingNumber({
  value,
  format = (n) => Math.round(n).toLocaleString(),
  className,
  duration = 1.2,
}: CountingNumberProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const reducedMotion = useReducedMotion();
  const inView = useInView(ref, { once: true });

  const spring = useSpring(0, {
    duration: duration * 1000,
    bounce: 0,
  });

  const display = useTransform(spring, (latest) => format(latest));

  useEffect(() => {
    if (inView) {
      spring.set(value);
    }
  }, [inView, value, spring]);

  if (reducedMotion) {
    return <span className={className}>{format(value)}</span>;
  }

  return <motion.span ref={ref} className={className}>{display}</motion.span>;
}

interface AnimatedNumberProps extends Omit<CountingNumberProps, 'value'> {
  /** undefined means there is no figure to show, which is not the same as 0 */
  value: number | undefined;
}

export function AnimatedNumber({ value, ...props }: AnimatedNumberProps) {
  if (value === undefined) return <span className={props.className}>—</span>;
  return <CountingNumber value={value} {...props} />;
}
