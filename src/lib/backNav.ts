import { useEffect, useRef } from 'react';

export type BackResult = 'handled' | 'confirm_exit' | 'exit';

export const BACK_PRIORITY = {
  PANEL: 50,
  MODAL: 80,
  ZOOM: 100,
} as const;

interface BackEntry {
  id: number;
  priority: number;
  handler: () => void;
}

let seq = 0;
const entries: BackEntry[] = [];
const listeners = new Set<() => void>();

function notifyChange() {
  for (const fn of listeners) fn();
}

export function registerBackHandler(priority: number, handler: () => void): () => void {
  const id = ++seq;
  entries.push({ id, priority, handler });
  notifyChange();
  return () => {
    const idx = entries.findIndex((e) => e.id === id);
    if (idx !== -1) {
      entries.splice(idx, 1);
      notifyChange();
    }
  };
}

export function subscribeBackStack(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function hasActiveBackHandler(): boolean {
  return entries.length > 0;
}

/**
 * Runs the highest-priority (and most recently registered) active back handler.
 * Returns true if an overlay/modal/panel handled the back press.
 */
export function runTopBackHandler(): boolean {
  if (entries.length === 0) return false;
  let best = entries[0];
  for (let i = 1; i < entries.length; i++) {
    const cur = entries[i];
    if (cur.priority > best.priority || (cur.priority === best.priority && cur.id > best.id)) {
      best = cur;
    }
  }
  best.handler();
  return true;
}

/**
 * React hook for registering a back-button interceptor while a modal, zoom view, or sub-panel is open.
 */
export function useBackHandler(active: boolean, onBack: () => void, priority: number = BACK_PRIORITY.MODAL) {
  const fnRef = useRef(onBack);
  fnRef.current = onBack;

  useEffect(() => {
    if (!active) return;
    return registerBackHandler(priority, () => fnRef.current());
  }, [active, priority]);
}

declare global {
  interface Window {
    __chuaijodHandleBack?: () => BackResult;
  }
}
