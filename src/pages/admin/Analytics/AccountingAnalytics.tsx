import { Fragment, useState, useEffect, useRef, useCallback } from 'react';
import {
  Download,
  RefreshCcw,
  ChevronDown,
  ChevronUp,
  TrendingUp,
  TrendingDown,
  Minus,
  Hash,
  Tag,
  Receipt,
  BadgePercent,
  Landmark,
  CircleDollarSign,
  CreditCard,
  Globe,
  Store,
  HelpCircle,
  Wallet,
  Layers,
  type LucideIcon,
} from 'lucide-react';
import { useThemeColor } from '../../../hooks/useThemeColor';
import StandardButton from '../../../components/ui/StandardButton';
import DateRangeCalendar from '../../../components/ui/DateRangeCalendar';
import Toast from '../../../components/ui/Toast';
import CounterAnimation from '../../../components/ui/CounterAnimation';
import InfoTooltip from '../../../components/ui/InfoTooltip';
import ManageCardsMenu from '../../../components/admin/accounting/ManageCardsMenu';
import CardDetailModal, { type CardDetailScope, type CardDetailTarget } from '../../../components/admin/accounting/CardDetailModal';
import { useCardPreferences } from '../../../components/admin/accounting/useCardPreferences';
import { formatCurrency, formatDateRange, formatSignedCurrency } from '../../../components/admin/accounting/accountingFormat';
import { accountingAnalyticsService } from '../../../services/AccountingAnalyticsService';
import { useLocationScope } from '../../../contexts/LocationContext';
import { michiganTodayKey } from '../../../utils/dashboardTimeframe';
import type {
  AccountingReportResponse,
  AccountingSummary,
  BaseCardKey,
  CategoryData,
  CategoryItem,
  DailyReceipts,
  ReceiptsGroupBy,
  ReceiptsTotals,
} from '../../../types/AccountingAnalytics.types';

const calculateChange = (primary: number, compare: number): { value: number; display: string; direction: 'up' | 'down' | 'neutral' } => {
  if (compare === 0 && primary === 0) return { value: 0, display: '0%', direction: 'neutral' };
  if (compare === 0) return primary > 0 ? { value: 100, display: '+100%', direction: 'up' } : { value: -100, display: '-100%', direction: 'down' };
  const change = ((primary - compare) / Math.abs(compare)) * 100;
  const sign = change >= 0 ? '+' : '';
  const direction = change > 0 ? 'up' : change < 0 ? 'down' : 'neutral';
  return { value: change, display: `${sign}${change.toFixed(1)}%`, direction };
};

type ItemTotals = Omit<CategoryItem, 'name' | 'sub_category'>;

const emptyTotals = (): ItemTotals => ({
  quantity_sold: 0,
  gross_sales: 0,
  net_sales: 0,
  fee_amount: 0,
  discount_amount: 0,
  tax_amount: 0,
  total_billed: 0,
  grand_total: 0,
  balance_due: 0,
  collected_via_gateway: 0,
  collected_via_gateway_net: 0,
});

const sumItems = (items: CategoryItem[]): ItemTotals =>
  items.reduce<ItemTotals>((acc, item) => {
    (Object.keys(acc) as Array<keyof ItemTotals>).forEach(key => {
      acc[key] += item[key] ?? 0;
    });
    return acc;
  }, emptyTotals());

// Packages cover both parties and escape rooms, and attractions cover both
// activities and wristbands, so each section is broken out by its own labels.
const groupItemsByLabel = (items: CategoryItem[]) => {
  const groups = new Map<string, CategoryItem[]>();
  items.forEach(item => {
    const key = item.sub_category || 'Uncategorized';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  });
  return [...groups.entries()]
    .sort((a, b) => (a[0] === 'Uncategorized' ? 1 : b[0] === 'Uncategorized' ? -1 : a[0].localeCompare(b[0])))
    .map(([name, groupItems]) => ({ name, items: groupItems, totals: sumItems(groupItems) }));
};

const RECEIPT_COLUMNS: Array<{ key: keyof Omit<ReceiptsTotals, 'total'>; label: string; tooltip: string; icon: typeof Globe }> = [
  {
    key: 'online',
    label: 'Online Revenue',
    tooltip: 'Online payments posted for the selected business day, less online refunds posted that day. Includes tax and customer fees in those payments.',
    icon: Globe,
  },
  {
    key: 'in_store',
    label: 'In-Store Collected',
    tooltip: 'Cash and venue-terminal payments recorded in ZapZone for the selected business day, less in-store refunds posted that day.',
    icon: Store,
  },
  {
    key: 'unclassified',
    label: 'Unclassified Receipts',
    tooltip: 'Posted payments and refunds whose collection channel still needs verification.',
    icon: HelpCircle,
  },
];

const formatReceiptDay = (date: string): string =>
  new Date(date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

interface SummaryCardDef {
  key: BaseCardKey;
  label: string;
  icon: LucideIcon;
  isCurrency: boolean;
  isNegative?: boolean;
  tooltip: string;
  read: (summary: AccountingSummary) => number;
}

interface SummaryCardView {
  key: string;
  label: string;
  value: number;
  compareValue: number | null;
  icon: LucideIcon;
  isCurrency: boolean;
  isNegative: boolean;
  tooltip?: string;
  note?: string;
}

const collectedOf = (summary: AccountingSummary): number =>
  summary.collected ?? summary.grand_total + (summary.booking_fee ?? 0);

const BASE_CARDS: SummaryCardDef[] = [
  { key: 'quantity_sold', label: 'Qty Sold', icon: Hash, isCurrency: false, tooltip: 'Total number of items sold', read: summary => summary.quantity_sold },
  { key: 'discount_amount', label: 'Discounts', icon: Tag, isCurrency: true, isNegative: true, tooltip: 'Total discounts applied', read: summary => summary.discount_amount },
  { key: 'tax_amount', label: 'Tax Charged', icon: Landmark, isCurrency: true, tooltip: 'Billed tax', read: summary => summary.tax_amount },
  { key: 'total_billed', label: 'Total Billed', icon: CircleDollarSign, isCurrency: true, tooltip: 'The bill after discounts', read: summary => summary.total_billed },
  { key: 'collected', label: 'Collected', icon: Receipt, isCurrency: true, tooltip: 'Paid so far on these bookings and purchases, including booking fees. Each payment is counted once.', read: collectedOf },
  { key: 'booking_fee', label: 'Booking Fee', icon: BadgePercent, isCurrency: true, tooltip: 'Booking fees charged on booking-site card payments, minus fees returned by refunds.', read: summary => summary.booking_fee ?? 0 },
  { key: 'deposits', label: 'Deposits', icon: Wallet, isCurrency: true, tooltip: 'First payments that did not pay the order in full, before the booking fee. A paid-in-full payment is not a deposit.', read: summary => summary.deposits ?? 0 },
  { key: 'collected_via_gateway', label: 'Authorize Payment', icon: CreditCard, isCurrency: true, tooltip: 'Total collected via Authorize.Net, including booking fees taken through Authorize.Net. In-store payments are not included.', read: summary => summary.collected_via_gateway },
  { key: 'collected_via_gateway_net', label: 'Gateway Net', icon: CreditCard, isCurrency: true, tooltip: 'Gateway collected minus fees and taxes. In-store payments are not included.', read: summary => summary.collected_via_gateway_net },
];

const CARD_GRID_CLASS = 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3';

const buildSummaryCards = (data: AccountingReportResponse['data']): { base: SummaryCardView[]; categories: SummaryCardView[] } => {
  const summary = data.primary.summary;
  const comparison = data.comparison?.summary ?? null;
  const comparisonCategories = data.comparison?.category_cards;

  const base = BASE_CARDS.map((card): SummaryCardView => ({
    key: card.key,
    label: card.label,
    value: card.read(summary),
    compareValue: comparison ? card.read(comparison) : null,
    icon: card.icon,
    isCurrency: card.isCurrency,
    isNegative: card.isNegative ?? false,
    tooltip: card.tooltip,
  }));

  const categories = (data.primary.category_cards ?? []).map((card): SummaryCardView => {
    const records = Number(card.records) || 0;
    return {
      key: card.key,
      label: card.name,
      value: card.collected,
      compareValue: Array.isArray(comparisonCategories)
        ? comparisonCategories.find(entry => entry.key === card.key)?.collected ?? 0
        : null,
      icon: Layers,
      isCurrency: true,
      isNegative: false,
      note: `${records.toLocaleString()} ${records === 1 ? 'sale' : 'sales'}`,
    };
  });

  return { base, categories };
};

const AccountingAnalytics: React.FC = () => {
  const { themeColor, fullColor } = useThemeColor();
  const { effectiveLocationId } = useLocationScope();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [reportData, setReportData] = useState<AccountingReportResponse['data'] | null>(null);
  const [showCompare, setShowCompare] = useState(false);

  
  const [startDate, setStartDate] = useState<string>(() => michiganTodayKey());
  const [endDate, setEndDate] = useState<string>('');
  const [compareStartDate, setCompareStartDate] = useState<string>('');
  const [compareEndDate, setCompareEndDate] = useState<string>('');
  
  const [viewMode, setViewMode] = useState<'booked_for' | 'booked_on'>('booked_on');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [receiptsGroupBy, setReceiptsGroupBy] = useState<ReceiptsGroupBy>('location');
  const receiptsGroupByLoaded = useRef(receiptsGroupBy);

  const reportLocationId = effectiveLocationId;
  const locationCacheKey = reportLocationId === null ? 'all' : String(reportLocationId);

  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(
    new Set(['Parties', 'Attractions', 'Events', 'Add-ons'])
  );
  
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const [availableCategories, setAvailableCategories] = useState<string[]>([]);

  const reportRequest = useRef(0);

  const [detailCard, setDetailCard] = useState<{ target: CardDetailTarget; scope: CardDetailScope } | null>(null);
  const closeCardDetail = useCallback(() => setDetailCard(null), []);
  const showCardError = useCallback((message: string) => setToast({ message, type: 'error' }), []);
  const cardPrefs = useCardPreferences(showCardError);

  const fetchReport = async (showRefreshing = false) => {
    if (!startDate) return;

    const request = ++reportRequest.current;

    const cacheKey = `zapzone_acct_report_v2_${locationCacheKey}_${startDate}_${endDate || ''}_${viewMode}_${categoryFilter || 'all'}_${receiptsGroupBy}`;

    if (!showRefreshing && !reportData) {
      try {
        const cached = sessionStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          setReportData(parsed);
          setLoading(false);
          setRefreshing(true);
        } else {
          setLoading(true);
        }
      } catch {
        setLoading(true);
      }
    } else if (showRefreshing) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const response = await accountingAnalyticsService.getReport({
        location_id: reportLocationId,
        start_date: startDate,
        end_date: endDate || undefined,
        compare_start_date: compareStartDate || undefined,
        compare_end_date: compareEndDate || undefined,
        view_mode: viewMode,
        category_filter: categoryFilter || undefined,
        receipts_group_by: receiptsGroupBy,
      });

      if (request !== reportRequest.current) return;

      if (response.success) {
        setReportData(response.data);
        if (!categoryFilter) {
          setAvailableCategories(
            Array.from(
              new Set(
                (response.data.primary.categories ?? [])
                  .flatMap((category) => category.items.map((item) => item.sub_category))
                  .filter((name): name is string => !!name && name !== 'Uncategorized'),
              ),
            ).sort((a, b) => a.localeCompare(b)),
          );
        }
        try {
          sessionStorage.setItem(cacheKey, JSON.stringify(response.data));
        } catch { /* sessionStorage full — ignore */ }
      }
    } catch (error) {
      if (request !== reportRequest.current) return;
      console.error('Failed to fetch report:', error);
      const shownGroupBy = reportData?.primary?.receipts?.group_by;
      if (shownGroupBy && shownGroupBy !== receiptsGroupBy) {
        receiptsGroupByLoaded.current = shownGroupBy;
        setReceiptsGroupBy(shownGroupBy);
      }
      const axiosError = error as { response?: { status?: number } };
      if (axiosError.response?.status === 404) {
        setToast({ message: 'No data found for selected date', type: 'error' });
      } else {
        setToast({ message: 'Failed to load report', type: 'error' });
      }
      if (!reportData) setReportData(null);
    } finally {
      if (request === reportRequest.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  useEffect(() => {
    if (locationCacheKey) {
      fetchReport();
    } else {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationCacheKey]);

  useEffect(() => {
    if (receiptsGroupByLoaded.current === receiptsGroupBy) return;
    receiptsGroupByLoaded.current = receiptsGroupBy;
    fetchReport(true);
  }, [receiptsGroupBy]);



  const toggleCategory = (name: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const handleExport = async () => {
    if (!startDate) return;
    try {
      accountingAnalyticsService.downloadCSV(reportLocationId, startDate, endDate || undefined, viewMode, categoryFilter || undefined, receiptsGroupBy);
      setToast({ message: 'Downloading CSV...', type: 'success' });
    } catch {
      setToast({ message: 'Export failed', type: 'error' });
    }
  };

  if (loading && !reportData) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className={`animate-spin rounded-full h-12 w-12 border-b-2 border-${fullColor} mx-auto mb-4`}></div>
          <p className="text-gray-600">Loading analytics...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="px-6 py-8">
      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}

      {refreshing && (
        <div className={`mb-4 flex items-center gap-2 rounded-lg border border-${themeColor}-200 bg-${themeColor}-50 px-4 py-2.5 text-sm text-${themeColor}-700`}>
          <RefreshCcw className="h-4 w-4 animate-spin" />
          <span>Updating data in the background... You may see outdated figures until the refresh completes.</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Accounting & Analytics</h1>
          <p className="text-gray-600 mt-1">
            Daily receipts count each payment and refund on the business day it posts. Sales cover {viewMode === 'booked_for' ? 'visits scheduled for' : 'purchases made on'} the selected dates.
          </p>
        </div>
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <div className="w-56">
          <DateRangeCalendar
            startDate={startDate}
            endDate={endDate}
            onChange={(start, end) => {
              setStartDate(start);
              setEndDate(end);
              setToast({ message: 'Click the refresh button to update the report', type: 'success' });
            }}
            themeColor={themeColor}
          />
        </div>
        <select
          value={viewMode}
          onChange={(e) => {
            setViewMode(e.target.value as 'booked_for' | 'booked_on');
            setToast({ message: 'Click the refresh button to update the report', type: 'success' });
          }}
          className={`px-2 py-1.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-${themeColor}-600 focus:border-${themeColor}-600`}
        >
          <option value="booked_for">Booked For</option>
          <option value="booked_on">Created On</option>
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setToast({ message: 'Click the refresh button to update the report', type: 'success' });
          }}
          aria-label="Filter by category"
          className={`px-2 py-1.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-${themeColor}-600 focus:border-${themeColor}-600`}
        >
          <option value="">All categories</option>
          {availableCategories.map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
        <StandardButton
          onClick={() => setShowCompare(!showCompare)}
          variant={showCompare ? 'primary' : 'secondary'}
          size="sm"
        >
          {showCompare ? 'Hide Compare' : 'Compare'}
        </StandardButton>
        <StandardButton onClick={() => fetchReport(true)} variant="secondary" size="sm" icon={RefreshCcw} loading={refreshing}>
          {''}
        </StandardButton>
        <StandardButton onClick={() => handleExport()} variant="secondary" size="sm" icon={Download}>
          CSV
        </StandardButton>
      </div>

      {showCompare && (
        <div className="mb-6 flex flex-wrap items-center gap-2 bg-gray-50 rounded-lg px-4 py-3 border border-gray-200">
          <span className="text-sm font-medium text-gray-700">Compare with:</span>
          <div className="w-56">
            <DateRangeCalendar
              startDate={compareStartDate}
              endDate={compareEndDate}
              onChange={(start, end) => {
                setCompareStartDate(start);
                setCompareEndDate(end);
                setToast({ message: 'Click the refresh button to update the report', type: 'success' });
              }}
              themeColor={themeColor}
            />
          </div>
        </div>
      )}

      {reportData?.comparison && reportData.compare_start_date && (
        <div className={`mb-6 bg-${themeColor}-50 border border-${themeColor}-200 rounded-lg p-4 flex items-center gap-3`}>
          <div>
            <p className={`font-medium text-${themeColor}-900`}>
              Comparing: {formatDateRange(reportData.start_date, reportData.end_date)} vs {formatDateRange(reportData.compare_start_date, reportData.compare_end_date!)}
            </p>
            <p className={`text-sm text-${themeColor}-600`}>View Mode: {reportData.view_mode_label}</p>
          </div>
        </div>
      )}

      {reportData?.primary?.receipts && (
        <DailyReceiptsSection
          receipts={reportData.primary.receipts}
          comparison={reportData.comparison?.receipts ?? null}
          groupBy={receiptsGroupBy}
          onGroupByChange={setReceiptsGroupBy}
          themeColor={themeColor}
        />
      )}

      {reportData?.primary?.summary && (() => {
        const summary = reportData.primary.summary;
        const { base, categories } = buildSummaryCards(reportData);
        const hiddenCards = new Set(cardPrefs.hidden);
        const visibleBase = base.filter(card => !hiddenCards.has(card.key));
        const visibleCategories = categories.filter(card => !hiddenCards.has(card.key));
        const cardOptions = [
          ...base.map(card => ({ key: card.key, label: card.label, group: 'Summary' })),
          ...categories.map(card => ({ key: card.key, label: card.label, group: 'Categories' })),
        ];
        const openCard = (card: SummaryCardView) => {
          setDetailCard({
            target: {
              key: card.key,
              label: card.label,
              value: card.value,
              isCurrency: card.isCurrency,
              isNegative: card.isNegative,
            },
            scope: {
              location_id: reportData.location?.id ?? null,
              location_name: reportData.location?.name ?? '',
              start_date: reportData.start_date,
              end_date: reportData.end_date,
              view_mode: reportData.view_mode,
              category_filter: reportData.filters_applied?.category_filter ?? null,
              payment_status: reportData.filters_applied?.payment_status,
            },
          });
        };
        const renderCard = (card: SummaryCardView) => {
          const Icon = card.icon;
          const change = card.compareValue !== null ? calculateChange(card.value, card.compareValue) : null;
          const valueText = card.isCurrency
            ? `${card.isNegative ? '-' : ''}${formatCurrency(card.value)}`
            : card.value.toLocaleString();
          return (
            <div
              key={card.key}
              role="button"
              tabIndex={0}
              aria-haspopup="dialog"
              aria-label={`${card.label}: ${valueText}. Show details`}
              onClick={() => openCard(card)}
              onKeyDown={event => {
                if (event.target !== event.currentTarget) return;
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  openCard(card);
                }
              }}
              className="bg-white rounded-xl p-3 shadow-sm border border-gray-100 cursor-pointer select-none transition-shadow hover:shadow-md hover:border-gray-300 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex-1 min-w-0">
                  <div className="flex items-start gap-1">
                    <p className="text-[11px] font-medium text-gray-500 leading-tight">{card.label}</p>
                    {card.tooltip && (
                      <span className="inline-flex shrink-0" onClick={event => event.stopPropagation()}>
                        <InfoTooltip
                          content={card.tooltip}
                          size={12}
                          widthClass="w-64"
                          iconClassName="text-gray-300 hover:text-gray-500"
                        />
                      </span>
                    )}
                  </div>
                  <div className="mt-1">
                    {card.isCurrency ? (
                      <span className={`text-sm font-bold ${card.isNegative ? 'text-red-600' : 'text-gray-900'}`}>
                        {valueText}
                      </span>
                    ) : (
                      <CounterAnimation value={card.value} className="text-sm font-bold text-gray-900" />
                    )}
                  </div>
                  {change && card.compareValue !== null ? (
                    <div className="mt-0.5">
                      <p className="text-[10px] text-gray-400">
                        vs {card.isCurrency ? `${card.isNegative ? '-' : ''}${formatCurrency(card.compareValue)}` : card.compareValue}
                      </p>
                      <p className={`text-[10px] flex items-center gap-0.5 ${
                        change.direction === 'up' ? 'text-green-600' : change.direction === 'down' ? 'text-red-600' : 'text-gray-400'
                      }`}>
                        {change.direction === 'up' ? <TrendingUp className="w-2.5 h-2.5" /> : change.direction === 'down' ? <TrendingDown className="w-2.5 h-2.5" /> : <Minus className="w-2.5 h-2.5" />}
                        {change.display}
                      </p>
                    </div>
                  ) : !card.note ? (
                    <p className="text-[10px] mt-0.5 text-gray-400">&nbsp;</p>
                  ) : null}
                  {card.note && <p className="text-[10px] mt-0.5 text-gray-400">{card.note}</p>}
                </div>
                <div className={`p-1 bg-${themeColor}-50 rounded-md flex-shrink-0`}>
                  <Icon className={`w-3.5 h-3.5 text-${themeColor}-600`} />
                </div>
              </div>
            </div>
          );
        };
        return (
          <div className="mb-6">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-gray-900">Summary</h2>
                <p className="text-xs sm:text-sm text-gray-500">Click a card to see the payments and sales behind it.</p>
              </div>
              <ManageCardsMenu
                options={cardOptions}
                hidden={hiddenCards}
                ready={cardPrefs.ready}
                loaded={cardPrefs.loaded}
                onToggle={cardPrefs.toggle}
                onShowAll={cardPrefs.showAll}
                onReload={cardPrefs.reload}
                onReloadFailed={() => setToast({ message: 'Your card choices could not be loaded. Please try again.', type: 'error' })}
              />
            </div>
            {!cardPrefs.ready ? (
              <div className={CARD_GRID_CLASS} aria-hidden="true">
                {base.map(card => (
                  <div key={card.key} className="bg-white rounded-xl p-3 shadow-sm border border-gray-100 animate-pulse">
                    <div className="h-2.5 w-16 rounded bg-gray-200" />
                    <div className="mt-2 h-4 w-20 rounded bg-gray-200" />
                    <div className="mt-2 h-2.5 w-10 rounded bg-gray-100" />
                  </div>
                ))}
              </div>
            ) : visibleBase.length === 0 && visibleCategories.length === 0 ? (
              <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100 text-center">
                <p className="text-sm text-gray-600">All summary cards are hidden.</p>
                <div className="mt-3">
                  <StandardButton variant="secondary" size="sm" onClick={cardPrefs.showAll}>
                    Show all cards
                  </StandardButton>
                </div>
              </div>
            ) : (
              <>
                {visibleBase.length > 0 && (
                  <div className={CARD_GRID_CLASS}>{visibleBase.map(renderCard)}</div>
                )}
                {visibleCategories.length > 0 && (
                  <div className={visibleBase.length > 0 ? 'mt-4' : ''}>
                    <div className="mb-2 flex items-center gap-1">
                      <h3 className="text-sm font-semibold text-gray-700">Collected by category</h3>
                      <InfoTooltip
                        content="Collected, split by category, booking fees included. These cards add up to Collected and overlap the Deposits and Booking Fee cards, so don't add the two together."
                        size={12}
                        widthClass="w-72"
                      />
                    </div>
                    <div className={CARD_GRID_CLASS}>{visibleCategories.map(renderCard)}</div>
                  </div>
                )}
              </>
            )}
            {summary.discount_by_source && (
              <div className="mt-3 bg-white rounded-xl p-3 shadow-sm border border-gray-100">
                <p className="text-[11px] font-medium text-gray-500 mb-2">Discounts by source</p>
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                  {([
                    ['Special Pricing', summary.discount_by_source.special_pricing],
                    ['Membership', summary.discount_by_source.membership],
                    ['Promo', summary.discount_by_source.promo],
                    ['Gift Card', summary.discount_by_source.gift_card],
                    ['Other', summary.discount_by_source.other],
                  ] as [string, number][]).map(([label, val]) => (
                    <span key={label} className="text-gray-600">{label}: <span className="text-red-600 font-medium">-{formatCurrency(val)}</span></span>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {reportData?.primary?.categories && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="p-6 border-b border-gray-100 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-gray-900">Sales by Category</h2>
              <p className="text-sm text-gray-500">Bookings and purchases {viewMode === 'booked_for' ? 'scheduled for' : 'made on'} the selected dates, by Parties, Attractions, Events, and Add-ons</p>
            </div>
            <div className="flex gap-2 text-sm">
              <button
                onClick={() => setExpandedCategories(new Set(reportData.primary.categories.map(c => c.name)))}
                className={`text-${themeColor}-600 hover:text-${themeColor}-700 font-medium`}
              >
                Expand All
              </button>
              <span className="text-gray-300">|</span>
              <button
                onClick={() => setExpandedCategories(new Set())}
                className="text-gray-500 hover:text-gray-700"
              >
                Collapse All
              </button>
            </div>
          </div>
          <div className="divide-y divide-gray-100">
            {reportData.primary.categories.map((category) => (
              <CategorySection
                key={category.name}
                category={category}
                comparisonCategory={reportData.comparison?.categories.find(c => c.name === category.name) ?? null}
                isExpanded={expandedCategories.has(category.name)}
                onToggle={() => toggleCategory(category.name)}
                themeColor={themeColor}
              />
            ))}
          </div>
        </div>
      )}

      {!reportData && !loading && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-12 text-center">
          <p className="text-gray-500">No data available for the selected date range.</p>
        </div>
      )}

      {detailCard && (
        <CardDetailModal
          key={detailCard.target.key}
          target={detailCard.target}
          scope={detailCard.scope}
          onClose={closeCardDetail}
        />
      )}
    </div>
  );
};

interface DailyReceiptsSectionProps {
  receipts: DailyReceipts;
  comparison: DailyReceipts | null;
  groupBy: ReceiptsGroupBy;
  onGroupByChange: (groupBy: ReceiptsGroupBy) => void;
  themeColor: string;
}

const DailyReceiptsSection: React.FC<DailyReceiptsSectionProps> = ({ receipts, comparison, groupBy, onGroupByChange, themeColor }) => {
  const columns = RECEIPT_COLUMNS.filter(column => column.key !== 'unclassified' || receipts.has_unclassified || comparison?.has_unclassified);
  const firstColumn = receipts.group_by === 'item' ? 'Item' : 'Location';
  const colSpan = columns.length + 2;

  return (
    <div className="mb-6 bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
      <div className="p-6 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Daily Receipts</h2>
          <p className="text-sm text-gray-500">Each payment and refund counts on the business day it posts, whatever the visit date.</p>
        </div>
        <div className="inline-flex rounded-lg border border-gray-200 p-0.5 text-sm" role="group" aria-label="Group daily receipts">
          {(['location', 'item'] as ReceiptsGroupBy[]).map(option => (
            <button
              key={option}
              type="button"
              onClick={() => onGroupByChange(option)}
              aria-pressed={groupBy === option}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors ${groupBy === option ? `bg-${themeColor}-600 text-white` : 'text-gray-600 hover:bg-gray-100'}`}
            >
              {option === 'location' ? 'By location' : 'By item'}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-6 pb-2">
        {columns.map(column => {
          const Icon = column.icon;
          const value = receipts.totals[column.key];
          const compareValue = comparison?.totals[column.key];
          const change = compareValue !== undefined ? calculateChange(value, compareValue) : null;
          return (
            <div key={column.key} className="rounded-xl border border-gray-100 bg-gray-50 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-gray-500 flex items-center gap-1">
                  {column.label}
                  <InfoTooltip content={column.tooltip} size={12} widthClass="w-64" />
                </p>
                <Icon className={`w-4 h-4 text-${themeColor}-600`} />
              </div>
              <p className={`mt-1 text-lg font-bold ${value < 0 ? 'text-red-600' : 'text-gray-900'}`}>{formatSignedCurrency(value)}</p>
              {change && compareValue !== undefined && (
                <p className="text-[11px] text-gray-400">vs {formatSignedCurrency(compareValue)} ({change.display})</p>
              )}
            </div>
          );
        })}
      </div>

      <div className="px-6 pb-6 overflow-x-auto">
        {receipts.days.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">No payments or refunds posted on these dates.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200">
                <th className="text-left py-3 px-2 font-medium text-gray-600">{firstColumn}</th>
                {columns.map(column => (
                  <th key={column.key} className="text-right py-3 px-2 font-medium text-gray-600">
                    <span className="inline-flex items-center gap-1">
                      {column.label}
                      <InfoTooltip content={column.tooltip} size={12} widthClass="w-64" />
                    </span>
                  </th>
                ))}
                <th className="text-right py-3 px-2 font-medium text-gray-600">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {receipts.days.map(day => (
                <Fragment key={day.date}>
                  {receipts.days.length > 1 && (
                    <tr className="bg-gray-100/70">
                      <td colSpan={colSpan} className="py-2 px-2 text-xs font-bold uppercase tracking-wider text-gray-500">{formatReceiptDay(day.date)}</td>
                    </tr>
                  )}
                  {day.rows.map(row => (
                    <tr key={`${day.date}-${row.key}`} className="hover:bg-gray-50">
                      <td className="py-3 px-2 font-medium text-gray-900">
                        {row.label}
                        {row.type && <span className="ml-2 text-xs font-normal text-gray-500">{row.type}</span>}
                      </td>
                      {columns.map(column => (
                        <td key={column.key} className={`py-3 px-2 text-right ${row[column.key] < 0 ? 'text-red-600' : 'text-gray-900'}`}>{formatSignedCurrency(row[column.key])}</td>
                      ))}
                      <td className="py-3 px-2 text-right font-semibold text-gray-900">{formatSignedCurrency(row.total)}</td>
                    </tr>
                  ))}
                  {receipts.days.length > 1 && (
                    <tr className="bg-gray-50 font-medium text-gray-700">
                      <td className="py-2.5 px-2">Day total</td>
                      {columns.map(column => (
                        <td key={column.key} className="py-2.5 px-2 text-right">{formatSignedCurrency(day.totals[column.key])}</td>
                      ))}
                      <td className="py-2.5 px-2 text-right font-semibold">{formatSignedCurrency(day.totals.total)}</td>
                    </tr>
                  )}
                </Fragment>
              ))}
              <tr className={`bg-${themeColor}-50 font-semibold`}>
                <td className="py-3 px-2 text-gray-900">TOTAL</td>
                {columns.map(column => (
                  <td key={column.key} className="py-3 px-2 text-right text-gray-900">{formatSignedCurrency(receipts.totals[column.key])}</td>
                ))}
                <td className={`py-3 px-2 text-right text-${themeColor}-700`}>{formatSignedCurrency(receipts.totals.total)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

interface CategorySectionProps {
  category: CategoryData;
  comparisonCategory: CategoryData | null;
  isExpanded: boolean;
  onToggle: () => void;
  themeColor: string;
}

const CategorySection: React.FC<CategorySectionProps> = ({
  category,
  comparisonCategory,
  isExpanded,
  onToggle,
  themeColor,
}) => {
  const comparisonItemMap = new Map<string, CategoryItem>();
  if (comparisonCategory) {
    comparisonCategory.items.forEach(item => comparisonItemMap.set(item.name, item));
  }
  const labelGroups = groupItemsByLabel(category.items);
  const showLabelGroups = labelGroups.length > 0;
  const showLabelTotals = labelGroups.length > 1;
  return (
    <div>
      <button
        onClick={onToggle}
        className="w-full px-6 py-4 flex items-center justify-between hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-center gap-3">
          {isExpanded ? (
            <ChevronUp className="w-5 h-5 text-gray-400" />
          ) : (
            <ChevronDown className="w-5 h-5 text-gray-400" />
          )}
          <span className="font-semibold text-gray-900">{category.name}</span>
          {category.is_informational && (
            <span className="px-2 py-0.5 text-xs bg-yellow-100 text-yellow-700 rounded-full">
              Informational
            </span>
          )}
        </div>
        <div className="flex items-center gap-4 text-sm text-gray-500">
          <span>{category.summary.quantity_sold} items</span>
          <span className="font-medium text-gray-900" title="Collected before booking fees">{formatCurrency(category.summary.grand_total)}</span>
        </div>
      </button>

      {isExpanded && (
        <div className="px-6 pb-4">
          {category.items.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="text-left py-3 px-2 font-medium text-gray-600">Item</th>
                    <th className="text-left py-3 px-2 font-medium text-gray-600">Category</th>
                    <th className="text-right py-3 px-2 font-medium text-gray-600">Qty</th>
                    <th className="text-right py-3 px-2 font-medium text-gray-600">Gross</th>
                    <th className="text-right py-3 px-2 font-medium text-gray-600">Discount</th>
                    <th className="text-right py-3 px-2 font-medium text-gray-600">Customer Fees</th>
                    <th className="text-right py-3 px-2 font-medium text-gray-600">Tax Charged</th>
                    <th className="text-right py-3 px-2 font-medium text-gray-600">Total Billed</th>
                    <th className="text-right py-3 px-2 font-medium text-gray-600">Collected (before booking fee)</th>
                    <th className="text-right py-3 px-2 font-medium text-gray-600">Open Balance</th>
                    <th className="text-right py-3 px-2 font-medium text-gray-600">Authorize Payment</th>
                    <th className="text-right py-3 px-2 font-medium text-gray-600">Gateway Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {labelGroups.map(group => (
                    <Fragment key={group.name}>
                    {showLabelGroups && (
                      <tr className="bg-gray-100/70">
                        <td colSpan={12} className="py-2 px-2 text-xs font-bold uppercase tracking-wider text-gray-500">
                          {group.name}
                        </td>
                      </tr>
                    )}
                    {group.items.map((item, index) => {
                      const compareItem = comparisonItemMap.get(item.name);
                      const change = compareItem ? calculateChange(item.grand_total, compareItem.grand_total) : null;
                      return (
                        <tr key={index} className="hover:bg-gray-50">
                          <td className="py-3 px-2 font-medium text-gray-900">{item.name}</td>
                          <td className="py-3 px-2 text-gray-600">{item.sub_category}</td>
                          <td className="py-3 px-2 text-right text-gray-900">{item.quantity_sold}</td>
                          <td className="py-3 px-2 text-right text-gray-900">{formatCurrency(item.gross_sales)}</td>
                          <td className="py-3 px-2 text-right text-red-600">-{formatCurrency(item.discount_amount)}</td>
                          <td className="py-3 px-2 text-right text-gray-900">{formatCurrency(item.fee_amount)}</td>
                          <td className="py-3 px-2 text-right text-gray-900">{formatCurrency(item.tax_amount)}</td>
                          <td className="py-3 px-2 text-right text-gray-900">{formatCurrency(item.total_billed)}</td>
                          <td className="py-3 px-2 text-right font-semibold text-gray-900">
                            <div>{formatCurrency(item.grand_total)}</div>
                            {compareItem && change && (
                              <div className="flex items-center justify-end gap-1 mt-0.5">
                                <span className="text-[10px] text-gray-400">vs {formatCurrency(compareItem.grand_total)}</span>
                                <span className={`text-[10px] font-medium px-1 py-px rounded ${
                                  change.direction === 'up' ? 'bg-green-100 text-green-700' : change.direction === 'down' ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'
                                }`}>
                                  {change.direction === 'up' ? '▲' : change.direction === 'down' ? '▼' : ''}{change.display}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className={`py-3 px-2 text-right font-semibold ${item.balance_due > 0 ? 'text-orange-600' : 'text-gray-400'}`}>{formatCurrency(item.balance_due)}</td>
                          <td className="py-3 px-2 text-right text-gray-900">{formatCurrency(item.collected_via_gateway)}</td>
                          <td className="py-3 px-2 text-right text-gray-900">{formatCurrency(item.collected_via_gateway_net)}</td>
                        </tr>
                      );
                    })}
                    {showLabelTotals && (
                      <tr className="bg-gray-50 font-medium text-gray-700">
                        <td className="py-2.5 px-2" colSpan={2}>{group.name} total</td>
                        <td className="py-2.5 px-2 text-right">{group.totals.quantity_sold}</td>
                        <td className="py-2.5 px-2 text-right">{formatCurrency(group.totals.gross_sales)}</td>
                        <td className="py-2.5 px-2 text-right text-red-600">-{formatCurrency(group.totals.discount_amount)}</td>
                        <td className="py-2.5 px-2 text-right">{formatCurrency(group.totals.fee_amount)}</td>
                        <td className="py-2.5 px-2 text-right">{formatCurrency(group.totals.tax_amount)}</td>
                        <td className="py-2.5 px-2 text-right">{formatCurrency(group.totals.total_billed)}</td>
                        <td className="py-2.5 px-2 text-right font-semibold">{formatCurrency(group.totals.grand_total)}</td>
                        <td className={`py-2.5 px-2 text-right font-semibold ${group.totals.balance_due > 0 ? 'text-orange-600' : 'text-gray-400'}`}>{formatCurrency(group.totals.balance_due)}</td>
                        <td className="py-2.5 px-2 text-right">{formatCurrency(group.totals.collected_via_gateway)}</td>
                        <td className="py-2.5 px-2 text-right">{formatCurrency(group.totals.collected_via_gateway_net)}</td>
                      </tr>
                    )}
                    </Fragment>
                  ))}
                  <tr className={`bg-${themeColor}-50 font-semibold`}>
                    <td className="py-3 px-2 text-gray-900" colSpan={2}>SUBTOTAL</td>
                    <td className="py-3 px-2 text-right text-gray-900">{category.summary.quantity_sold}</td>
                    <td className="py-3 px-2 text-right text-gray-900">{formatCurrency(category.summary.gross_sales)}</td>
                    <td className="py-3 px-2 text-right text-red-600">-{formatCurrency(category.summary.discount_amount)}</td>
                    <td className="py-3 px-2 text-right text-gray-900">{formatCurrency(category.summary.fee_amount)}</td>
                    <td className="py-3 px-2 text-right text-gray-900">{formatCurrency(category.summary.tax_amount)}</td>
                    <td className="py-3 px-2 text-right text-gray-900">{formatCurrency(category.summary.total_billed)}</td>
                    <td className={`py-3 px-2 text-right text-${themeColor}-700`}>
                      <div>{formatCurrency(category.summary.grand_total)}</div>
                      {comparisonCategory && (() => {
                        const subtotalChange = calculateChange(category.summary.grand_total, comparisonCategory.summary.grand_total);
                        return (
                          <div className="flex items-center justify-end gap-1 mt-0.5">
                            <span className="text-[10px] text-gray-400">vs {formatCurrency(comparisonCategory.summary.grand_total)}</span>
                            <span className={`text-[10px] font-medium px-1 py-px rounded ${
                              subtotalChange.direction === 'up' ? 'bg-green-100 text-green-700' : subtotalChange.direction === 'down' ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'
                            }`}>
                              {subtotalChange.direction === 'up' ? '▲' : subtotalChange.direction === 'down' ? '▼' : ''}{subtotalChange.display}
                            </span>
                          </div>
                        );
                      })()}
                    </td>
                    <td className={`py-3 px-2 text-right font-semibold ${category.summary.balance_due > 0 ? 'text-orange-600' : 'text-gray-400'}`}>{formatCurrency(category.summary.balance_due)}</td>
                    <td className="py-3 px-2 text-right text-gray-900">{formatCurrency(category.summary.collected_via_gateway)}</td>
                    <td className="py-3 px-2 text-right text-gray-900">{formatCurrency(category.summary.collected_via_gateway_net)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-center py-8 text-gray-500">
              No {category.name.toLowerCase()} for this date
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AccountingAnalytics;
