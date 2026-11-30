export const newCheckoutKey = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `ck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

// How long a customer keeps the card processor they were given (reloads, new tabs, retries).
const STICKY_TTL_MS = 2 * 60 * 60 * 1000;
const stickyName = (locationId: number, scope: string) => `zz_checkout_key:${locationId}:${scope}`;

/**
 * The checkout key for this browser, location and kind of purchase. The server assigns the card
 * processor per key, so reusing it keeps the customer on the same processor when they reload the
 * page or open it again; only a processor failure moves them (the server keeps that move too).
 * Falls back to a fresh key when storage is unavailable.
 */
export const stickyCheckoutKey = (locationId: number, scope = 'any'): string => {
  try {
    const saved = JSON.parse(localStorage.getItem(stickyName(locationId, scope)) || 'null') as { key?: string; ts?: number } | null;
    if (saved?.key && typeof saved.ts === 'number' && Date.now() - saved.ts < STICKY_TTL_MS) return saved.key;
    const key = newCheckoutKey();
    localStorage.setItem(stickyName(locationId, scope), JSON.stringify({ key, ts: Date.now() }));
    return key;
  } catch {
    return newCheckoutKey();
  }
};

/** After a successful payment the next purchase takes its own turn in the rotation. */
export const clearStickyCheckoutKey = (locationId: number, scope = 'any'): void => {
  try {
    localStorage.removeItem(stickyName(locationId, scope));
  } catch {
    // storage unavailable: nothing to clear
  }
};
