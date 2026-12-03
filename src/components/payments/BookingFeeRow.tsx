import { bookingFeePercentLabel } from '../../utils/bookingFee';

interface BookingFeeRowProps {
  fee: number;
  percent: number;
  className?: string;
}

const BookingFeeRow = ({ fee, percent, className = '' }: BookingFeeRowProps) => {
  if (!(fee > 0)) return null;

  return (
    <div className={`flex items-center justify-between text-xs text-gray-500 ${className}`} data-testid="booking-fee-row">
      <span>Booking fee ({bookingFeePercentLabel(percent)})</span>
      <span>+${fee.toFixed(2)}</span>
    </div>
  );
};

export default BookingFeeRow;
