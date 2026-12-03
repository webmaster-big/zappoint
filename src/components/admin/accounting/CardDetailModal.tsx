import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CalendarDays, CornerDownRight, Loader2, MapPin, X } from 'lucide-react';
import StandardButton from '../../ui/StandardButton';
import { useThemeColor } from '../../../hooks/useThemeColor';
import { accountingAnalyticsService } from '../../../services/AccountingAnalyticsService';
import { MICHIGAN_TZ } from '../../../utils/timeFormat';
import {
  formatCurrency,
  formatDateRange,
  formatNegativeCurrency,
  formatSignedCurrency,
  serverMessage,
} from './accountingFormat';
import type {
  CardDetail,
  CardDetailPayment,
  CardDetailRecord,
  FiltersApplied,
} from '../../../types/AccountingAnalytics.types';

export interface CardDetailTarget {
  key: string;
  label: string;
  value: number;
  isCurrency: boolean;
  isNegative: boolean;
}

export interface CardDetailScope {
  location_id: number | null;
  location_name: string;
  start_date: string;
  end_date: string;
  view_mode: 'booked_on' | 'booked_for';
  category_filter: string | null;
  payment_status?: FiltersApplied['payment_status'];
}

interface CardDetailModalProps {
  target: CardDetailTarget;
  scope: CardDetailScope;
  onClose: () => void;
}

const LOAD_FAILED = 'The details for this card could not be loaded.';
const ROW_LIMIT = 200;
const RECORD_CARDS = new Set(['quantity_sold', 'discount_amount', 'tax_amount', 'total_billed', 'collected']);

const KIND_LABELS: Record<string, string> = {
  deposit: 'Deposit',
  full: 'Full payment',
  balance: 'Balance payment',
};

const METHOD_LABELS: Record<string, string> = {
  card: 'Card',
  cash: 'Cash',
  'authorize.net': 'Authorize.Net',
  'in-store': 'In-Store',
};

const PAYABLE_LABELS: Record<string, string> = {
  booking: 'Booking',
  attraction_purchase: 'Attraction purchase',
  event_purchase: 'Event purchase',
};

const STATUS_STYLES: Record<string, string> = {
  completed: 'text-green-700 border-green-300',
  pending: 'text-yellow-700 border-yellow-300',
  refunded: 'text-orange-700 border-orange-300',
  voided: 'text-red-700 border-red-300',
  failed: 'text-red-700 border-red-300',
};

type Column = { label: string; align: 'left' | 'right' };

const PAYMENT_COLUMNS: Column[] = [
  { label: 'Date', align: 'left' },
  { label: 'Reference', align: 'left' },
  { label: 'Category', align: 'left' },
  { label: 'Type', align: 'left' },
  { label: 'Amount', align: 'right' },
  { label: 'Booking fee', align: 'right' },
  { label: 'Method', align: 'left' },
  { label: 'Status', align: 'left' },
];

const RECORD_COLUMNS: Column[] = [
  { label: 'Reference', align: 'left' },
  { label: 'Name', align: 'left' },
  { label: 'Category', align: 'left' },
  { label: 'Date', align: 'left' },
  { label: 'Qty', align: 'right' },
  { label: 'Total billed', align: 'right' },
  { label: 'Discount', align: 'right' },
  { label: 'Customer fees', align: 'right' },
  { label: 'Tax', align: 'right' },
  { label: 'Paid', align: 'right' },
  { label: 'Booking fee', align: 'right' },
  { label: 'Collected', align: 'right' },
  { label: 'Balance', align: 'right' },
];

const toNumber = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const titleCase = (value: unknown): string =>
  String(value ?? '').replace(/[_-]+/g, ' ').replace(/\b\w/g, character => character.toUpperCase());

const methodLabel = (method: string): string => METHOD_LABELS[method] ?? (method ? titleCase(method) : '—');

const viewModeLabel = (mode: 'booked_on' | 'booked_for'): string => (mode === 'booked_on' ? 'Created On' : 'Booked For');

const plural = (count: number, one: string, many: string): string =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

const sameAmount = (a: number, b: number): boolean => Math.abs(a - b) < 0.005;

const formatDateTime = (value: string | null): string => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-US', {
    timeZone: MICHIGAN_TZ,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

const formatDay = (value: string | null): string => {
  if (!value) return '—';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dateOnly ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...(dateOnly ? {} : { timeZone: MICHIGAN_TZ }),
  });
};

const SummaryChip = ({ label, value, lines = [], negative = false }: { label: string; value: string; lines?: string[]; negative?: boolean }) => (
  <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 min-w-0">
    <p className="text-[11px] font-medium text-gray-500">{label}</p>
    <p className={`text-sm sm:text-base font-semibold tabular-nums ${negative ? 'text-red-600' : 'text-gray-900'}`}>{value}</p>
    {lines.map((line, index) => (
      <p key={index} className="text-[10px] leading-snug text-gray-400">{line}</p>
    ))}
  </div>
);

const Section = ({ title, count, children }: { title: string; count: string; children: ReactNode }) => (
  <section>
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2">
      <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
      <span className="text-xs text-gray-500">{count}</span>
    </div>
    {children}
  </section>
);

const EmptyRows = ({ text }: { text: string }) => (
  <p className="py-6 text-center text-sm text-gray-500 border border-dashed border-gray-200 rounded-lg">{text}</p>
);

const TableHead = ({ columns, dense = false }: { columns: Column[]; dense?: boolean }) => (
  <thead>
    <tr className="border-b border-gray-200">
      {columns.map(column => (
        <th
          key={column.label}
          scope="col"
          className={`py-2 ${dense ? 'px-2' : 'px-3'} font-medium text-gray-600 whitespace-nowrap ${column.align === 'right' ? 'text-right' : 'text-left'}`}
        >
          {column.label}
        </th>
      ))}
    </tr>
  </thead>
);

const StatusBadge = ({ status }: { status: string }) => (
  <span className={`inline-flex items-center rounded-full border bg-white px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[status] ?? 'text-gray-700 border-gray-300'}`}>
    {status ? titleCase(status) : '—'}
  </span>
);

const ShareAmount = ({ value, full }: { value: number; full: number }) => (
  <>
    <div className="text-gray-900">{formatCurrency(value)}</div>
    {!sameAmount(value, full) && <div className="text-xs text-gray-500">of {formatCurrency(full)}</div>}
  </>
);

const PaymentsTable = ({ payments }: { payments: CardDetailPayment[] }) => (
  <div className="overflow-x-auto border border-gray-100 rounded-lg">
    <table className="w-full text-sm">
      <TableHead columns={PAYMENT_COLUMNS} />
      <tbody className="divide-y divide-gray-100">
        {payments.map(payment => (
          <Fragment key={payment.id}>
            <tr>
              <td className="py-2 px-3 whitespace-nowrap text-gray-700">{formatDateTime(payment.paid_at)}</td>
              <td className="py-2 px-3 whitespace-nowrap text-gray-900">
                <div className="font-medium text-gray-900">{payment.reference || '—'}</div>
                <div className="text-xs text-gray-500">Payment #{payment.id}</div>
              </td>
              <td className="py-2 px-3 whitespace-nowrap text-gray-700">{payment.category ?? 'Several categories'}</td>
              <td className="py-2 px-3 whitespace-nowrap text-gray-700">{KIND_LABELS[payment.kind] ?? titleCase(payment.kind)}</td>
              <td className="py-2 px-3 whitespace-nowrap text-right tabular-nums text-gray-900">
                <ShareAmount value={payment.in_report_amount} full={payment.amount} />
              </td>
              <td className="py-2 px-3 whitespace-nowrap text-right tabular-nums text-gray-900">
                <ShareAmount value={payment.in_report_fee} full={payment.booking_fee} />
              </td>
              <td className="py-2 px-3 whitespace-nowrap text-gray-700">
                <div>{methodLabel(payment.method)}</div>
                {payment.card_label && <div className="text-xs text-gray-500">{payment.card_label}</div>}
              </td>
              <td className="py-2 px-3 whitespace-nowrap text-gray-700">
                <StatusBadge status={payment.status} />
              </td>
            </tr>
            {(payment.reversals ?? []).map(reversal => (
              <tr key={`reversal-${reversal.id}`} className="bg-gray-50">
                <td className="py-1.5 pl-6 pr-3 whitespace-nowrap text-xs text-gray-500">
                  <span className="inline-flex items-center gap-1">
                    <CornerDownRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {formatDateTime(reversal.at)}
                  </span>
                </td>
                <td className="py-1.5 px-3 whitespace-nowrap text-xs text-gray-500">Payment #{reversal.id}</td>
                <td className="py-1.5 px-3 text-gray-500" />
                <td className="py-1.5 px-3 whitespace-nowrap text-xs font-medium text-gray-700">
                  {reversal.kind === 'void' ? 'Void' : 'Refund'}
                </td>
                <td className="py-1.5 px-3 whitespace-nowrap text-right text-xs tabular-nums text-gray-900">
                  <span className="text-red-600">{formatNegativeCurrency(reversal.amount)}</span>
                </td>
                <td className="py-1.5 px-3 whitespace-nowrap text-right text-xs tabular-nums text-gray-900">
                  {Math.abs(reversal.booking_fee) >= 0.005 ? (
                    <span className="text-red-600">{formatNegativeCurrency(reversal.booking_fee)}</span>
                  ) : '—'}
                </td>
                <td className="py-1.5 px-3 text-gray-500" colSpan={2} />
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </table>
  </div>
);

const RecordsTable = ({ records }: { records: CardDetailRecord[] }) => (
  <div className="overflow-x-auto border border-gray-100 rounded-lg">
    <table className="w-full text-sm">
      <TableHead columns={RECORD_COLUMNS} dense />
      <tbody className="divide-y divide-gray-100">
        {records.map(record => (
          <tr key={`${record.payable_type}-${record.id}`}>
            <td className="py-2 px-2 whitespace-nowrap text-gray-900">
              <div className="font-medium text-gray-900">{record.reference || '—'}</div>
              <div className="text-xs text-gray-500">
                {PAYABLE_LABELS[record.payable_type] ?? 'Sale'} #{record.id}
              </div>
            </td>
            <td className="py-2 px-2 text-gray-900">
              <div className="max-w-[14rem] truncate" title={record.name}>{record.name || '—'}</div>
            </td>
            <td className="py-2 px-2 whitespace-nowrap text-gray-700">{record.category || '—'}</td>
            <td className="py-2 px-2 whitespace-nowrap text-gray-700">{formatDay(record.date)}</td>
            <td className="py-2 px-2 whitespace-nowrap text-right tabular-nums text-gray-900">{toNumber(record.quantity).toLocaleString()}</td>
            <td className="py-2 px-2 whitespace-nowrap text-right tabular-nums text-gray-900">{formatCurrency(record.total_billed)}</td>
            <td className="py-2 px-2 whitespace-nowrap text-right tabular-nums text-gray-400">
              <span className={record.discount > 0 ? 'text-red-600' : ''}>{formatNegativeCurrency(record.discount)}</span>
            </td>
            <td className="py-2 px-2 whitespace-nowrap text-right tabular-nums text-gray-900" data-testid="record-customer-fees">{formatCurrency(record.customer_fees)}</td>
            <td className="py-2 px-2 whitespace-nowrap text-right tabular-nums text-gray-900">{formatCurrency(record.tax)}</td>
            <td className="py-2 px-2 whitespace-nowrap text-right tabular-nums text-gray-900">{formatCurrency(record.amount_paid)}</td>
            <td className="py-2 px-2 whitespace-nowrap text-right tabular-nums text-gray-900">{formatCurrency(record.booking_fee)}</td>
            <td className="py-2 px-2 whitespace-nowrap text-right tabular-nums font-semibold text-gray-900">{formatCurrency(record.collected)}</td>
            <td className="py-2 px-2 whitespace-nowrap text-right tabular-nums font-semibold text-gray-400">
              <span className={record.balance > 0 ? 'text-orange-600' : ''}>{formatCurrency(record.balance)}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const CardDetailModal = ({ target, scope, onClose }: CardDetailModalProps) => {
  const { themeColor } = useThemeColor();
  const titleId = useId();
  const [detail, setDetail] = useState<CardDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [showAllRecords, setShowAllRecords] = useState(false);
  const [showAllPayments, setShowAllPayments] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const pressedBackdropRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    accountingAnalyticsService
      .getCardDetail({
        card: target.key,
        location_id: scope.location_id,
        start_date: scope.start_date,
        end_date: scope.end_date,
        view_mode: scope.view_mode,
        category_filter: scope.category_filter ?? undefined,
        payment_status: scope.payment_status,
      })
      .then(response => {
        if (cancelled) return;
        if (response?.success && response.data) setDetail(response.data);
        else setError(LOAD_FAILED);
      })
      .catch((failure: unknown) => {
        if (cancelled) return;
        setError(serverMessage(failure) ?? LOAD_FAILED);
      });
    return () => {
      cancelled = true;
    };
  }, [
    target.key,
    scope.location_id,
    scope.start_date,
    scope.end_date,
    scope.view_mode,
    scope.category_filter,
    scope.payment_status,
    attempt,
  ]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    return () => {
      previous?.focus();
    };
  }, []);

  const retry = () => {
    setError(null);
    setDetail(null);
    setAttempt(value => value + 1);
  };

  const loading = !detail && !error;
  const label = detail?.label || target.label;
  const value = detail && Number.isFinite(Number(detail.value)) ? Number(detail.value) : target.value;
  const valueText = !target.isCurrency
    ? value.toLocaleString()
    : target.isNegative
      ? formatNegativeCurrency(value)
      : formatCurrency(value);
  const locationName = detail?.location?.name || scope.location_name;
  const startDate = detail?.start_date || scope.start_date;
  const endDate = detail?.end_date || scope.end_date;
  const viewMode = detail?.view_mode || scope.view_mode;
  const categoryFilter = detail ? detail.category_filter : scope.category_filter;

  const totals = detail?.totals ?? null;
  const payments = Array.isArray(detail?.payments) ? detail.payments : [];
  const records = Array.isArray(detail?.records) ? detail.records : [];
  const isCategoryCard = target.key.startsWith('category:');
  const showRecords = RECORD_CARDS.has(target.key) || isCategoryCard;
  const shownRecords = showAllRecords ? records : records.slice(0, ROW_LIMIT);
  const shownPayments = showAllPayments ? payments : payments.slice(0, ROW_LIMIT);

  const showAllButton = (shown: number, total: number, onShowAll: () => void) =>
    total > shown ? (
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-gray-500">
        <span>Showing {shown.toLocaleString()} of {total.toLocaleString()}</span>
        <button
          type="button"
          onClick={onShowAll}
          className={`font-medium text-${themeColor}-600 hover:text-${themeColor}-800`}
        >
          Show all
        </button>
      </div>
    ) : null;

  const recordsSection = showRecords && (
    <Section title="Bookings & purchases" count={plural(records.length, 'sale', 'sales')}>
      {records.length === 0 ? (
        <EmptyRows text="No bookings or purchases for these dates." />
      ) : (
        <RecordsTable records={shownRecords} />
      )}
      {showAllButton(shownRecords.length, records.length, () => setShowAllRecords(true))}
    </Section>
  );

  const paymentsSection = (
    <Section title="Payments" count={plural(payments.length, 'payment', 'payments')}>
      {payments.length === 0 ? (
        <EmptyRows text="No payments for these dates." />
      ) : (
        <PaymentsTable payments={shownPayments} />
      )}
      {showAllButton(shownPayments.length, payments.length, () => setShowAllPayments(true))}
    </Section>
  );

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
      role="presentation"
      onMouseDown={event => {
        pressedBackdropRef.current = event.target === event.currentTarget;
      }}
      onClick={event => {
        if (pressedBackdropRef.current && event.target === event.currentTarget) onClose();
        pressedBackdropRef.current = false;
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white rounded-xl shadow-2xl w-full max-w-7xl max-h-[90vh] flex flex-col min-w-0"
      >
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-4 py-3 sm:px-6 sm:py-4">
          <div className="min-w-0">
            {isCategoryCard && (
              <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500">Collected by category</p>
            )}
            <h2 id={titleId} className="text-base sm:text-lg font-semibold text-gray-900 break-words">
              {label}
            </h2>
            <p className={`text-2xl font-bold tabular-nums ${target.isNegative ? 'text-red-600' : 'text-gray-900'}`}>
              {valueText}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-500">
              <span className="inline-flex items-center gap-1 min-w-0">
                <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="break-words">{locationName}</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {formatDateRange(startDate, endDate)}
              </span>
              <span>View: {viewModeLabel(viewMode)}</span>
              <span>{categoryFilter ? `Category: ${categoryFilter}` : 'All categories'}</span>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {loading && (
            <div className="py-12 flex flex-col items-center justify-center gap-2" role="status">
              <Loader2 className={`w-6 h-6 animate-spin text-${themeColor}-600`} aria-hidden="true" />
              <p className="text-sm text-gray-500">Loading details…</p>
            </div>
          )}

          {error && (
            <div className="py-10 flex flex-col items-center text-center gap-3" role="alert">
              <AlertTriangle className="w-6 h-6 text-amber-500" aria-hidden="true" />
              <p className="text-sm text-gray-700 max-w-sm">{error}</p>
              <StandardButton variant="secondary" size="sm" onClick={retry}>
                Try again
              </StandardButton>
            </div>
          )}

          {detail && totals && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <SummaryChip
                  label="Transactions"
                  value={toNumber(totals.payment_count).toLocaleString()}
                  lines={['Unique payment IDs']}
                />
                <SummaryChip label="Deposits" value={formatCurrency(totals.deposits)} />
                <SummaryChip label="Full payments" value={formatCurrency(totals.full_payments)} />
                <SummaryChip label="Balance payments" value={formatCurrency(totals.balance_payments)} />
                <SummaryChip
                  label="Booking fee"
                  value={formatSignedCurrency(totals.booking_fee)}
                  lines={[
                    `Charged ${formatCurrency(totals.booking_fee_charged)}`,
                    `Refunded ${formatCurrency(totals.booking_fee_refunded)}`,
                  ]}
                />
                <SummaryChip
                  label="Reversals"
                  value={formatNegativeCurrency(totals.reversals)}
                  lines={['Refunds and voids']}
                  negative={totals.reversals >= 0.005}
                />
              </div>

              {totals.unlinked_paid >= 0.005 && (
                <p className="text-xs text-gray-500">
                  {formatCurrency(totals.unlinked_paid)} of what was paid has no payment record (for example, imported bookings), so it is not in the payment types above.
                </p>
              )}

              {target.key === 'collected_via_gateway_net' && totals.gateway_deductions !== undefined && (
                <p className="text-xs text-gray-500" data-testid="gateway-net-math">
                  Card payments {formatCurrency(Math.round((toNumber(totals.deposits) + toNumber(totals.full_payments) + toNumber(totals.balance_payments)) * 100) / 100)} minus tax and customer fees on them {formatCurrency(toNumber(totals.gateway_deductions))} = {formatCurrency(value)} Gateway Net. Booking fees are not part of Gateway Net.
                </p>
              )}

              {recordsSection}
              {paymentsSection}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default CardDetailModal;
