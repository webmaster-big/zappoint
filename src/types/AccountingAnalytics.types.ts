
export interface AccountingSummary {
  quantity_sold: number;
  gross_sales: number;
  net_sales: number;
  fee_amount: number;
  discount_amount: number;
  tax_amount: number;
  total_billed: number;  // what was invoiced
  grand_total: number;   // what was collected
  balance_due: number;   // what's still owed
  collected_via_gateway: number;     // payments collected through Authorize.Net
  collected_via_gateway_net: number; // gateway collected minus fees and taxes
  discount_by_source?: {
    special_pricing: number;
    membership: number;
    promo: number;
    gift_card: number;
    other: number;
  };
  collected?: number;
  booking_fee?: number;
  deposits?: number;
  full_payments?: number;
  balance_payments?: number;
  unlinked_paid?: number;
  payment_count?: number;
}

export interface CategoryCard {
  key: string;
  name: string;
  collected: number;
  booking_fee: number;
  records: number;
  payment_count: number;
}

export interface CategoryItem {
  name: string;
  sub_category: string;
  quantity_sold: number;
  gross_sales: number;
  net_sales: number;
  fee_amount: number;
  discount_amount: number;
  tax_amount: number;
  total_billed: number;  // what was invoiced
  grand_total: number;   // what was collected
  balance_due: number;   // what's still owed
  collected_via_gateway: number;     // payments collected through Authorize.Net
  collected_via_gateway_net: number; // gateway collected minus fees and taxes
}

export interface CategoryData {
  name: string;
  is_informational?: boolean; // Add-ons category has this = true (visibility only, already in other totals)
  items: CategoryItem[];
  summary: AccountingSummary;
}

export type ReceiptsGroupBy = 'location' | 'item';

export interface ReceiptsTotals {
  online: number;
  in_store: number;
  unclassified: number;
  total: number;
}

export interface ReceiptsRow extends ReceiptsTotals {
  key: string;
  label: string;
  type?: string | null;
}

export interface ReceiptsDay {
  date: string;
  rows: ReceiptsRow[];
  totals: ReceiptsTotals;
}

export interface DailyReceipts {
  group_by: ReceiptsGroupBy;
  start_date: string;
  end_date: string;
  staff_card_column: 'online' | 'in_store' | 'unclassified';
  has_unclassified: boolean;
  days: ReceiptsDay[];
  totals: ReceiptsTotals;
}

export interface ReportData {
  summary: AccountingSummary;
  categories: CategoryData[];
  category_cards?: CategoryCard[];
  note?: string; // Explains Add-ons visibility
  receipts?: DailyReceipts;
}

export interface FiltersApplied {
  payment_status: 'paid' | 'partial' | 'pending' | 'all';
  include_addons_breakdown: boolean;
  category_filter: string | null;
}

export interface LocationInfo {
  id: number | null;
  location_count?: number;
  name: string;
  company_name: string | null;
  timezone: string;
}

export interface AccountingReportResponse {
  success: boolean;
  data: {
    location: LocationInfo;
    start_date: string;
    end_date: string;
    compare_start_date: string | null;
    compare_end_date: string | null;
    filters_applied: FiltersApplied;
    view_mode: 'booked_on' | 'booked_for';
    view_mode_label: string;
    primary: ReportData;
    comparison: ReportData | null;
    generated_at: string;
  };
}

export interface DailySummary {
  date: string;
  day_of_week: string;
  summary: AccountingSummary;
}

export interface SummaryTrendResponse {
  success: boolean;
  data: {
    location: LocationInfo;
    date_range: {
      start_date: string;
      end_date: string;
      total_days: number;
    };
    view_mode: 'booked_on' | 'booked_for';
    daily_data: DailySummary[];
    range_totals: AccountingSummary;
    generated_at: string;
  };
}

export interface AccountingReportParams {
  location_id: number | null;
  start_date: string;
  end_date?: string; // Optional, defaults to start_date for single-day report
  compare_start_date?: string;
  compare_end_date?: string;
  view_mode?: 'booked_on' | 'booked_for';
  payment_status?: 'paid' | 'partial' | 'pending' | 'all';
  include_addons_breakdown?: boolean;
  category_filter?: string;
  receipts_group_by?: ReceiptsGroupBy;
}

export interface SummaryTrendParams {
  location_id: number | null;
  start_date: string;
  end_date: string;
  view_mode?: 'booked_on' | 'booked_for';
}

export type BaseCardKey =
  | 'quantity_sold'
  | 'discount_amount'
  | 'tax_amount'
  | 'total_billed'
  | 'collected'
  | 'booking_fee'
  | 'deposits'
  | 'collected_via_gateway'
  | 'collected_via_gateway_net';

export type PaymentKind = 'deposit' | 'full' | 'balance';

export type CardPayableType = 'booking' | 'attraction_purchase' | 'event_purchase' | 'ticket_order';

export interface CardDetailReversal {
  id: number;
  kind: 'refund' | 'void';
  at: string | null;
  amount: number;
  booking_fee: number;
}

export interface CardDetailPayment {
  id: number;
  payable_type: CardPayableType;
  payable_id: number;
  reference: string | null;
  category: string | null;
  kind: PaymentKind;
  paid_at: string | null;
  method: string;
  channel: string | null;
  status: string;
  amount: number;
  booking_fee: number;
  in_report_amount: number;
  in_report_fee: number;
  card_label: string | null;
  transaction_id: string | null;
  reversals: CardDetailReversal[];
}

export interface CardDetailRecord {
  payable_type: Exclude<CardPayableType, 'ticket_order'>;
  id: number;
  reference: string | null;
  name: string;
  category: string;
  date: string | null;
  quantity: number;
  total_billed: number;
  discount: number;
  tax: number;
  customer_fees: number;
  amount_paid: number;
  booking_fee: number;
  collected: number;
  balance: number;
}

export interface CardDetailTotals {
  payment_count: number;
  deposits: number;
  full_payments: number;
  balance_payments: number;
  booking_fee: number;
  booking_fee_charged: number;
  booking_fee_refunded: number;
  reversals: number;
  collected: number;
  unlinked_paid: number;
  gateway_deductions?: number;
}

export interface CardDetail {
  card: string;
  label: string;
  value: number;
  location: { id: number | null; name: string };
  start_date: string;
  end_date: string;
  view_mode: 'booked_on' | 'booked_for';
  category_filter: string | null;
  totals: CardDetailTotals;
  payments: CardDetailPayment[];
  records: CardDetailRecord[];
}

export interface CardDetailResponse {
  success: boolean;
  data: CardDetail;
}

export interface CardDetailParams {
  card: string;
  location_id: number | null;
  start_date: string;
  end_date?: string;
  view_mode?: 'booked_on' | 'booked_for';
  payment_status?: 'paid' | 'partial' | 'pending' | 'all';
  category_filter?: string;
}

export interface CardPreferences {
  hidden: string[];
}

export interface CardPreferencesResponse {
  success: boolean;
  data: CardPreferences;
}

export interface ExportParams {
  location_id: number | null;
  start_date: string;
  end_date?: string;
  view_mode?: 'booked_on' | 'booked_for';
  format: 'json' | 'csv';
}
