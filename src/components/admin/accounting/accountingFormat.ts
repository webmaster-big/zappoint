const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
});

export const formatCurrency = (value: number): string => usd.format(value);

export const formatSignedCurrency = (value: number): string =>
  value < 0 ? `-${formatCurrency(Math.abs(value))}` : formatCurrency(value);

export const formatNegativeCurrency = (value: number): string =>
  Math.abs(value) < 0.005 ? formatCurrency(0) : `-${formatCurrency(Math.abs(value))}`;

export const serverMessage = (error: unknown): string | null => {
  const message = (error as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return typeof message === 'string' && message.trim() ? message : null;
};

export const formatDateRange = (start: string, end: string): string => {
  const s = new Date(start + 'T00:00:00');
  const e = new Date(end + 'T00:00:00');
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };
  const optsNoYear: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  if (start === end) return s.toLocaleDateString('en-US', opts);
  return `${s.toLocaleDateString('en-US', optsNoYear)} - ${e.toLocaleDateString('en-US', opts)}`;
};
