import { useEffect, useRef, useState } from 'react';
import { X, Building2, Save, CheckCircle } from 'lucide-react';
import StandardButton from '../../ui/StandardButton';
import EmailInput from '../../ui/EmailInput';
import LogoUploadField from '../../ui/LogoUploadField';
import { useThemeColor } from '../../../hooks/useThemeColor';
import { publishLocationLogo } from '../../../hooks/useLocationLogo';
import { locationService } from '../../../services/LocationService';
import { getStoredUser } from '../../../utils/storage';
import type { Location, UpdateLocationData } from '../../../services/LocationService';

interface EditLocationModalProps {
  isOpen: boolean;
  onClose: () => void;
  location: Location | null;
  onUpdated?: (location: Location) => void;
  onLogoChanged?: (location: Location) => void;
  elevated?: boolean;
}

// Allows digits, spaces, dashes, plus, parens, dots — 7–20 chars total
const PHONE_RE = /^[\d\s\-\+\(\)\.]{7,20}$/;

// Matches the server's slug rule, so a bad URL is caught before the round trip
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const REVIEW_URL_RE = /^https?:\/\/\S+\.\S+/i;

const FEE_RE = /^\d{1,2}(\.\d{1,2})?$/;

const feeText = (value: number | string | null | undefined): string => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? String(Number(parsed.toFixed(2))) : '0';
};

const EditLocationModal = ({ isOpen, onClose, location, onUpdated, onLogoChanged, elevated = false }: EditLocationModalProps) => {
  const { themeColor } = useThemeColor();
  const [form, setForm] = useState<UpdateLocationData>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [success, setSuccess] = useState(false);
  const [logoPath, setLogoPath] = useState<string | null>(null);
  const [feeInput, setFeeInput] = useState('0');
  const savedWithoutVisibility = useRef<Location | null>(null);
  const canSetBookingFee = ['company_admin', 'admin'].includes(getStoredUser()?.role ?? '');

  const close = () => {
    const saved = savedWithoutVisibility.current;
    savedWithoutVisibility.current = null;
    if (saved) onUpdated?.(saved);
    onClose();
  };

  useEffect(() => {
    if (!isOpen || !location) return;
    setForm({
      name: location.name,
      slug: location.slug ?? '',
      address: location.address ?? '',
      city: location.city ?? '',
      state: location.state ?? '',
      zip_code: location.zip_code ?? '',
      latitude: location.latitude === null || location.latitude === undefined ? null : Number(location.latitude),
      longitude: location.longitude === null || location.longitude === undefined ? null : Number(location.longitude),
      phone: location.phone ?? '',
      email: location.email ?? '',
      review_url: location.review_url ?? '',
      show_on_main_page: location.show_on_main_page !== false,
    });
    setLogoPath(location.logo_path ?? null);
    setFeeInput(feeText(location.booking_fee_percent));
    setError(null);
    setFieldErrors({});
    setSuccess(false);
    savedWithoutVisibility.current = null;
  }, [isOpen, location]);

  const saveLogo = async (next: string | null) => {
    if (!location) return;
    const res = await locationService.updateLocationLogo(location.id, next);
    if (!res.success || !res.data) {
      throw new Error(res.message || 'The logo could not be saved.');
    }
    const savedPath = res.data.logo_path ?? null;
    setLogoPath(savedPath);
    publishLocationLogo(location.id, savedPath);
    onLogoChanged?.(res.data);
  };

  const update = <K extends keyof UpdateLocationData>(key: K, value: UpdateLocationData[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const pinNote = (() => {
    if (form.latitude === null || form.longitude === null || form.latitude === undefined || form.longitude === undefined) {
      return 'No map pin yet, so this location is left off the map on the booking site.';
    }
    switch (location?.geocode_precision) {
      case 'address':
        return 'Pin matched to the exact building.';
      case 'street':
        return 'Pin is on the right road, but the building itself is not mapped. Adjust it here if you want it exact.';
      case 'city':
        return 'Pin is only accurate to the city centre. Adjust it here if you want it exact.';
      case 'manual':
        return 'Pin was set by hand, and automatic geocoding will leave it alone.';
      default:
        return 'Editing these values marks the pin as set by hand, so geocoding will leave it alone.';
    }
  })();

  const validate = (): boolean => {
    const errs: Record<string, string[]> = {};
    if (!form.name?.trim()) {
      errs.name = ['Location name is required.'];
    }
    if (form.phone?.trim() && !PHONE_RE.test(form.phone.trim())) {
      errs.phone = ['Invalid phone format. Example: (555) 123-4567'];
    }
    const slug = form.slug?.trim();
    if (slug && !SLUG_RE.test(slug)) {
      errs.slug = ['Use lower case letters, numbers and single dashes, for example brighton or sterling-heights.'];
    }
    const oneCoordinateOnly =
      (form.latitude === null || form.latitude === undefined) !==
      (form.longitude === null || form.longitude === undefined);
    if (oneCoordinateOnly) {
      errs.latitude = ['Set both latitude and longitude, or leave both blank.'];
    }
    if (form.review_url?.trim() && !REVIEW_URL_RE.test(form.review_url.trim())) {
      errs.review_url = ['Enter the full review link, starting with https://'];
    }
    const fee = feeInput.trim() === '' ? '0' : feeInput.trim();
    if (canSetBookingFee && (!FEE_RE.test(fee) || Number(fee) > 10)) {
      errs.booking_fee_percent = ['Enter a percentage from 0 to 10, with up to two decimals, for example 3.5.'];
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setError('Please correct the highlighted fields.');
      return false;
    }
    return true;
  };

  const handleSubmit = async () => {
    if (!location) return;
    setError(null);
    setFieldErrors({});
    if (!validate()) return;

    setSubmitting(true);
    try {
      const payload: UpdateLocationData = {
        name: form.name?.trim(),
        slug: form.slug?.trim() ? form.slug.trim() : null,
        address: form.address?.trim() ?? '',
        city: form.city?.trim() ?? '',
        state: form.state?.trim() ?? '',
        zip_code: form.zip_code?.trim() ?? '',
        latitude: form.latitude ?? null,
        longitude: form.longitude ?? null,
        phone: form.phone?.trim() ?? '',
        email: form.email?.trim() ?? '',
        review_url: form.review_url?.trim() ? form.review_url.trim() : null,
      };
      const showOnMainPage = form.show_on_main_page !== false;
      if (showOnMainPage !== (location.show_on_main_page !== false)) {
        payload.show_on_main_page = showOnMainPage;
      }
      const fee = Number(feeInput.trim() === '' ? '0' : feeInput.trim());
      if (canSetBookingFee && feeText(fee) !== feeText(location.booking_fee_percent)) {
        payload.booking_fee_percent = fee;
      }

      const res = await locationService.updateLocation(location.id, payload);
      if (!res.success || !res.data) {
        setError(res.message || 'Failed to update location.');
        return;
      }
      if (payload.show_on_main_page !== undefined && res.data.show_on_main_page !== payload.show_on_main_page) {
        savedWithoutVisibility.current = res.data;
        setError('Your other changes were saved, but the booking site setting could not be changed yet. Please try again in a few minutes.');
        return;
      }
      setSuccess(true);
      onUpdated?.(res.data);
      savedWithoutVisibility.current = null;
      setTimeout(onClose, 1500);
    } catch (err: unknown) {
      const e = err as {
        response?: { status?: number; data?: { message?: string; errors?: Record<string, string[]> } };
      };
      const status = e.response?.status;
      const data = e.response?.data;
      if (status === 422 && data?.errors) {
        setFieldErrors(data.errors);
        setError(data.message || 'Please correct the highlighted fields.');
      } else if (status === 403) {
        setError(data?.message || 'You do not have permission to edit this location.');
      } else {
        setError(data?.message || 'Something went wrong. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen || !location) return null;

  return (
    <div
      className={`fixed inset-0 bg-black/50 flex items-center justify-center ${elevated ? 'z-[60]' : 'z-50'} p-4 animate-backdrop-fade`}
      onClick={submitting ? undefined : close}
    >
      <div
        className="bg-white rounded-xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto relative animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 sticky top-0 bg-white">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-lg bg-${themeColor}-100`}>
              <Building2 className={`w-5 h-5 text-${themeColor}-600`} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-gray-900">Edit Location</h3>
              <p className="text-xs text-gray-500">{location.name}</p>
            </div>
          </div>
          <StandardButton
            onClick={close}
            disabled={submitting}
            variant="ghost"
            size="sm"
            icon={X}
            className="text-gray-400 hover:text-gray-600"
          />
        </div>

        {/* Body */}
        <div className="px-6 py-4 space-y-4">
          {success && (
            <div className="p-3 bg-green-50 border border-green-200 rounded-lg flex items-start gap-2">
              <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-green-800 font-medium">Location updated successfully.</p>
            </div>
          )}
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {error}
            </div>
          )}

          <LogoUploadField
            label="Location Logo"
            value={logoPath}
            onUpload={saveLogo}
            onRemove={() => saveLogo(null)}
            disabled={submitting}
          />

          {/* Name */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Name *</label>
            <input
              type="text"
              value={form.name ?? ''}
              onChange={(e) => update('name', e.target.value)}
              disabled={submitting}
              placeholder="e.g. Brighton | Zap Zone"
              className={`w-full px-3 py-2 border ${fieldErrors.name ? 'border-red-400' : 'border-gray-300'} rounded-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 disabled:bg-gray-100`}
            />
            {fieldErrors.name && (
              <p className="text-xs text-red-600 mt-1">{fieldErrors.name[0]}</p>
            )}
          </div>

          {/* Address */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Address</label>
            <input
              type="text"
              value={form.address ?? ''}
              onChange={(e) => update('address', e.target.value)}
              disabled={submitting}
              className={`w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 disabled:bg-gray-100`}
            />
          </div>

          {/* City / State */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">City</label>
              <input
                type="text"
                value={form.city ?? ''}
                onChange={(e) => update('city', e.target.value)}
                disabled={submitting}
                className={`w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 disabled:bg-gray-100`}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">State</label>
              <input
                type="text"
                value={form.state ?? ''}
                onChange={(e) => update('state', e.target.value)}
                disabled={submitting}
                className={`w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 disabled:bg-gray-100`}
              />
            </div>
          </div>

          {/* ZIP / Phone */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">ZIP Code</label>
              <input
                type="text"
                value={form.zip_code ?? ''}
                onChange={(e) => update('zip_code', e.target.value)}
                disabled={submitting}
                className={`w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 disabled:bg-gray-100`}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Phone</label>
              <input
                type="tel"
                value={form.phone ?? ''}
                onChange={(e) => update('phone', e.target.value)}
                disabled={submitting}
                placeholder="(555) 123-4567"
                className={`w-full px-3 py-2 border ${fieldErrors.phone ? 'border-red-400' : 'border-gray-300'} rounded-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 disabled:bg-gray-100`}
              />
              {fieldErrors.phone && (
                <p className="text-xs text-red-600 mt-1">{fieldErrors.phone[0]}</p>
              )}
            </div>
          </div>

          {/* Email */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
            <EmailInput
              value={form.email ?? ''}
              onChange={(e) => update('email', e.target.value)}
              disabled={submitting}
              placeholder="contact@location.com"
              className={`w-full px-3 py-2 border ${fieldErrors.email ? 'border-red-400' : 'border-gray-300'} rounded-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 disabled:bg-gray-100`}
            />
            {fieldErrors.email && (
              <p className="text-xs text-red-600 mt-1">{fieldErrors.email[0]}</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Public review link</label>
            <input
              type="url"
              inputMode="url"
              value={form.review_url ?? ''}
              onChange={(e) => update('review_url', e.target.value)}
              disabled={submitting}
              placeholder="https://g.page/r/..."
              className={`w-full px-3 py-2 border ${fieldErrors.review_url ? 'border-red-400' : 'border-gray-300'} rounded-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 disabled:bg-gray-100`}
            />
            <p className="text-xs text-gray-500 mt-1">
              Where guests leave a review, for example this location's Google review link. The review-request email shows a Leave a
              review button when this is set.
            </p>
            {fieldErrors.review_url && (
              <p className="text-xs text-red-600 mt-1">{fieldErrors.review_url[0]}</p>
            )}
          </div>

          {canSetBookingFee && (
            <div>
              <label htmlFor="booking-fee-percent" className="block text-sm font-medium text-gray-700 mb-1">Booking fee (%)</label>
              <div className="flex items-center">
                <input
                  id="booking-fee-percent"
                  type="text"
                  inputMode="decimal"
                  value={feeInput}
                  onChange={(e) => setFeeInput(e.target.value.replace(/[^\d.]/g, ''))}
                  disabled={submitting}
                  placeholder="0"
                  className={`w-28 px-3 py-2 border ${fieldErrors.booking_fee_percent ? 'border-red-400' : 'border-gray-300'} rounded-l-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 disabled:bg-gray-100`}
                />
                <span className="px-3 py-2 text-sm text-gray-500 bg-gray-50 border border-l-0 border-gray-300 rounded-r-lg">%</span>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Added on top of card payments guests make on the booking site at this location: deposits, full payments and balances
                paid online. Payments taken at the desk never include it. Set 0 to turn it off.
              </p>
              <p className="text-xs text-amber-700 mt-1">
                Card networks count a fee charged only on card payments as a surcharge, which has its own rules (for example a 3% cap on
                Visa, no surcharge on debit cards, and limits in some states). Check with your card processor before turning it on.
              </p>
              {fieldErrors.booking_fee_percent && (
                <p className="text-xs text-red-600 mt-1">{fieldErrors.booking_fee_percent[0]}</p>
              )}
            </div>
          )}

          {/* Storefront URL + map pin */}
          <div className="pt-3 border-t border-gray-100 space-y-3">
            <label className="flex items-start gap-3 p-3 rounded-lg border border-gray-200 cursor-pointer hover:bg-gray-50">
              <input
                type="checkbox"
                checked={form.show_on_main_page !== false}
                onChange={(e) => update('show_on_main_page', e.target.checked)}
                disabled={submitting}
                className="mt-0.5 rounded border-gray-300"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-gray-700">Show on the booking site</span>
                <span className="block text-xs text-gray-500 mt-0.5">
                  {form.show_on_main_page !== false
                    ? 'Guests can find this location on the main booking page and book it online.'
                    : `Guests will not see this location on the booking site and cannot book it online: ${form.slug?.trim() ? `its page at /${form.slug.trim()}` : 'its page'} and booking links will show a "not available" message. Guests also cannot pick it as the home location for a new membership. Staff who are logged in can still open those pages, and bookings, gift card sales and memberships made from the admin app keep working. Its existing bookings and all its data stay exactly as they are.`}
                </span>
              </span>
            </label>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Booking site URL</label>
              <div className="flex items-center">
                <span className="px-3 py-2 text-sm text-gray-500 bg-gray-50 border border-r-0 border-gray-300 rounded-l-lg whitespace-nowrap">
                  /
                </span>
                <input
                  type="text"
                  value={form.slug ?? ''}
                  onChange={(e) => update('slug', e.target.value)}
                  disabled={submitting}
                  placeholder={location?.city ? location.city.toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'brighton'}
                  className={`flex-1 min-w-0 px-3 py-2 border ${fieldErrors.slug ? 'border-red-400' : 'border-gray-300'} rounded-r-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 disabled:bg-gray-100`}
                />
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Lower case letters, numbers and dashes. Leave blank to rebuild it from the city.
              </p>
              {fieldErrors.slug && (
                <p className="text-xs text-red-600 mt-1">{fieldErrors.slug[0]}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Latitude</label>
                <input
                  type="number"
                  step="0.0000001"
                  min={-90}
                  max={90}
                  value={form.latitude ?? ''}
                  onChange={(e) => update('latitude', e.target.value === '' ? null : Number(e.target.value))}
                  disabled={submitting}
                  placeholder="42.5695675"
                  className={`w-full px-3 py-2 border ${fieldErrors.latitude ? 'border-red-400' : 'border-gray-300'} rounded-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 disabled:bg-gray-100`}
                />
                {fieldErrors.latitude && (
                  <p className="text-xs text-red-600 mt-1">{fieldErrors.latitude[0]}</p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Longitude</label>
                <input
                  type="number"
                  step="0.0000001"
                  min={-180}
                  max={180}
                  value={form.longitude ?? ''}
                  onChange={(e) => update('longitude', e.target.value === '' ? null : Number(e.target.value))}
                  disabled={submitting}
                  placeholder="-83.8147104"
                  className={`w-full px-3 py-2 border ${fieldErrors.longitude ? 'border-red-400' : 'border-gray-300'} rounded-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500 disabled:bg-gray-100`}
                />
                {fieldErrors.longitude && (
                  <p className="text-xs text-red-600 mt-1">{fieldErrors.longitude[0]}</p>
                )}
              </div>
            </div>

            <p className="text-xs text-gray-500">
              {pinNote}
            </p>
          </div>

          {/* Actions */}
          <div className="flex gap-3 pt-2 border-t border-gray-100">
            <StandardButton
              onClick={close}
              disabled={submitting}
              variant="secondary"
              size="md"
              fullWidth
            >
              Cancel
            </StandardButton>
            <StandardButton
              onClick={handleSubmit}
              disabled={submitting || success}
              variant="primary"
              size="md"
              icon={submitting ? undefined : Save}
              loading={submitting}
              fullWidth
            >
              {submitting ? 'Saving...' : 'Save changes'}
            </StandardButton>
          </div>
        </div>
      </div>
    </div>
  );
};

export default EditLocationModal;