import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, ComponentType } from 'react';
import { safeHtml } from '../../../utils/safeHtml';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Download,
  Printer,
  Trash2,
  Plus,
  UserCheck,
  Undo2,
  ClipboardList,
  FileText,
  Settings as SettingsIcon,
  Users,
  X,
  ShieldCheck,
  BarChart3,
  Loader2,
  ChevronRight,
  Link2,
  Fingerprint,
  ListChecks,
  UserCog,
  Tablet,
  DoorOpen,
} from 'lucide-react';
import { useThemeColor } from '../../../hooks/useThemeColor';
import { useLocationScope } from '../../../contexts/LocationContext';
import { getStoredUser } from '../../../utils/storage';
import { escapeRoomGameLabel, formatDateLong, formatDateTimeET } from '../../../utils/timeFormat';
import { michiganTodayKey } from '../../../utils/dashboardTimeframe';
import { countLabel, participantsCoveredLabel, peopleOnForm } from '../../../utils/waiverCoverage';
import waiverService from '../../../services/waiverService';
import { digitsOnly } from '../../../utils/bookingSearch';
import { bookingDisplayName } from '../../../utils/customBooking';
import waiverCacheService from '../../../services/WaiverCacheService';
import bookingService from '../../../services/bookingService';
import type { Booking } from '../../../services/bookingService';
import attractionPurchaseService from '../../../services/AttractionPurchaseService';
import type { AttractionPurchase } from '../../../services/AttractionPurchaseService';
import eventPurchaseService from '../../../services/EventPurchaseService';
import type { EventPurchase } from '../../../types/event.types';
import type { Waiver, WaiverSearchFilters, WaiverSettings, WaiverTemplate, ActivityType, WaiverStatus, WaiverTimeframe, WaiverPeriodSummary } from '../../../types/waiver.types';
import Toast from '../../../components/ui/Toast';
import StandardButton from '../../../components/ui/StandardButton';
import KioskSessionModal from '../../../components/waiver/KioskSessionModal';
import EmailInput from '../../../components/ui/EmailInput';
import ActionMenu from '../../../components/ui/ActionMenu';
import WaiverPageTour from '../../../components/waiver/tour/WaiverPageTour';
import { WAIVER_RECORDS_STEPS } from '../../../components/waiver/tour/tourSteps';
import {
  AdminDataTable,
  AdminTableToolbar,
  exportTableCsv,
  useAdminTable,
} from '../../../components/admin/table';
import type { AdminColumn, AdminFilterDef } from '../../../components/admin/table';

const sourceLabels: Record<string, string> = {
  checkout: 'Checkout',
  confirmation_email: 'Email link',
  sms_link: 'SMS link',
  kiosk: 'Kiosk',
  staff_sent: 'Staff sent',
  bulk_invite: 'Group invite',
};

const marketingLabels: Record<string, string> = {
  opted_in: 'Opted in',
  not_opted_in: 'Not opted in',
  withdrawn: 'Withdrawn',
};

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Exactly the company dashboard's options, so the two screens can be compared one to one. */
type WaiverScope = WaiverTimeframe;

const SCOPE_OPTIONS: Array<{ value: WaiverScope; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'last_24h', label: 'Last 24 Hours' },
  { value: 'last_7d', label: 'Last 7 Days' },
  { value: 'last_30d', label: 'Last 30 Days' },
  { value: 'all_time', label: 'All Time' },
  { value: 'custom', label: 'Custom Range' },
];

/**
 * Start on whatever period the dashboard is showing, read from the key the dashboard
 * writes, so the two screens line up without anyone setting them twice.
 */
const dashboardTimeframe = (): WaiverScope => {
  try {
    const user = getStoredUser();
    const key = user?.id ? `dashboard_timeframe_${user.id}` : 'dashboard_timeframe';
    const saved = localStorage.getItem(key);
    if (saved && SCOPE_OPTIONS.some((option) => option.value === saved)) {
      return saved as WaiverScope;
    }
  } catch {
    /* fall through */
  }
  return 'today';
};

const adultName = (w: Waiver) => [w.adult_first_name, w.adult_last_name].filter(Boolean).join(' ');
const minorNames = (w: Waiver) => (w.minors || []).map((m) => [m.first_name, m.last_name].filter(Boolean).join(' ')).join(', ');
const linkedLabel = (w: Waiver) => {
  const game = w.escape_room_session ? `Escape room: ${escapeRoomGameLabel(w.escape_room_session)}` : '';
  if (w.booking) return [`Booking ${w.booking.reference_number || `#${w.booking.id}`}`, game].filter(Boolean).join(' · ');
  if (game) return game;
  if (w.attraction_purchase) return `Attraction AP-${w.attraction_purchase.id}`;
  if (w.event) return `Event ${w.event.name}`;
  return '';
};

const WaiversSearch = () => {
  const navigate = useNavigate();
  const { themeColor, fullColor } = useThemeColor();
  const { effectiveLocationId } = useLocationScope();
  const currentUser = getStoredUser();
  const isAdmin = currentUser?.role === 'company_admin';
  const isManager = currentUser?.role === 'location_manager';
  const isAttendant = currentUser?.role === 'attendant';

  const [waivers, setWaivers] = useState<Waiver[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [settings, setSettings] = useState<WaiverSettings | null>(null);

  const [scopeStatus, setScopeStatus] = useState<string>('');
  const [scopeTimeframe, setScopeTimeframe] = useState<WaiverScope>(dashboardTimeframe);
  const [periodSummary, setPeriodSummary] = useState<WaiverPeriodSummary | null>(null);
  const summaryRequest = useRef(0);
  const listRequest = useRef(0);
  const listInFlight = useRef(false);
  const shownScope = useRef<string | null>(null);
  const freshDay = useRef<string | null>(null);
  const [freshScope, setFreshScope] = useState<string | null>(null);
  const [customFrom, setCustomFrom] = useState<string>(todayStr());
  const [customTo, setCustomTo] = useState<string>(todayStr());
  const currentScope = [scopeTimeframe, customFrom, customTo, scopeStatus, effectiveLocationId ?? ''].join('|');

  const [autoRefresh, setAutoRefresh] = useState(false);
  const refreshTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const [detail, setDetail] = useState<{ waiver: Waiver; rendered_body: string } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showAssign, setShowAssign] = useState(false);

  // Kiosk launcher. Templates are fetched on click, not on mount — this page makes exactly two
  // calls today and the desk should not pay for a list it may never open.
  const [showKiosk, setShowKiosk] = useState(false);
  const [kioskTemplates, setKioskTemplates] = useState<WaiverTemplate[]>([]);
  const [kioskLoading, setKioskLoading] = useState(false);

  const openKiosk = async () => {
    if (kioskTemplates.length > 0) { setShowKiosk(true); return; }
    setKioskLoading(true);
    try {
      const res = await waiverService.listTemplates({ per_page: 100 });
      const all = res.success ? ((res.data.waiver_templates as WaiverTemplate[]) || []) : [];
      const list = all.filter((t) => t.kind !== 'escape_room');
      if (list.length === 0) {
        setToast({
          message: all.length > 0
            ? 'Escape-room waivers are signed from Photos › Escape Rooms › Guest check-in. Create a standard waiver to use this kiosk.'
            : 'No waiver templates exist yet — create one first.',
          type: all.length > 0 ? 'info' : 'error',
        });
        return;
      }
      setKioskTemplates(list);
      setShowKiosk(true);
    } catch {
      setToast({ message: 'Could not load waiver templates.', type: 'error' });
    } finally {
      setKioskLoading(false);
    }
  };
  const [deleteTarget, setDeleteTarget] = useState<Waiver | null>(null);

  const refreshSeconds = settings?.search_auto_refresh_seconds || 30;

  const load = useCallback(async (force = false) => {
    const listCall = ++listRequest.current;
    const requestDay = michiganTodayKey();
    listInFlight.current = true;
    try {
      // A forced read is a refresh of rows already on screen — auto-refresh fires every 30s, and
      // dropping the table into a spinner that often is the exact stutter this screen was slow for.
      if (!force) setLoading(true);
      const base: WaiverSearchFilters = { per_page: 200 };

      if (scopeTimeframe === 'all_time') {
        base.all = 1;
      } else if (scopeTimeframe === 'custom') {
        base.timeframe = 'custom';
        if (customFrom) base.start_date = customFrom;
        if (customTo) base.end_date = customTo;
      } else {
        base.timeframe = scopeTimeframe;
      }

      if (scopeStatus) base.status = scopeStatus as WaiverStatus | 'all';
      if (effectiveLocationId) base.location_id = effectiveLocationId;

      // Dashboard-shaped figures for the same period, fetched separately because they must
      // ignore the status filter above — that filter is exactly why the two screens looked
      // like they disagreed. Sequence-guarded: on a reconciliation screen, a slow reply
      // landing after a newer one would show figures for a period nobody is looking at.
      const request = ++summaryRequest.current;
      waiverService
        .periodSummary(base)
        .then((res) => {
          if (request === summaryRequest.current) setPeriodSummary(res.success ? res.data : null);
        })
        .catch(() => {
          if (request === summaryRequest.current) setPeriodSummary(null);
        });

      // Paint from cache first. The full list is walked page by page, so a cold fetch on a busy
      // period is several sequential round-trips — the desk should not watch a spinner for that
      // when yesterday's rows are already on disk and only the tail has changed.
      if (!force) {
        const cached = await waiverCacheService.getCachedWaivers(base);
        if (listCall !== listRequest.current) return;
        if (cached && cached.length > 0) {
          setWaivers(cached);
          shownScope.current = currentScope;
          setLoading(false);
        }
      }

      const fresh = await waiverCacheService.forceRefresh(base);
      if (listCall !== listRequest.current) return;
      setWaivers(fresh);
      shownScope.current = currentScope;
      freshDay.current = requestDay;
      setFreshScope(currentScope);
    } catch {
      if (listCall === listRequest.current) {
        setToast({ message: 'Failed to load waivers', type: 'error' });
        if (shownScope.current !== currentScope) {
          setWaivers([]);
          shownScope.current = currentScope;
        }
      }
    } finally {
      if (listCall === listRequest.current) {
        setLoading(false);
        listInFlight.current = false;
      }
    }
  }, [scopeStatus, scopeTimeframe, customFrom, customTo, effectiveLocationId, currentScope]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    waiverService.getSettings().then((r) => r.success && setSettings(r.data)).catch(() => {});
  }, []);

  useEffect(() => {
    if (autoRefresh && refreshSeconds > 0) {
      refreshTimer.current = setInterval(() => {
        if (!listInFlight.current) load(true);
      }, refreshSeconds * 1000);
    }
    return () => {
      if (refreshTimer.current) clearInterval(refreshTimer.current);
    };
  }, [autoRefresh, refreshSeconds, load]);

  const templateOptions = useMemo(() => {
    const map = new Map<string, string>();
    waivers.forEach((w) => { if (w.template?.title) map.set(w.template.title, w.template.title); });
    return [...map.keys()].sort().map((t) => ({ value: t, label: t }));
  }, [waivers]);

  const locationOptions = useMemo(() => {
    const map = new Map<string, string>();
    waivers.forEach((w) => { if (w.location?.name) map.set(w.location.name, w.location.name); });
    return [...map.keys()].sort().map((l) => ({ value: l, label: l }));
  }, [waivers]);

  const columns: AdminColumn<Waiver>[] = [
    {
      key: 'id',
      label: 'ID',
      group: 'Identifiers',
      sortable: true,
      sortValue: (w) => w.id,
      exportValue: (w) => w.id,
      defaultVisible: false,
      render: (w) => <span className="text-sm text-gray-500">#{w.id}</span>,
    },
    {
      key: 'name',
      label: 'Name',
      group: 'Customer',
      sortable: true,
      sortValue: (w) => `${w.adult_last_name || ''} ${w.adult_first_name || ''}`.trim().toLowerCase(),
      exportValue: (w) => adultName(w) || '',
      render: (w) => (
        <div>
          <span className="text-sm font-medium text-gray-900">{adultName(w) || '—'}</span>
          <div className="text-xs text-gray-400">{w.adult_email || w.adult_phone || ''}</div>
        </div>
      ),
    },
    {
      key: 'phone',
      label: 'Phone',
      group: 'Customer',
      sortable: true,
      sortValue: (w) => w.adult_phone || '',
      exportValue: (w) => w.adult_phone || '',
      render: (w) => <span className="text-sm text-gray-600">{w.adult_phone || '—'}</span>,
    },
    {
      key: 'linked',
      label: 'Linked to',
      group: 'Details',
      sortable: true,
      sortValue: (w) => linkedLabel(w).toLowerCase(),
      exportValue: (w) => linkedLabel(w),
      defaultVisible: false,
      render: (w) => (
        w.booking ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-full">
            <Link2 className="w-3 h-3" />{w.booking.reference_number || `#${w.booking.id}`}
          </span>
        ) : w.attraction_purchase ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-violet-700 bg-violet-50 border border-violet-100 px-2 py-0.5 rounded-full">
            <Link2 className="w-3 h-3" />AP-{w.attraction_purchase.id}
          </span>
        ) : w.event ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 bg-amber-50 border border-amber-100 px-2 py-0.5 rounded-full">
            <Link2 className="w-3 h-3" />{w.event.name}
          </span>
        ) : (
          <span className="text-xs text-gray-400">—</span>
        )
      ),
    },
    {
      key: 'minors',
      label: 'Minors',
      group: 'Details',
      sortable: true,
      sortValue: (w) => w.minors?.length || 0,
      exportValue: (w) => w.minors?.length || 0,
      render: (w) => <span className="text-sm text-gray-600">{w.minors?.length || 0}</span>,
    },
    {
      key: 'date',
      label: 'Visit date',
      group: 'Dates',
      sortable: true,
      sortValue: (w) => w.selected_date || '',
      exportValue: (w) => w.selected_date || '',
      render: (w) => (
        <span className="text-sm text-gray-600" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {w.selected_date ? formatDateLong(w.selected_date) : <span className="text-gray-400 italic">not recorded</span>}
        </span>
      ),
    },
    {
      key: 'template',
      label: 'Template',
      group: 'Details',
      sortable: true,
      sortValue: (w) => w.template?.title || '',
      exportValue: (w) => w.template?.title || '',
      defaultVisible: false,
      render: (w) => <span className="text-sm text-gray-600">{w.template?.title || '—'}</span>,
    },
    {
      key: 'location',
      label: 'Location',
      group: 'Details',
      sortable: true,
      sortValue: (w) => w.location?.name || '',
      exportValue: (w) => w.location?.name || '',
      defaultVisible: false,
      render: (w) => <span className="text-sm text-gray-600">{w.location?.name || '—'}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      group: 'Status',
      sortable: true,
      sortValue: (w) => w.status || '',
      exportValue: (w) => w.status || '',
      defaultVisible: false,
      render: (w) => <span className="text-xs text-gray-600 capitalize">{w.status}</span>,
    },
    {
      key: 'source',
      label: 'Source',
      group: 'Details',
      sortable: true,
      sortValue: (w) => sourceLabels[w.source] || w.source || '',
      exportValue: (w) => sourceLabels[w.source] || w.source || '',
      defaultVisible: false,
      render: (w) => <span className="text-xs text-gray-500">{sourceLabels[w.source] || w.source}</span>,
    },
    {
      key: 'marketing',
      label: 'Marketing',
      group: 'Consent',
      sortable: true,
      sortValue: (w) => w.marketing_consent_status || '',
      exportValue: (w) => marketingLabels[w.marketing_consent_status] || w.marketing_consent_status || '',
      defaultVisible: false,
      render: (w) => (
        w.marketing_consent_status === 'opted_in' ? (
          <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-100">Opted in</span>
        ) : (
          <span className="text-xs text-gray-400">—</span>
        )
      ),
    },
    {
      key: 'submitted',
      label: 'Signed',
      group: 'Dates',
      sortable: true,
      sortValue: (w) => (w.submitted_at ? new Date(w.submitted_at).getTime() : 0),
      exportValue: (w) => (w.submitted_at ? new Date(w.submitted_at).toLocaleString() : ''),
      render: (w) => <span className="text-sm text-gray-500">{formatDateTimeET(w.submitted_at)}</span>,
    },
    {
      key: 'check_in',
      label: 'Check-In',
      group: 'Status',
      sortable: true,
      sortValue: (w) => (w.checked_in_at ? 1 : 0),
      exportValue: (w) => (w.checked_in_at ? 'Checked in' : 'Not checked in'),
      render: (w) => (
        w.checked_in_at ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-100">
            <UserCheck className="w-3 h-3" />Checked In
          </span>
        ) : (
          <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-gray-50 text-gray-500 border border-gray-200">Not Checked In</span>
        )
      ),
    },
  ];

  const filterDefs: AdminFilterDef<Waiver>[] = useMemo(() => [
    {
      type: 'select',
      key: 'check_in',
      label: 'Check-In',
      allLabel: 'Any check-in status',
      options: [
        { value: 'checked_in', label: 'Checked in' },
        { value: 'not_checked_in', label: 'Not checked in' },
      ],
      predicate: (w, value) => (value === 'checked_in' ? !!w.checked_in_at : !w.checked_in_at),
    },
    {
      type: 'select',
      key: 'source',
      label: 'Source',
      allLabel: 'Any source',
      options: Object.entries(sourceLabels).map(([value, label]) => ({ value, label })),
      predicate: (w, value) => w.source === value,
    },
    {
      type: 'select',
      key: 'marketing',
      label: 'Marketing Consent',
      allLabel: 'Any marketing consent',
      options: [
        { value: 'opted_in', label: 'Opted in' },
        { value: 'not_opted_in', label: 'Not opted in' },
        { value: 'withdrawn', label: 'Withdrawn' },
      ],
      predicate: (w, value) => w.marketing_consent_status === value,
    },
    {
      type: 'select',
      key: 'template',
      label: 'Template',
      allLabel: 'Any template',
      options: templateOptions,
      predicate: (w, value) => (w.template?.title || '') === value,
    },
    {
      type: 'select',
      key: 'location',
      label: 'Location',
      allLabel: 'Any location',
      options: locationOptions,
      predicate: (w, value) => (w.location?.name || '') === value,
    },
    {
      type: 'daterange',
      key: 'submitted',
      label: 'Signed date',
      getDate: (w) => w.submitted_at,
    },
  ], [templateOptions, locationOptions]);

  const table = useAdminTable<Waiver>({
    data: waivers,
    columns,
    getRowId: (w) => String(w.id),
    storageKey: 'waivers_search_v3',
    columnsVersion: 'visit-date-visible-2026-08',
    filterDefs,
    searchFields: (w) => [
      w.id,
      w.reference_number,
      adultName(w),
      w.adult_email,
      w.adult_phone,
      digitsOnly(w.adult_phone ?? ''),
      minorNames(w),
      w.template?.title,
      w.location?.name,
      sourceLabels[w.source] || w.source,
      w.status,
      w.booking?.reference_number,
      w.event?.name,
      linkedLabel(w),
    ],
    defaultSort: (a, b) => (b.submitted_at ? new Date(b.submitted_at).getTime() : 0) - (a.submitted_at ? new Date(a.submitted_at).getTime() : 0),
    itemsPerPage: 25,
  });

  const openDetail = async (w: Waiver) => {
    setDetailLoading(true);
    try {
      const res = await waiverService.get(w.id);
      if (res.success) setDetail(res.data);
    } catch {
      setToast({ message: 'Failed to load waiver', type: 'error' });
    } finally {
      setDetailLoading(false);
    }
  };

  const handlePrint = async (w: Waiver) => {
    try {
      const blob = await waiverService.print(w.id);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      setToast({ message: 'Print failed — you may not have permission.', type: 'error' });
    }
  };

  const handleExport = () => {
    if (loading || freshScope !== currentScope) {
      setToast({ message: 'The list for this period has not finished loading. Wait a moment or press refresh, then export again.', type: 'info' });
      return;
    }
    if (scopeTimeframe !== 'all_time' && scopeTimeframe !== 'custom' && freshDay.current !== michiganTodayKey()) {
      setToast({ message: 'This list was loaded on an earlier day. Loading today’s list now — export again when it finishes.', type: 'info' });
      setFreshScope(null);
      void load();
      return;
    }
    if (!table.filteredRows.length) {
      setToast({ message: 'Nothing to export for this filter.', type: 'info' });
      return;
    }
    exportTableCsv({
      filename: `waivers-${scopeLabel}-${michiganTodayKey()}.csv`,
      columns,
      rows: table.filteredRows,
      extraColumns: [
        { label: 'Email', value: (w) => w.adult_email || '' },
        { label: 'Adult DOB', value: (w) => w.adult_dob || '' },
        { label: 'Relationship', value: (w) => w.relationship || '' },
        { label: 'Typed Legal Name', value: (w) => w.typed_legal_name || '' },
        { label: 'Agreement Accepted', value: (w) => (w.agreement_accepted ? 'Yes' : 'No') },
        { label: 'Electronic Consent', value: (w) => (w.electronic_consent_accepted ? 'Yes' : 'No') },
        { label: 'Photo/Video Consent', value: (w) => (w.photo_video_consent ? 'Yes' : 'No') },
        { label: 'Minor Names', value: (w) => minorNames(w) },
        { label: 'Minor Details', value: (w) => (w.minors || []).map((m) => `${[m.first_name, m.last_name].filter(Boolean).join(' ')}${m.date_of_birth ? ` (DOB ${m.date_of_birth})` : ''}${m.relationship ? ` [${m.relationship}]` : ''}`).join('; ') },
      ],
    });
  };

  const handleCheckIn = async (w: Waiver) => {
    try {
      await waiverService.checkIn(w.id);
      setToast({ message: `${adultName(w) || 'Waiver'} checked in`, type: 'success' });
      await waiverCacheService.clearCache();
      load();
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setToast({ message: e.response?.data?.message || 'Failed to check in waiver', type: 'error' });
    }
  };

  const handleUndoCheckIn = async (w: Waiver) => {
    try {
      await waiverService.undoCheckIn(w.id);
      setToast({ message: 'Check-in undone', type: 'info' });
      await waiverCacheService.clearCache();
      load();
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setToast({ message: e.response?.data?.message || 'Failed to undo check-in', type: 'error' });
    }
  };

  const confirmDelete = async (reason: string) => {
    if (!deleteTarget) return;
    try {
      await waiverService.remove(deleteTarget.id, reason);
      setToast({ message: 'Waiver deleted', type: 'success' });
      setDeleteTarget(null);
      await waiverCacheService.clearCache();
      load();
    } catch {
      setToast({ message: 'Failed to delete waiver', type: 'error' });
    }
  };

  // Counted from what is on screen. The page loads one status at a time, so the line names
  // that status rather than printing a completed/pending split that would always read zero
  // for whichever status was not requested.
  const visibleCounts = useMemo(() => {
    const rows = table.filteredRows;
    const statuses = new Set<string>();
    let checkedIn = 0;
    let minors = 0;
    let participants = 0;
    rows.forEach((w) => {
      statuses.add(w.status);
      if (w.checked_in_at) checkedIn += 1;
      minors += w.minors?.length ?? 0;
      participants += peopleOnForm(w);
    });
    const onlyStatus = statuses.size === 1 ? [...statuses][0] : null;
    return {
      total: rows.length,
      onlyStatus,
      checkedIn,
      minors,
      participants,
      hidden: waivers.length - rows.length,
    };
  }, [table.filteredRows, waivers.length]);

  const scopeLabel = scopeTimeframe === 'all_time'
    ? 'all'
    : scopeTimeframe === 'custom'
      ? `${customFrom}_to_${customTo}`
      : scopeTimeframe;

  const clearScope = () => {
    setScopeStatus('');
    setScopeTimeframe('today');
    setCustomFrom(todayStr());
    setCustomTo(todayStr());
    table.setSearchInput('');
    table.clearFilters();
    table.setPage(1);
  };

  return (
    <div className="min-h-screen px-6 py-8">
      <WaiverPageTour steps={WAIVER_RECORDS_STEPS} storageKey="tour_waiver_records" />
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-3">
        <div data-tour="waivers-heading">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Waivers</h1>
          <p className="text-gray-600 mt-1">Look up signed waivers, assign new ones, and manage records.</p>
        </div>
        <div className="mt-4 sm:mt-0 flex items-center gap-2">
          <span data-tour="waivers-manage-menu">
          <ActionMenu
            label="Manage"
            items={[
              { label: 'Templates', icon: FileText, onClick: () => navigate('/waivers/templates'), hidden: !(isAdmin || isManager) },
              { label: 'Group Invites', icon: Users, onClick: () => navigate('/waivers/bulk'), hidden: !(isAdmin || isManager) },
              { label: 'Returning Customers', icon: UserCog, onClick: () => navigate('/waivers/profiles'), hidden: !(isAdmin || isManager) },
              { label: 'Reports', icon: BarChart3, onClick: () => navigate('/waivers/reports') },
              { label: 'Deletion Log', icon: ClipboardList, onClick: () => navigate('/waivers/deletion-log'), hidden: !(isAdmin || isManager), dividerBefore: true },
              { label: 'Settings', icon: SettingsIcon, onClick: () => navigate('/waivers/settings'), hidden: !isAdmin },
            ]}
          />
          </span>
          <span data-tour="waivers-kiosk-btn">
          <StandardButton
            variant="secondary"
            size="md"
            icon={kioskLoading ? Loader2 : Tablet}
            disabled={kioskLoading}
            onClick={openKiosk}
          >
            {kioskLoading ? 'Loading…' : 'Launch Kiosk'}
          </StandardButton>
          </span>
          {!isAttendant && (
          <span data-tour="waivers-assign-btn">
          <StandardButton variant="primary" size="md" icon={Plus} onClick={() => setShowAssign(true)}>Assign Waiver</StandardButton>
          </span>
          )}
        </div>
      </div>

      <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 mb-4">
        <div className="flex flex-wrap items-center gap-3" data-tour="waivers-date-controls">
          <label htmlFor="waiver-timeframe" className="text-sm font-medium text-gray-700">
            Visit period
          </label>
          <select
            id="waiver-timeframe"
            value={scopeTimeframe}
            onChange={(e) => { setScopeTimeframe(e.target.value as WaiverScope); table.setPage(1); }}
            className={`border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-${themeColor}-600`}
            title="Matches the period options on the company dashboard, so both counts can be compared"
          >
            {SCOPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>

          {scopeTimeframe === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={customFrom}
                max={customTo || undefined}
                onChange={(e) => { setCustomFrom(e.target.value); table.setPage(1); }}
                className={`border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-${themeColor}-600`}
                aria-label="Period start"
              />
              <span className="text-sm text-gray-400">to</span>
              <input
                type="date"
                value={customTo}
                min={customFrom || undefined}
                onChange={(e) => { setCustomTo(e.target.value); table.setPage(1); }}
                className={`border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-${themeColor}-600`}
                aria-label="Period end"
              />
            </div>
          )}
          <div>
            <select
              value={scopeStatus}
              onChange={(e) => { setScopeStatus(e.target.value); table.setPage(1); }}
              className={`border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-${themeColor}-600`}
              title="Waiver status scope"
            >
              <option value="">Completed (default)</option>
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="expired">Expired</option>
              <option value="replaced">Replaced</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
            <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} className={`h-4 w-4 text-${fullColor} rounded border-gray-300`} />
            Auto-refresh ({refreshSeconds}s)
          </label>
          <StandardButton variant="ghost" size="sm" onClick={clearScope}>Reset</StandardButton>
          <p
            className="sm:ml-auto min-w-0 truncate text-sm text-gray-600"
            aria-live="polite"
            title={
              visibleCounts.hidden > 0
                ? `${visibleCounts.hidden} more ${visibleCounts.hidden === 1 ? 'waiver is' : 'waivers are'} loaded but hidden by the search and filters`
                : undefined
            }
          >
            {loading ? (
              'Counting…'
            ) : (
              <>
                <span className="font-semibold text-gray-900">{visibleCounts.total}</span>
                {visibleCounts.onlyStatus ? ` ${visibleCounts.onlyStatus}` : ''} waiver
                {visibleCounts.total === 1 ? '' : 's'}
                {' · '}{participantsCoveredLabel(visibleCounts.participants)}
                {' · '}{countLabel(visibleCounts.checkedIn, 'form', 'forms')} checked in
                {' · '}{visibleCounts.minors} minor{visibleCounts.minors === 1 ? '' : 's'}
                {visibleCounts.hidden > 0 && <span className="text-gray-500">{` · ${visibleCounts.hidden} hidden`}</span>}
              </>
            )}
          </p>
        </div>

        {periodSummary && (
          <p className="mt-3 pt-3 border-t border-gray-100 text-sm text-gray-600" aria-live="polite">
            <span className="font-medium text-gray-700">This period, all statuses:</span>{' '}
            <span className="font-semibold text-gray-900 tabular-nums">{periodSummary.total}</span> total
            {' · '}
            <span className="font-semibold text-gray-900 tabular-nums">{periodSummary.completed}</span> waiver {periodSummary.completed === 1 ? 'form' : 'forms'} signed
            {' · '}
            <span className="font-semibold text-gray-900 tabular-nums">{periodSummary.people_covered}</span> {periodSummary.people_covered === 1 ? 'participant' : 'participants'} covered
            {' · '}
            <span className="font-semibold text-gray-900 tabular-nums">{periodSummary.pending}</span> pending
            {' · '}
            <span className="font-semibold text-gray-900 tabular-nums">{periodSummary.checked_in}</span> {periodSummary.checked_in === 1 ? 'form' : 'forms'} checked in
            {' · '}
            <span className="font-semibold text-gray-900 tabular-nums">{periodSummary.minors_covered}</span> minors
            {(periodSummary.minor_age_brackets?.length ?? 0) > 0 && (
              <span className="block text-xs text-gray-500 mt-1" data-tour="minor-age-breakdown">
                Minors by age (at signing): {periodSummary.minor_age_brackets!.map((b) => `${b.bracket}: ${b.count}`).join(' · ')}
              </span>
            )}
            <span className="block text-xs text-gray-400 mt-1">
              Counted the same way the company dashboard counts, for the same period and location —
              so <span className="font-medium">total</span> should equal the dashboard's waiver card.
            </span>
          </p>
        )}
      </div>

      <div data-tour="waivers-filter-btns">
        <AdminTableToolbar
          table={table}
          searchPlaceholder="Search waivers by name, email, phone, minor, reference…"
          onRefresh={() => load(true)}
          filterPanelExtra={scopeTimeframe !== 'all_time' ? (
            <p className="text-xs text-gray-500 self-end" data-testid="signed-date-scope-note">
              Signed date only searches the visit period chosen above. To search every signed date, set Visit period to All Time.
            </p>
          ) : undefined}
          actions={
            <StandardButton variant="secondary" size="sm" icon={Download} onClick={handleExport}>Export</StandardButton>
          }
        />
      </div>

      <div data-tour="waivers-table">
        <AdminDataTable
          table={table}
          loading={loading}
          itemLabel="waivers"
          onRowClick={openDetail}
          emptyState={
            <div className="flex flex-col items-center">
              <ShieldCheck className="w-10 h-10 text-gray-300 mb-3" />
              <p className="text-gray-500">No waivers found for this filter.</p>
            </div>
          }
          renderActions={(w) => (
            <div data-tour="waivers-row-actions" className="flex items-center justify-end gap-1">
              {w.status === 'completed' && !w.checked_in_at && (
                <button onClick={() => handleCheckIn(w)} className="px-2 py-1 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-100 hover:bg-emerald-100 rounded-lg transition-colors" title="Check in">
                  <UserCheck className="w-3.5 h-3.5" />Check In
                </button>
              )}
              {!isAttendant && (
                <button onClick={() => handlePrint(w)} className={`p-2 text-gray-400 hover:text-${themeColor}-600 hover:bg-${themeColor}-50 rounded-lg transition-colors`} title="Print"><Printer className="w-4 h-4" /></button>
              )}
              {isAdmin && (
                <button onClick={() => setDeleteTarget(w)} className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors" title="Delete"><Trash2 className="w-4 h-4" /></button>
              )}
            </div>
          )}
        />
      </div>

      {detailLoading && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
          <div className={`animate-spin rounded-full h-10 w-10 border-b-2 border-${fullColor}`} />
        </div>
      )}

      {detail && (
        <WaiverDetailModal
          data={detail}
          onClose={() => setDetail(null)}
          onCheckIn={async (w) => { await handleCheckIn(w); openDetail(w); }}
          onUndoCheckIn={async (w) => { await handleUndoCheckIn(w); openDetail(w); }}
          canPrint={!isAttendant}
        />
      )}
      {showKiosk && (
        <KioskSessionModal templates={kioskTemplates} staffReturn onClose={() => setShowKiosk(false)} />
      )}
      {showAssign && <AssignWaiverModal onClose={() => setShowAssign(false)} onSaved={() => { setShowAssign(false); waiverCacheService.clearCache().then(() => load()); setToast({ message: 'Waiver assigned & link sent', type: 'success' }); }} themeColor={themeColor} />}
      {deleteTarget && <DeleteWaiverModal waiver={deleteTarget} onCancel={() => setDeleteTarget(null)} onConfirm={confirmDelete} />}

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
};

/* ---------- Detail modal ---------- */
const consentPill = (ok: boolean, yes = 'Yes', no = 'No') => (
  <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold ${ok ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{ok ? yes : no}</span>
);

const DetailField = ({ label, value }: { label: string; value: ReactNode }) => (
  <div>
    <div className="text-xs text-gray-400 uppercase tracking-wide">{label}</div>
    <div className="text-sm text-gray-900 font-medium mt-0.5 break-words">{value ?? '—'}</div>
  </div>
);

const DetailSection = ({ icon: Icon, title, children }: { icon: ComponentType<{ className?: string }>; title: string; children: ReactNode }) => (
  <div>
    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2 pb-1.5 border-b border-gray-100">
      <Icon className="w-3.5 h-3.5" /> {title}
    </h3>
    {children}
  </div>
);

const WaiverDetailModal = ({ data, onClose, onCheckIn, onUndoCheckIn, canPrint = true }: {
  data: { waiver: Waiver; rendered_body: string };
  onClose: () => void;
  onCheckIn: (w: Waiver) => Promise<void>;
  onUndoCheckIn: (w: Waiver) => Promise<void>;
  canPrint?: boolean;
}) => {
  const w = data.waiver;
  const navigate = useNavigate();
  const game = w.escape_room_session;
  const [checkInBusy, setCheckInBusy] = useState(false);
  const runCheckInAction = async (action: (w: Waiver) => Promise<void>) => {
    setCheckInBusy(true);
    try {
      await action(w);
    } finally {
      setCheckInBusy(false);
    }
  };
  const fullName = [w.adult_first_name, w.adult_last_name].filter(Boolean).join(' ') || 'Waiver';
  const linked = linkedLabel(w);
  const statusStyle: Record<string, string> = {
    completed: 'bg-green-100 text-green-700',
    pending: 'bg-amber-100 text-amber-700',
    expired: 'bg-red-100 text-red-700',
    voided: 'bg-gray-200 text-gray-600',
  };
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-gray-100 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-gray-900 truncate">{fullName}</h2>
              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${statusStyle[w.status] || 'bg-gray-100 text-gray-600'}`}>{w.status.charAt(0).toUpperCase() + w.status.slice(1)}</span>
              {w.checked_in_at ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700"><UserCheck className="w-3 h-3" />Checked In</span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-500">Not Checked In</span>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-0.5">{w.template?.title || 'Liability Waiver'} · Waiver #{w.id}</p>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:bg-gray-100 rounded-lg shrink-0"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-6 overflow-y-auto space-y-6">
          <DetailSection icon={Users} title="Participant / Guardian">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <DetailField label="Full name" value={fullName} />
              <DetailField label="Date of birth" value={formatDateLong(w.adult_dob)} />
              <DetailField label="Email" value={w.adult_email} />
              <DetailField label="Phone" value={w.adult_phone} />
            </div>
          </DetailSection>

          <DetailSection icon={Link2} title="Visit details">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <DetailField label="Location" value={w.location?.name} />
              <DetailField label="Visit date" value={formatDateLong(w.selected_date)} />
              <DetailField label="Linked to" value={linked || 'Walk-in'} />
              <DetailField label="Source" value={sourceLabels[w.source] || w.source} />
              <DetailField label="Submitted" value={formatDateTimeET(w.submitted_at)} />
              <DetailField label="Checked in" value={w.checked_in_at ? formatDateTimeET(w.checked_in_at) : 'Not checked in'} />
            </div>
          </DetailSection>

          {w.minors && w.minors.length > 0 && (
            <DetailSection icon={Users} title={`Minor Participants (${w.minors.length})`}>
              <div className="border border-gray-100 rounded-lg divide-y divide-gray-50">
                {w.minors.map((m, i) => (
                  <div key={i} className="px-3 py-2 flex items-center justify-between text-sm gap-2">
                    <span className="text-gray-900 font-medium">{[m.first_name, m.last_name].filter(Boolean).join(' ')}</span>
                    <span className="text-gray-500 text-right">{[m.date_of_birth ? formatDateLong(m.date_of_birth) : null, m.relationship].filter(Boolean).join(' · ') || '—'}</span>
                  </div>
                ))}
              </div>
            </DetailSection>
          )}

          <DetailSection icon={FileText} title="Waiver Agreement">
            <div className="border border-gray-100 rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-gray-100 bg-gray-50/60 flex items-center justify-between">
                <span className="text-xs font-bold text-gray-900">{w.template?.title || 'Waiver Agreement'}</span>
                {w.version?.version != null && (
                  <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">v{w.version.version}</span>
                )}
              </div>
              <div
                className="px-4 py-3 h-64 overflow-y-auto text-sm text-gray-700 leading-relaxed whitespace-pre-wrap break-words"
                dangerouslySetInnerHTML={{ __html: safeHtml(data.rendered_body) }}
              />
            </div>
          </DetailSection>

          <DetailSection icon={ShieldCheck} title="Acknowledgment & Signature">
            <div className="bg-gray-50 border border-gray-100 rounded-lg p-4 space-y-2.5">
              <div className="flex items-center justify-between text-sm"><span className="text-gray-600">Agreement accepted</span>{consentPill(!!w.agreement_accepted)}</div>
              <div className="flex items-center justify-between text-sm"><span className="text-gray-600">Electronic consent</span>{consentPill(!!w.electronic_consent_accepted)}</div>
              {w.photo_video_consent !== null && w.photo_video_consent !== undefined && (
                <div className="flex items-center justify-between text-sm"><span className="text-gray-600">Photo / video release</span>{consentPill(!!w.photo_video_consent, 'Agreed', 'Declined')}</div>
              )}
              <div className="flex items-center justify-between text-sm"><span className="text-gray-600">Marketing consent</span><span className="text-gray-900 font-medium">{w.marketing_consent_status === 'opted_in' ? 'Opted in' : 'Not opted in'}</span></div>
              <div className="pt-2.5 mt-1 border-t border-gray-200">
                <div className="text-xs text-gray-400 uppercase tracking-wide">Signed electronically by</div>
                <div className="text-base font-semibold text-gray-900 mt-0.5" style={{ fontFamily: 'Georgia, serif' }}>{w.typed_legal_name || '—'}</div>
                {w.signature_image && (
                  <img src={w.signature_image} alt="Signature" className="mt-2 max-h-24 border border-gray-200 rounded-lg bg-white p-1" />
                )}
                <div className="text-xs text-gray-500 mt-0.5">{formatDateTimeET(w.submitted_at)}</div>
              </div>
            </div>
          </DetailSection>

          <DetailSection icon={Fingerprint} title="Capture & Verification">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <DetailField label="IP address" value={w.ip_address} />
              <DetailField label="Read time" value={w.read_seconds != null ? `${Math.floor(w.read_seconds / 60)}m ${w.read_seconds % 60}s` : undefined} />
              <DetailField label="Browser" value={w.browser} />
              <DetailField label="Operating system" value={w.operating_system} />
              <DetailField label="Device ID" value={w.device_id} />
              <DetailField label="Channel" value={w.device} />
              {w.gps_latitude != null && w.gps_longitude != null && (
                <DetailField label="GPS location" value={`${w.gps_latitude}, ${w.gps_longitude}`} />
              )}
              {w.pdf_hash && <DetailField label="PDF SHA-256" value={w.pdf_hash} />}
            </div>
          </DetailSection>

          {w.audit_events && w.audit_events.length > 0 && (
            <DetailSection icon={ListChecks} title={`Audit Trail (${w.audit_events.length})`}>
              <div className="border border-gray-100 rounded-lg divide-y divide-gray-50">
                {w.audit_events.map((ev) => (
                  <div key={ev.id} className="px-3 py-2 flex items-center justify-between text-sm gap-2">
                    <span className="text-gray-900 font-medium">{ev.event.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())}</span>
                    <span className="text-gray-500 text-right text-xs">{ev.occurred_at ? formatDateTimeET(ev.occurred_at) : '—'}</span>
                  </div>
                ))}
              </div>
            </DetailSection>
          )}
        </div>
        <div className="px-6 py-4 border-t border-gray-100 flex flex-wrap justify-end gap-2">
          {game && (
            <StandardButton variant="secondary" icon={DoorOpen} onClick={() => navigate(`/photos/escape-rooms?date=${String(game.session_date).split('T')[0]}&session=${game.id}`)}>Open game</StandardButton>
          )}
          {w.checked_in_at && (
            <StandardButton variant="secondary" icon={Undo2} disabled={checkInBusy} onClick={() => runCheckInAction(onUndoCheckIn)}>Undo Check-In</StandardButton>
          )}
          <StandardButton variant="secondary" onClick={onClose}>Close</StandardButton>
          {canPrint && (
            <StandardButton variant="secondary" icon={Printer} onClick={async () => { try { const blob = await waiverService.print(w.id); const url = URL.createObjectURL(blob); window.open(url, '_blank'); } catch { /* noop */ } }}>Print</StandardButton>
          )}
          {w.status === 'completed' && !w.checked_in_at && (
            <StandardButton variant="primary" icon={UserCheck} disabled={checkInBusy} onClick={() => runCheckInAction(onCheckIn)}>Check In</StandardButton>
          )}
        </div>
      </div>
    </div>
  );
};

/* ---------- Assign modal ---------- */
type LinkType = 'booking' | 'attraction_purchase' | 'event_purchase';
type LinkResult =
  | { kind: 'booking'; data: Booking }
  | { kind: 'attraction_purchase'; data: AttractionPurchase }
  | { kind: 'event_purchase'; data: EventPurchase };

const LINK_TABS: Array<{ type: LinkType; label: string; pill: string }> = [
  { type: 'booking', label: 'Booking', pill: 'bg-blue-100 text-blue-700' },
  { type: 'attraction_purchase', label: 'Attraction', pill: 'bg-violet-100 text-violet-700' },
  { type: 'event_purchase', label: 'Event', pill: 'bg-amber-100 text-amber-700' },
];

interface ActivityOption { key: string; type: ActivityType; id: number; name: string }

const AssignWaiverModal = ({ onClose, onSaved, themeColor }: { onClose: () => void; onSaved: () => void; themeColor: string }) => {
  const [templates, setTemplates] = useState<WaiverTemplate[]>([]);
  const [form, setForm] = useState({ waiver_template_id: 0, selected_date: todayStr(), adult_email: '', adult_phone: '' });
  const [activityOptions, setActivityOptions] = useState<ActivityOption[]>([]);
  const [activityKey, setActivityKey] = useState('');
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [linkTab, setLinkTab] = useState<LinkType>('booking');
  const [linkQuery, setLinkQuery] = useState('');
  const [linkResults, setLinkResults] = useState<LinkResult[]>([]);
  const [linkSearching, setLinkSearching] = useState(false);
  const [selected, setSelected] = useState<LinkResult | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    waiverService.listTemplates({ status: 'active', per_page: 100 }).then((r) => {
      if (r.success) setTemplates(((r.data.waiver_templates as WaiverTemplate[]) || []).filter((t) => t.kind !== 'escape_room'));
    }).catch(() => {});
  }, []);

  useEffect(() => {
    setActivityKey('');
    setActivityOptions([]);
    const tpl = templates.find((t) => t.id === form.waiver_template_id);
    if (!tpl) return;
    const want: Record<ActivityType, number[]> = {
      package: tpl.assigned_package_ids ?? [],
      attraction: tpl.assigned_attraction_ids ?? [],
      event: tpl.assigned_event_ids ?? [],
      party_type: [],
    };
    const types = (['package', 'attraction', 'event'] as ActivityType[]).filter((t) => want[t].length > 0);
    if (types.length === 0) return;
    setLoadingActivities(true);
    Promise.all(types.map((t) => waiverService.availableActivities(t, tpl.id).catch(() => null)))
      .then((results) => {
        const opts: ActivityOption[] = [];
        types.forEach((t, i) => {
          const r = results[i];
          if (!r?.success) return;
          r.data.available
            .filter((a) => want[t].includes(a.id))
            .forEach((a) => opts.push({ key: `${t}:${a.id}`, type: t, id: a.id, name: a.name }));
        });
        setActivityOptions(opts);
      })
      .finally(() => setLoadingActivities(false));
  }, [form.waiver_template_id, templates]);

  const runSearch = useCallback((tab: LinkType, q: string) => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (!q.trim()) { setLinkResults([]); return; }
    searchTimer.current = setTimeout(async () => {
      setLinkSearching(true);
      try {
        if (tab === 'booking') {
          const res = await bookingService.searchBookings(q);
          const rows: LinkResult[] = (res.success ? res.data : []).slice(0, 8).map((d) => ({ kind: 'booking', data: d }));
          setLinkResults(rows);
        } else if (tab === 'attraction_purchase') {
          const res = await attractionPurchaseService.getPurchases({ search: q, per_page: 8 });
          const rows: LinkResult[] = (res.success ? res.data.purchases ?? [] : []).map((d) => ({ kind: 'attraction_purchase', data: d }));
          setLinkResults(rows);
        } else {
          const res = await eventPurchaseService.getPurchases({ search: q, per_page: 8 });
          const rows: LinkResult[] = (res.success ? res.data ?? [] : []).map((d) => ({ kind: 'event_purchase', data: d }));
          setLinkResults(rows);
        }
      } catch {
        setLinkResults([]);
      } finally {
        setLinkSearching(false);
      }
    }, 350);
  }, []);

  const handleQueryChange = (q: string) => {
    setLinkQuery(q);
    setSelected(null);
    runSearch(linkTab, q);
  };

  const handleTabChange = (tab: LinkType) => {
    setLinkTab(tab);
    setLinkQuery('');
    setLinkResults([]);
    setSelected(null);
  };

  const selectResult = (r: LinkResult) => {
    setSelected(r);
    setLinkResults([]);
    let date = '';
    if (r.kind === 'booking') date = r.data.booking_date || '';
    else if (r.kind === 'attraction_purchase') date = r.data.purchase_date || '';
    else date = r.data.purchase_date || '';
    if (date) setForm((f) => ({ ...f, selected_date: date }));
  };

  const clearSelected = () => { setSelected(null); setLinkQuery(''); setLinkResults([]); };

  const resultLabel = (r: LinkResult): { name: string; sub: string } => {
    if (r.kind === 'booking') {
      const activity = bookingDisplayName(r.data, '');
      return {
        name: r.data.guest_name || r.data.guest_email || '—',
        sub: `${r.data.reference_number} · ${r.data.booking_date}${activity ? ` · ${activity}` : ''}`,
      };
    }
    if (r.kind === 'attraction_purchase') {
      return {
        name: r.data.guest_name || r.data.guest_email || '—',
        sub: `#${r.data.id} · ${r.data.purchase_date}${r.data.attraction?.name ? ` · ${r.data.attraction.name}` : ''}`,
      };
    }
    return {
      name: r.data.guest_name || r.data.guest_email || '—',
      sub: `${r.data.reference_number} · ${r.data.purchase_date}${r.data.event?.name ? ` · ${r.data.event.name}` : ''}`,
    };
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.waiver_template_id) { setError('Choose a template'); return; }
    if (!form.adult_email && !form.adult_phone) { setError('Enter an email or phone to send the link'); return; }
    setSaving(true);
    setError(null);
    try {
      const chosen = activityOptions.find((a) => a.key === activityKey);
      await waiverService.assign({
        waiver_template_id: form.waiver_template_id,
        selected_date: form.selected_date,
        adult_email: form.adult_email || undefined,
        adult_phone: form.adult_phone || undefined,
        booking_id: selected?.kind === 'booking' ? selected.data.id : undefined,
        attraction_purchase_id: selected?.kind === 'attraction_purchase' ? selected.data.id : undefined,
        event_id: selected?.kind === 'event_purchase' ? selected.data.event_id : (chosen?.type === 'event' ? chosen.id : undefined),
        activity_name: chosen && chosen.type !== 'event' ? chosen.name : undefined,
      });
      onSaved();
    } catch (err: unknown) {
      const e2 = err as { response?: { data?: { message?: string } } };
      setError(e2.response?.data?.message || 'Failed to assign waiver');
    } finally {
      setSaving(false);
    }
  };

  const fieldCls = `w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 outline-none`;
  const activeTab = LINK_TABS.find((t) => t.type === linkTab)!;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between flex-shrink-0">
          <h2 className="text-lg font-bold text-gray-900">Assign Waiver</h2>
          <button onClick={onClose} className="p-2 text-gray-400 hover:bg-gray-100 rounded-lg"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={submit} className="p-6 space-y-4 overflow-y-auto">
          {error && <div className="bg-red-50 border border-red-100 rounded-lg px-3 py-2 text-xs text-red-700">{error}</div>}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Template *</label>
            <select value={form.waiver_template_id} onChange={(e) => setForm((f) => ({ ...f, waiver_template_id: Number(e.target.value) }))} className={fieldCls}>
              <option value={0}>Select a template…</option>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
          </div>
          {(activityOptions.length > 0 || loadingActivities) && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Activity <span className="text-gray-400 font-normal">(fills the waiver text)</span></label>
              <select value={activityKey} onChange={(e) => setActivityKey(e.target.value)} disabled={loadingActivities} className={fieldCls}>
                <option value="">{loadingActivities ? 'Loading…' : 'Auto / not specified'}</option>
                {activityOptions.map((a) => (
                  <option key={a.key} value={a.key}>{a.name} ({a.type})</option>
                ))}
              </select>
              <p className="text-[11px] text-gray-400 mt-1">If this template covers one activity it fills in automatically; pick here when it covers several.</p>
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Link to purchase <span className="text-gray-400 font-normal">(optional — ties this waiver to a specific transaction)</span>
            </label>
            <div className="flex gap-1.5 mb-2.5 mt-1.5">
              {LINK_TABS.map((tab) => (
                <button
                  key={tab.type}
                  type="button"
                  onClick={() => handleTabChange(tab.type)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${linkTab === tab.type ? tab.pill : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            {selected ? (
              <div className={`flex items-center justify-between px-3 py-2.5 rounded-lg bg-${themeColor}-50 border border-${themeColor}-200`}>
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold flex-shrink-0 ${activeTab.pill}`}>{activeTab.label}</span>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-gray-900 truncate">{resultLabel(selected).name}</div>
                    <div className="text-xs text-gray-400 truncate">{resultLabel(selected).sub}</div>
                  </div>
                </div>
                <button type="button" onClick={clearSelected} className="text-gray-400 hover:text-gray-600 ml-3 flex-shrink-0">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  value={linkQuery}
                  onChange={(e) => handleQueryChange(e.target.value)}
                  placeholder={`Search ${activeTab.label.toLowerCase()} by ref # or guest name…`}
                  className={`${fieldCls} pl-9`}
                />
                {linkSearching && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 animate-spin" />}
              </div>
            )}
            {!selected && linkResults.length > 0 && (
              <div className="mt-1.5 border border-gray-200 rounded-lg overflow-hidden divide-y divide-gray-100 max-h-48 overflow-y-auto">
                {linkResults.map((r, i) => {
                  const lbl = resultLabel(r);
                  const tab = LINK_TABS.find((t) => t.type === r.kind)!;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => selectResult(r)}
                      className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-gray-50 text-left transition-colors"
                    >
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold flex-shrink-0 ${tab.pill}`}>{tab.label}</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-gray-900 truncate">{lbl.name}</div>
                        <div className="text-xs text-gray-400 truncate">{lbl.sub}</div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-gray-300 flex-shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Visit date *</label>
            <input type="date" value={form.selected_date} onChange={(e) => setForm((f) => ({ ...f, selected_date: e.target.value }))} className={fieldCls} />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Email</label>
            <EmailInput value={form.adult_email} onChange={(e) => setForm((f) => ({ ...f, adult_email: e.target.value }))} className={fieldCls} placeholder="customer@email.com" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Phone</label>
            <input type="tel" value={form.adult_phone} onChange={(e) => setForm((f) => ({ ...f, adult_phone: e.target.value }))} className={fieldCls} placeholder="(555) 123-4567" />
          </div>
          <p className="text-xs text-gray-400">A waiver link will be sent by email and/or SMS.</p>
          <div className="flex justify-end gap-2 pt-2">
            <StandardButton type="button" variant="secondary" onClick={onClose}>Cancel</StandardButton>
            <StandardButton type="submit" variant="primary" disabled={saving}>{saving ? 'Assigning…' : 'Assign & Send'}</StandardButton>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ---------- Delete modal ---------- */
const DeleteWaiverModal = ({ waiver, onCancel, onConfirm }: { waiver: Waiver; onCancel: () => void; onConfirm: (reason: string) => void }) => {
  const [reason, setReason] = useState('');
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50" onClick={onCancel}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-gray-100">
          <h2 className="text-lg font-bold text-gray-900">Delete Waiver</h2>
        </div>
        <div className="p-6 space-y-4">
          <p className="text-sm text-gray-600">
            Delete the waiver for <span className="font-semibold">{[waiver.adult_first_name, waiver.adult_last_name].filter(Boolean).join(' ') || 'this guest'}</span>?
            This is logged and can be reviewed in the deletion log.
          </p>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Reason <span className="text-gray-400 font-normal">(recommended)</span></label>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-red-400 focus:border-red-400 outline-none" placeholder="Why is this being deleted?" />
          </div>
          <div className="flex justify-end gap-2">
            <StandardButton variant="secondary" onClick={onCancel}>Cancel</StandardButton>
            <StandardButton variant="danger" icon={Trash2} onClick={() => onConfirm(reason)}>Delete</StandardButton>
          </div>
        </div>
      </div>
    </div>
  );
};

export default WaiversSearch;
