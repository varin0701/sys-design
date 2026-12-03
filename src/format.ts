const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

export function formatNumber(n: number): string {
  return Math.abs(n) >= 100 ? whole.format(n) : oneDecimal.format(n);
}

export function formatRps(n: number): string {
  return `${formatNumber(n)} req/s`;
}

export function formatMs(n: number | null): string {
  return n === null ? 'n/a' : `${formatNumber(n)} ms`;
}

/** 0.4872 → "48.7%" */
export function formatPercent(fraction: number): string {
  const percent = fraction * 100;
  if (percent > 0 && percent < 0.1) return '<0.1%';
  return `${formatNumber(percent)}%`;
}

export function formatUsd(n: number): string {
  return `$${whole.format(n)}`;
}
