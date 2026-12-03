import { useCallback, useEffect, useRef, useState } from 'react';
import { accountingAnalyticsService } from '../../../services/AccountingAnalyticsService';
import { serverMessage } from './accountingFormat';

const SAVE_FAILED = 'Your card choices could not be saved. Please try again.';

const cleanList = (value: unknown): string[] =>
  Array.isArray(value)
    ? Array.from(new Set(value.filter((item): item is string => typeof item === 'string')))
    : [];

export interface CardPreferencesState {
  hidden: string[];
  ready: boolean;
  loaded: boolean;
  toggle: (key: string) => void;
  showAll: () => void;
  reload: () => Promise<boolean>;
}

export const useCardPreferences = (onError: (message: string) => void): CardPreferencesState => {
  const [hidden, setHidden] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const hiddenRef = useRef<string[]>([]);
  const confirmedRef = useRef<string[]>([]);
  const pendingRef = useRef<string[] | null>(null);
  const savingRef = useRef(false);
  const mountedRef = useRef(false);
  const changedRef = useRef(false);

  const apply = useCallback((next: string[]) => {
    hiddenRef.current = next;
    setHidden(next);
  }, []);

  const reload = useCallback(async (): Promise<boolean> => {
    let list: string[] | null = null;
    try {
      const response = await accountingAnalyticsService.getCardPreferences();
      if (response?.success) list = cleanList(response.data?.hidden);
    } catch {
      list = null;
    }
    if (!mountedRef.current) return false;
    setReady(true);
    if (list === null) return false;
    if (!changedRef.current) {
      confirmedRef.current = list;
      apply(list);
    }
    setLoaded(true);
    return true;
  }, [apply]);

  useEffect(() => {
    mountedRef.current = true;
    void reload();
    return () => {
      mountedRef.current = false;
    };
  }, [reload]);

  const persist = useCallback(async (next: string[]) => {
    pendingRef.current = next;
    if (savingRef.current) return;
    savingRef.current = true;
    while (pendingRef.current) {
      const target = pendingRef.current;
      pendingRef.current = null;
      try {
        const response = await accountingAnalyticsService.saveCardPreferences(target);
        if (!response?.success) {
          throw new Error(SAVE_FAILED);
        }
        confirmedRef.current = Array.isArray(response.data?.hidden) ? cleanList(response.data.hidden) : target;
      } catch (error) {
        if (!pendingRef.current && mountedRef.current) {
          apply(confirmedRef.current);
          onError(serverMessage(error) ?? SAVE_FAILED);
        }
      }
    }
    savingRef.current = false;
  }, [apply, onError]);

  const toggle = useCallback((key: string) => {
    const current = hiddenRef.current;
    const next = current.includes(key) ? current.filter(item => item !== key) : [...current, key];
    changedRef.current = true;
    apply(next);
    void persist(next);
  }, [apply, persist]);

  const showAll = useCallback(() => {
    if (hiddenRef.current.length === 0) return;
    changedRef.current = true;
    apply([]);
    void persist([]);
  }, [apply, persist]);

  return { hidden, ready, loaded, toggle, showAll, reload };
};
