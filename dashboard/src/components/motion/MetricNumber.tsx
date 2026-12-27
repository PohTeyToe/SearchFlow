interface MetricNumberProps {
  /** undefined means there is no figure to show, which is not the same as 0 */
  value: number | undefined;
  format?: (n: number) => string;
  className?: string;
}

/** Shows the final figure from the first frame. A count-up reads as a real 0 until it starts. */
export function MetricNumber({
  value,
  format = (n) => Math.round(n).toLocaleString(),
  className,
}: MetricNumberProps) {
  return <span className={className}>{value === undefined ? '—' : format(value)}</span>;
}
