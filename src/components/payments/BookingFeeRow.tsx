import { bookingFeePercentLabel, type PaymentFeeLine } from '../../utils/bookingFee';

interface BookingFeeRowProps {
  lines: PaymentFeeLine[];
  className?: string;
}

const BookingFeeRow = ({ lines, className = '' }: BookingFeeRowProps) => {
  const shown = lines.filter(line => line.amount > 0);
  if (shown.length === 0) return null;

  return (
    <>
      {shown.map(line => (
        <div key={line.fee_support_id} className={`flex items-center justify-between text-xs text-gray-500 ${className}`} data-testid="booking-fee-row">
          <span>{line.fee_name} ({bookingFeePercentLabel(line.percent)})</span>
          <span>+${line.amount.toFixed(2)}</span>
        </div>
      ))}
    </>
  );
};

export default BookingFeeRow;
