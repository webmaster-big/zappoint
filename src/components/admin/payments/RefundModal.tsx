import { useState, useEffect } from 'react';
import { X, RotateCcw, DollarSign, AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { useThemeColor } from '../../../hooks/useThemeColor';
import StandardButton from '../../ui/StandardButton';
import { getPayments, refundPayment } from '../../../services/PaymentService';
import type { RefundResponse, RefundVoidedInsteadResponse, RefundErrorData } from '../../../types/Payment.types';
import type { PaymentsPagePayment } from '../../../types/Payments.types';
import { paymentReference } from '../../../utils/paymentReference';
import { bookingFeeRefundShare, withBookingFee } from '../../../utils/bookingFee';

interface RefundModalProps {
  payment: PaymentsPagePayment | null;
  open: boolean;
  onClose: () => void;
  onRefundComplete: (response: RefundResponse) => void;
  onVoidedInstead: (response: RefundVoidedInsteadResponse) => void;
  onToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

const RefundModal: React.FC<RefundModalProps> = ({
  payment,
  open,
  onClose,
  onRefundComplete,
  onVoidedInstead,
  onToast,
}) => {
  const { themeColor, fullColor } = useThemeColor();
  
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [cancelBooking, setCancelBooking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [maxRefundable, setMaxRefundable] = useState<number>(0);
  const [showNotes, setShowNotes] = useState(false);
  const [alreadyRefunded, setAlreadyRefunded] = useState(0);
  const [feeAlreadyRefunded, setFeeAlreadyRefunded] = useState<number | null>(null);

  useEffect(() => {
    if (payment && open) {
      const paymentAmount = payment.amount;
      setAmount(paymentAmount.toFixed(2));
      setMaxRefundable(paymentAmount);
      setCancelBooking(true);
      setNotes('');
      setError(null);
      setShowNotes(false);
      setAlreadyRefunded(0);
      setFeeAlreadyRefunded(null);
    }
  }, [payment, open]);

  useEffect(() => {
    if (!payment || !open || !((payment.booking_fee ?? 0) > 0) || !payment.payable_id || !payment.payable_type) return;
    let cancelled = false;
    getPayments({ payable_id: payment.payable_id, payable_type: payment.payable_type, per_page: 100 })
      .then((response) => {
        if (cancelled) return;
        const refunds = (response.data?.payments ?? []).filter((row) =>
          row.status === 'refunded'
          && (Number(row.reverses_payment_id) === payment.id || (row.notes ?? '').startsWith(`Refund from Payment #${payment.id} `)));
        const refunded = refunds.reduce((sum, row) => withBookingFee(sum, Number(row.amount) || 0), 0);
        const feeRefunded = refunds.reduce((sum, row) => withBookingFee(sum, Number(row.booking_fee) || 0), 0);
        const left = Math.max(0, Math.round((payment.amount - refunded) * 100) / 100);
        setAlreadyRefunded(refunded);
        setFeeAlreadyRefunded(feeRefunded);
        if (refunded > 0) {
          setMaxRefundable(left);
          setAmount(left.toFixed(2));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [payment, open]);

  useEffect(() => {
    if (payment) {
      const refundAmt = parseFloat(amount) || 0;
      const paymentAmt = payment.amount;
      setCancelBooking(refundAmt >= paymentAmt);
    }
  }, [amount, payment]);

  if (!open || !payment) return null;

  const paymentAmount = payment.amount;
  const refundAmount = parseFloat(amount) || 0;
  const isFullRefund = refundAmount >= paymentAmount;
  const isPartialRefund = refundAmount > 0 && refundAmount < paymentAmount;
  const remainingAfterRefund = paymentAmount - refundAmount;
  const bookingFee = payment.booking_fee ?? 0;
  const bookingFeeReturned = bookingFeeRefundShare(
    paymentAmount,
    bookingFee,
    refundAmount,
    alreadyRefunded,
    feeAlreadyRefunded ?? bookingFeeRefundShare(paymentAmount, bookingFee, alreadyRefunded),
  );
  const cardRefundTotal = bookingFeeReturned > 0 ? withBookingFee(refundAmount, bookingFeeReturned) : refundAmount;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payment) return;

    if (refundAmount <= 0) {
      setError('Refund amount must be greater than $0.00');
      return;
    }

    if (refundAmount > maxRefundable) {
      setError(`Refund amount cannot exceed $${maxRefundable.toFixed(2)}`);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await refundPayment(payment.id, {
        amount: refundAmount,
        notes: notes || undefined,
        cancel: cancelBooking,
      });

      if ('was_void_fallback' in response) {
        const voidedAmount = Number(response.void_amount ?? payment.amount);
        const voidedFee = Number(response.booking_fee_voided ?? bookingFee) || 0;
        const voidedTotal = voidedFee > 0 ? withBookingFee(voidedAmount, voidedFee) : voidedAmount;
        const cancelledLabel = payment.payable_type === 'booking' ? 'booking' : 'purchase';
        onToast(
          `This payment had not settled yet, so it was voided instead of refunded. The full $${voidedTotal.toFixed(2)}${voidedFee > 0 ? ` (including the $${voidedFee.toFixed(2)} booking fee)` : ''} goes back to the card${response.payable_cancelled ? ` and the ${cancelledLabel} was cancelled` : ''}.`,
          'success'
        );
        onVoidedInstead(response);
        onClose();
        return;
      }

      const feeRefunded = Number(response.booking_fee_refunded ?? bookingFeeReturned) || 0;
      const cardRefunded = Number(response.card_refund_amount) || (feeRefunded > 0 ? withBookingFee(refundAmount, feeRefunded) : refundAmount);
      onToast(
        `Refund of $${cardRefunded.toFixed(2)}${feeRefunded > 0 ? ` (including a $${feeRefunded.toFixed(2)} booking fee)` : ''} processed successfully. Refund Payment #${response.data.refund_payment.id}`,
        'success'
      );

      onRefundComplete(response);
      onClose();
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string; data?: RefundErrorData; error_code?: string } } };
      const errorData = axiosErr.response?.data;

      if (errorData?.data?.max_refundable !== undefined) {
        const refundErrorData = errorData.data as RefundErrorData;
        const previouslyRefunded = Number(refundErrorData.total_already_refunded) || 0;
        setMaxRefundable(refundErrorData.max_refundable);
        setAmount(refundErrorData.max_refundable.toFixed(2));
        setAlreadyRefunded(previouslyRefunded);
        setError(
          `${errorData.message}. Previously refunded: $${previouslyRefunded.toFixed(2)}`
        );
      } else if (errorData?.error_code === '54') {
        setError('Transaction not yet settled (24-48hrs). Try voiding it instead.');
      } else {
        setError(errorData?.message || 'Refund failed. Please try again.');
      }

      onToast(errorData?.message || 'Refund failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 animate-backdrop-fade"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto relative animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-orange-100">
              <RotateCcw className="w-5 h-5 text-orange-600" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-gray-900">Refund Payment #{payment.id}</h3>
              <p className="text-xs text-gray-500">A new refund payment record will be created</p>
            </div>
          </div>
          <StandardButton
            onClick={onClose}
            variant="ghost"
            size="sm"
            icon={X}
            className="text-gray-400 hover:text-gray-600"
          />
        </div>

        <form onSubmit={handleSubmit}>
          <div className="px-6 py-4 space-y-4">
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 space-y-2">
              <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                Original Payment Details
              </h4>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="text-gray-500">Payment ID:</span>
                  <span className="ml-2 font-mono font-medium text-gray-900">#{payment.id}</span>
                </div>
                <div>
                  <span className="text-gray-500">Reference:</span>
                  <span className="ml-2 font-mono text-xs text-gray-700">
                    {paymentReference(payment, 'N/A')}
                  </span>
                </div>
                <div>
                  <span className="text-gray-500">Amount:</span>
                  <span className="ml-2 font-semibold text-green-600">${paymentAmount.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-gray-500">Method:</span>
                  <span className="ml-2 capitalize text-gray-700">{payment.method}</span>
                </div>
                <div>
                  <span className="text-gray-500">Customer:</span>
                  <span className="ml-2 text-gray-700">{payment.customerName || 'Guest'}</span>
                </div>
                <div>
                  <span className="text-gray-500">Date:</span>
                  <span className="ml-2 text-gray-700">
                    {new Date(payment.created_at).toLocaleDateString()} {new Date(payment.created_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-3 p-3 rounded-lg bg-red-50 border border-red-200">
                <AlertTriangle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
                <p className="text-sm text-red-700">{error}</p>
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-sm font-medium text-gray-700">
                Refund Amount
                <span className="ml-2 text-xs text-gray-500">(Max: ${maxRefundable.toFixed(2)})</span>
              </label>
              <div className="relative">
                <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={maxRefundable}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={`w-full pl-8 pr-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500`}
                  placeholder="0.00"
                  required
                />
              </div>

              {bookingFee > 0 && (
                <p className="text-xs text-gray-500">
                  Enter the amount before the booking fee. The card was charged ${withBookingFee(paymentAmount, bookingFee).toFixed(2)} (${paymentAmount.toFixed(2)} + ${bookingFee.toFixed(2)} booking fee), and the matching share of the fee goes back with the refund.
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setAmount(paymentAmount.toFixed(2))}
                  className={`px-3 py-1 text-xs font-medium rounded-lg border transition-colors ${
                    isFullRefund
                      ? 'border-orange-400 bg-orange-50 text-orange-700'
                      : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  Full (${paymentAmount.toFixed(2)})
                </button>
                <button
                  type="button"
                  onClick={() => setAmount((paymentAmount * 0.75).toFixed(2))}
                  className="px-3 py-1 text-xs font-medium rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 transition-colors"
                >
                  75% (${(paymentAmount * 0.75).toFixed(2)})
                </button>
                <button
                  type="button"
                  onClick={() => setAmount((paymentAmount * 0.5).toFixed(2))}
                  className="px-3 py-1 text-xs font-medium rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 transition-colors"
                >
                  50% (${(paymentAmount * 0.5).toFixed(2)})
                </button>
                <button
                  type="button"
                  onClick={() => setAmount((paymentAmount * 0.25).toFixed(2))}
                  className="px-3 py-1 text-xs font-medium rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 transition-colors"
                >
                  25% (${(paymentAmount * 0.25).toFixed(2)})
                </button>
              </div>
            </div>

            {isPartialRefund && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                <h5 className="text-sm font-medium text-amber-800">Partial Refund Breakdown</h5>
                <div className="mt-2 space-y-1 text-sm text-amber-700">
                  <div className="flex justify-between">
                    <span>Original payment:</span>
                    <span>${paymentAmount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-red-600">
                    <span>Refund amount:</span>
                    <span>-${refundAmount.toFixed(2)}</span>
                  </div>
                  <hr className="border-amber-300" />
                  <div className="flex justify-between font-semibold">
                    <span>Remaining on original:</span>
                    <span>${remainingAfterRefund.toFixed(2)}</span>
                  </div>
                </div>
              </div>
            )}

            {bookingFee > 0 && refundAmount > 0 && (
              <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-1 text-sm text-gray-700">
                <div className="flex justify-between">
                  <span>Refund amount:</span>
                  <span>${refundAmount.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Booking fee returned:</span>
                  <span>${bookingFeeReturned.toFixed(2)}</span>
                </div>
                <hr className="border-gray-200" />
                <div className="flex justify-between font-semibold text-gray-900">
                  <span>Total back to the card:</span>
                  <span>${cardRefundTotal.toFixed(2)}</span>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowNotes(!showNotes)}
                className="flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-gray-800 transition-colors"
              >
                {showNotes ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                {showNotes ? 'Hide notes' : 'Add reason / notes (optional)'}
              </button>
              {showNotes && (
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className={`w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-${themeColor}-500 focus:border-${themeColor}-500`}
                  placeholder="e.g., Customer requested partial refund, event cancelled..."
                  rows={3}
                />
              )}
            </div>

            <div className="flex items-start gap-3 p-3 rounded-lg bg-gray-50 border border-gray-200">
              <input
                type="checkbox"
                id="cancel-booking"
                checked={cancelBooking}
                onChange={(e) => setCancelBooking(e.target.checked)}
                className={`mt-0.5 h-4 w-4 rounded border-gray-300 text-${fullColor} focus:ring-${themeColor}-500`}
              />
              <div>
                <label htmlFor="cancel-booking" className="text-sm font-medium text-gray-700 cursor-pointer">
                  Cancel the related booking / attraction purchase
                </label>
                {!cancelBooking && isPartialRefund && (
                  <p className="text-xs text-gray-500 mt-1">
                    ℹ️ The booking will stay active. The amount_paid on the booking will be reduced by ${refundAmount.toFixed(2)}.
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-gray-200 bg-gray-50 rounded-b-xl">
            <StandardButton
              variant="secondary"
              onClick={onClose}
              disabled={loading}
            >
              Cancel
            </StandardButton>
            <StandardButton
              type="submit"
              variant="danger"
              disabled={loading || refundAmount <= 0 || refundAmount > maxRefundable}
              loading={loading}
              icon={RotateCcw}
            >
              {loading ? 'Processing...' : `Refund $${cardRefundTotal.toFixed(2)}`}
            </StandardButton>
          </div>
        </form>
      </div>
    </div>
  );
};

export default RefundModal;
