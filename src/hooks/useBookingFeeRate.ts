import { useCallback, useEffect, useState } from 'react';
import { getBookingFeeRate } from '../services/PaymentService';
import type { BookingFeeRate } from '../utils/bookingFee';

export const useBookingFeeRate = (locationId: number | null | undefined) => {
  const [rate, setRate] = useState<BookingFeeRate | null>(null);
  const [loading, setLoading] = useState(Boolean(locationId));

  const load = useCallback(async (): Promise<BookingFeeRate | null> => {
    if (!locationId) return null;
    try {
      return await getBookingFeeRate(locationId);
    } catch {
      return null;
    }
  }, [locationId]);

  useEffect(() => {
    let cancelled = false;
    setRate(null);
    setLoading(Boolean(locationId));
    load().then((next) => {
      if (cancelled) return;
      setRate(next);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [load, locationId]);

  const refresh = useCallback(async () => {
    const next = await load();
    setRate(next);
    return next;
  }, [load]);

  return { rate, loading, refresh };
};
