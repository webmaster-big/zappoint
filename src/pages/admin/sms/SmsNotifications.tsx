import { useEffect, useMemo, useState } from 'react';
import { MessageSquare, RefreshCcw, X, Send, RotateCcw, Power, Pencil, AlertTriangle, MapPin, Plus, Trash2 } from 'lucide-react';
import {
  getAllSmsNotifications,
  getSmsOptions,
  updateSmsNotification,
  toggleSmsNotification,
  resetSmsNotification,
  sendTestSms,
  seedSmsDefaults,
  smsSegments,
  previewSms,
  createSmsLocationVersion,
  deleteSmsNotification,
  type SmsNotification,
  type SmsOptions,
  type SmsPreview,
} from '../../../services/SmsNotificationService';
import Toast from '../../../components/ui/Toast';
import StandardButton from '../../../components/ui/StandardButton';
import InfoTooltip from '../../../components/ui/InfoTooltip';
import { useToast } from '../../../hooks/useToast';
import { useThemeColor } from '../../../hooks/useThemeColor';

const SEGMENT_LABEL: Record<string, string> = {
  package: 'Parties',
  attraction: 'Attractions',
  event: 'Events',
  waiver: 'Waivers',
  all: 'All Segments',
};

const COMMON_FIELDS = [
  '{{company_name}}', '{{customer_first_name}}', '{{customer_name}}', '{{location_name}}', '{{location_phone}}',
  '{{booking_reference}}', '{{booking_date}}', '{{booking_time}}', '{{booking_balance}}', '{{package_name}}',
  '{{attraction_name}}', '{{purchase_reference}}', '{{purchase_date}}', '{{purchase_quantity}}',
  '{{event_name}}', '{{event_reference}}', '{{event_date}}', '{{event_time}}', '{{payment_amount}}', '{{payment_reference}}',
];

const SmsNotifications = () => {
  const { themeColor } = useThemeColor();
  const { toast, showSuccess, showError, clear } = useToast();
  const [items, setItems] = useState<SmsNotification[]>([]);
  const [options, setOptions] = useState<SmsOptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<SmsNotification | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [list, opts] = await Promise.all([getAllSmsNotifications(), getSmsOptions()]);
      setItems(list);
      setOptions(opts.data);
    } catch (e) {
      showError(e, 'Failed to load SMS notifications');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const triggerLabel = (t: string): string => {
    if (!options) return t;
    for (const group of Object.values(options.trigger_types)) {
      if (group[t]) return group[t];
    }
    return t;
  };

  const grouped = useMemo(() => {
    const groups: Record<string, SmsNotification[]> = {};
    for (const n of items) {
      const key = n.entity_type;
      (groups[key] ||= []).push(n);
    }
    return groups;
  }, [items]);

  const handleToggle = async (n: SmsNotification) => {
    try {
      const res = await toggleSmsNotification(n.id);
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_active: res.data.is_active } : x)));
    } catch (e) {
      showError(e, 'Failed to toggle');
    }
  };

  const handleSync = async () => {
    try {
      await seedSmsDefaults();
      showSuccess('Default SMS templates synced');
      load();
    } catch (e) {
      showError(e, 'Sync failed');
    }
  };

  return (
    <div className="px-6 py-8">
      {toast && <Toast message={toast.message} type={toast.type} onClose={clear} />}

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 flex items-center gap-2">
            SMS Notifications
            <InfoTooltip widthClass="w-80" content="Text-message templates that fire automatically alongside the matching email for every booking, attraction and event across its lifecycle. Edit the wording; merge fields like {{customer_first_name}} are filled in when sent." />
          </h1>
          <p className="text-gray-600 mt-1">Automated text messages for parties, attractions, and events</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 mt-4 sm:mt-0">
          <StandardButton variant="secondary" size="md" icon={RefreshCcw} onClick={handleSync}>
            Sync Defaults
          </StandardButton>
        </div>
      </div>

      {options && !options.sms_configured && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
          <div className="text-sm text-amber-800">
            <p className="font-semibold">SMS sending is not configured yet.</p>
            <p>Templates can be edited now, but messages will only be delivered once <code>TWILIO_SID</code>, <code>TWILIO_AUTH_TOKEN</code> and <code>TWILIO_FROM_NUMBER</code> are set on the server.</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-20 bg-gray-100 rounded-xl animate-pulse" />)}
        </div>
      ) : items.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-xl border border-gray-100">
          <MessageSquare className="w-10 h-10 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500 mb-4">No SMS templates yet.</p>
          <StandardButton variant="primary" size="md" icon={RefreshCcw} onClick={handleSync}>Sync Default Templates</StandardButton>
        </div>
      ) : (
        <div className="space-y-8">
          {Object.entries(grouped).map(([segment, list]) => (
            <div key={segment}>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500 mb-3">{SEGMENT_LABEL[segment] ?? segment}</h2>
              <div className="bg-white rounded-xl border border-gray-100 shadow-sm divide-y divide-gray-100">
                {list.map((n) => {
                  const body = n.effective_body ?? n.body ?? n.default_body ?? '';
                  const segs = smsSegments(body);
                  return (
                    <div key={n.id} className="flex items-center gap-4 p-4">
                      <div className={`p-2 rounded-lg bg-${themeColor}-100 text-${themeColor}-600 flex-shrink-0`}>
                        <MessageSquare size={18} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-gray-900">{n.name}</span>
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">{triggerLabel(n.trigger_type)}</span>
                          {n.is_body_customized && (
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">Customized</span>
                          )}
                          {n.location_id !== null && (
                            <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">
                              <MapPin size={10} /> {n.location?.name ?? 'Location'} version
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-500 truncate mt-0.5">{body}</p>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          {[...body].length} chars · {segs} SMS segment{segs === 1 ? '' : 's'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          onClick={() => handleToggle(n)}
                          title={n.location_id !== null
                            ? (n.is_active
                              ? `Active — click to switch off. ${n.location?.name ?? 'This location'} then uses the company-wide text, if that one is on.`
                              : `Off — ${n.location?.name ?? 'this location'} uses the company-wide text, if that one is on. Click to switch on.`)
                            : (n.is_active ? 'Active — click to disable' : 'Disabled — click to enable')}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium transition ${n.is_active ? `bg-${themeColor}-100 text-${themeColor}-700 hover:bg-${themeColor}-200` : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                        >
                          <Power className="w-3 h-3" /> {n.is_active ? 'Active' : 'Off'}
                        </button>
                        <StandardButton variant="secondary" size="sm" icon={Pencil} onClick={() => setEditing(n)}>Edit</StandardButton>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && options && (
        <EditModal
          key={editing.id}
          notification={editing}
          allItems={items}
          locations={options.locations ?? []}
          smsConfigured={options.sms_configured}
          recipientTypes={options.recipient_types}
          themeColor={themeColor}
          onClose={() => setEditing(null)}
          onOpen={(n) => setEditing(n)}
          onVersionCreated={(version) => {
            setItems((prev) => [...prev, version]);
            setEditing(version);
            showSuccess(`Version for ${version.location?.name ?? 'the location'} added`);
          }}
          onDeleted={(id) => {
            setItems((prev) => prev.filter((x) => x.id !== id));
            setEditing(null);
            showSuccess('Location version deleted. That location uses the company wording again.');
          }}
          onSaved={(updated) => {
            setItems((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
            setEditing(null);
            showSuccess('SMS template saved');
          }}
          onError={(e) => showError(e, 'Save failed')}
          onTestResult={(msg, ok) => (ok ? showSuccess(msg) : showError(null, msg))}
        />
      )}
    </div>
  );
};

interface EditModalProps {
  notification: SmsNotification;
  allItems: SmsNotification[];
  locations: { id: number; name: string }[];
  onOpen: (n: SmsNotification) => void;
  onVersionCreated: (n: SmsNotification) => void;
  onDeleted: (id: number) => void;
  smsConfigured: boolean;
  recipientTypes: Record<string, string>;
  themeColor: string;
  onClose: () => void;
  onSaved: (n: SmsNotification) => void;
  onError: (e: unknown) => void;
  onTestResult: (msg: string, ok: boolean) => void;
}

function EditModal({ notification, allItems, locations, onOpen, onVersionCreated, onDeleted, smsConfigured, recipientTypes, themeColor, onClose, onSaved, onError, onTestResult }: EditModalProps) {
  const [body, setBody] = useState(notification.effective_body ?? notification.body ?? notification.default_body ?? '');
  const [recipients, setRecipients] = useState<string[]>(notification.recipient_types ?? []);
  const [active, setActive] = useState(notification.is_active);
  const [saving, setSaving] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [testing, setTesting] = useState(false);
  const [preview, setPreview] = useState<{ body: string; result: SmsPreview } | null>(null);
  const [versionLocation, setVersionLocation] = useState('');
  const [workingOnVersion, setWorkingOnVersion] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await previewSms(notification.trigger_type, body);
        if (!cancelled) setPreview({ body, result: res.data });
      } catch {
        if (!cancelled) setPreview(null);
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [body, notification.trigger_type]);

  const problems = preview && preview.body === body ? preview.result.problems : [];
  const isWaiverText = notification.entity_type === 'waiver';
  const isLocationVersion = notification.location_id !== null;
  const versions = !isLocationVersion && isWaiverText && notification.default_key
    ? allItems.filter((item) => item.default_key === notification.default_key && item.location_id !== null)
    : [];
  const freeLocations = locations.filter((location) => !versions.some((version) => version.location_id === location.id));
  const mergeFields = isWaiverText ? ['{{waiver_link}}', ...COMMON_FIELDS] : COMMON_FIELDS;

  const addVersion = async () => {
    if (!versionLocation) return;
    setWorkingOnVersion(true);
    try {
      const res = await createSmsLocationVersion(notification.id, Number(versionLocation));
      onVersionCreated(res.data);
    } catch (e) {
      onError(e);
    } finally {
      setWorkingOnVersion(false);
    }
  };

  const removeVersion = async () => {
    setWorkingOnVersion(true);
    try {
      await deleteSmsNotification(notification.id);
      onDeleted(notification.id);
    } catch (e) {
      onError(e);
    } finally {
      setWorkingOnVersion(false);
    }
  };

  const segs = smsSegments(body);
  const chars = [...body].length;
  const isCustomized = (notification.is_default || (notification.default_key != null && notification.default_body != null)) && body !== (notification.default_body ?? '');

  const toggleRecipient = (key: string) => {
    setRecipients((prev) => (prev.includes(key) ? prev.filter((r) => r !== key) : [...prev, key]));
  };

  const insertField = (field: string) => setBody((b) => `${b}${field}`);

  const save = async () => {
    setSaving(true);
    try {
      const res = await updateSmsNotification(notification.id, {
        body,
        recipient_types: recipients,
        is_active: active,
      });
      onSaved({ ...res.data, effective_body: res.data.body ?? res.data.default_body ?? body });
    } catch (e) {
      onError(e);
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    setSaving(true);
    try {
      const res = await resetSmsNotification(notification.id);
      setBody(res.data.default_body ?? '');
      onSaved({ ...res.data, effective_body: res.data.default_body ?? '' });
    } catch (e) {
      onError(e);
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    if (!testPhone.trim()) return;
    setTesting(true);
    try {
      const res = await sendTestSms(notification.id, testPhone.trim());
      onTestResult(res.message || (res.success ? 'Test SMS sent' : 'Failed'), res.success);
    } catch {
      onTestResult('Failed to send test SMS', false);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div>
            <h3 className="text-base font-semibold text-gray-900">{notification.name}</h3>
            <p className="text-xs text-gray-500">{notification.description}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>

        <div className="px-6 py-4 space-y-4 overflow-y-auto">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Message</label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={4}
              className={`w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 outline-none`}
            />
            <div className="mt-1 flex items-center justify-between text-[11px]">
              <span className={segs > 2 ? 'text-amber-600 font-medium' : 'text-gray-400'}>
                {chars} chars · {segs} segment{segs === 1 ? '' : 's'}{segs > 1 ? ' (multi-part — costs more)' : ''}
              </span>
              {isCustomized && (
                <button onClick={reset} disabled={saving} className="inline-flex items-center gap-1 text-gray-500 hover:text-gray-700">
                  <RotateCcw size={11} /> Reset to default
                </button>
              )}
            </div>
          </div>

          {preview && preview.body === body && (
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Preview with sample details</label>
              <p className="whitespace-pre-wrap rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800" data-testid="sms-preview">
                {preview.result.message || '(empty)'}
              </p>
              <p className="mt-1 text-[11px] text-gray-400">
                {preview.result.characters} chars · {preview.result.segments} segment{preview.result.segments === 1 ? '' : 's'}
                {preview.result.unicode ? ' · special characters make each segment shorter' : ''}
              </p>
            </div>
          )}

          {problems.length > 0 && (
            <ul className="space-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert" data-testid="sms-problems">
              {problems.map((problem) => <li key={problem}>{problem}</li>)}
            </ul>
          )}

          {isLocationVersion && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">
              <span className="inline-flex items-center gap-1"><MapPin size={12} /> Used at {notification.location?.name ?? 'this location'} instead of the company wording.</span>
              <button onClick={removeVersion} disabled={workingOnVersion} className="inline-flex items-center gap-1 font-medium text-red-600 hover:text-red-700 disabled:opacity-50">
                <Trash2 size={12} /> Delete this version
              </button>
            </div>
          )}

          {!isLocationVersion && isWaiverText && notification.default_key && (
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Location versions</label>
              <p className="mb-2 text-[11px] text-gray-500">Every location sends the company wording above unless it has its own version here.</p>
              {versions.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {versions.map((version) => (
                    <button
                      key={version.id}
                      onClick={() => onOpen(version)}
                      className="inline-flex items-center gap-1 rounded border border-blue-200 px-2 py-1 text-xs text-blue-700 hover:bg-blue-50"
                    >
                      <MapPin size={11} /> {version.location?.name ?? `Location ${version.location_id}`}
                    </button>
                  ))}
                </div>
              )}
              {freeLocations.length > 0 && (
                <div className="flex gap-2">
                  <select
                    value={versionLocation}
                    onChange={(e) => setVersionLocation(e.target.value)}
                    aria-label="Location for a new version"
                    className={`flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:ring-2 focus:ring-${themeColor}-500 outline-none`}
                  >
                    <option value="">Choose a location…</option>
                    {freeLocations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
                  </select>
                  <StandardButton variant="secondary" size="md" icon={Plus} loading={workingOnVersion} disabled={!versionLocation} onClick={addVersion}>
                    Add version
                  </StandardButton>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Insert merge field</label>
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
              {mergeFields.map((f) => (
                <button
                  key={f}
                  onClick={() => insertField(f)}
                  className="text-[11px] px-1.5 py-0.5 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 font-mono"
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1.5">Recipients</label>
            <div className="flex flex-wrap gap-2">
              {Object.entries(recipientTypes).map(([key, label]) => (
                <label key={key} className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border cursor-pointer ${recipients.includes(key) ? `border-${themeColor}-400 bg-${themeColor}-50 text-${themeColor}-700` : 'border-gray-200 text-gray-600'}`}>
                  <input type="checkbox" checked={recipients.includes(key)} onChange={() => toggleRecipient(key)} className="hidden" />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className={`rounded text-${themeColor}-600`} />
            Active
          </label>
          {isLocationVersion && !active && (
            <p className="-mt-2 text-xs text-gray-500" data-testid="sms-version-off-note">
              While this version is off, {notification.location?.name ?? 'this location'} uses the company-wide text, if that one is on.
            </p>
          )}

          <div className="border-t border-gray-100 pt-3">
            <label className="block text-xs font-medium text-gray-700 mb-1">Send a test</label>
            <div className="flex gap-2">
              <input
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                placeholder={smsConfigured ? '+1 555 010 2030' : 'SMS not configured'}
                disabled={!smsConfigured}
                className={`flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm disabled:bg-gray-50 disabled:text-gray-400 focus:ring-2 focus:ring-${themeColor}-500 outline-none`}
              />
              <StandardButton variant="secondary" size="md" icon={Send} loading={testing} disabled={!smsConfigured || !testPhone.trim()} onClick={test}>
                Test
              </StandardButton>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 px-6 py-3 border-t border-gray-100 bg-gray-50 rounded-b-2xl">
          <StandardButton variant="secondary" size="md" onClick={onClose} disabled={saving}>Cancel</StandardButton>
          <StandardButton variant="primary" size="md" loading={saving} disabled={problems.length > 0} onClick={save}>Save</StandardButton>
        </div>
      </div>
    </div>
  );
}

export default SmsNotifications;
