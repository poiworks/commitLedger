/**
 * storage.js – settings that survive a reload, kept in this browser only
 * (localStorage). Nothing here is ever sent anywhere.
 *
 *   const [value, setValue] = usePersistentState('key', defaultValue)
 *
 * Same as useState, but saved. If storage is blocked (private mode, some
 * embedded viewers) it quietly behaves like plain useState. A null key means
 * "don't save at all" (the read-only viewer for a dropped PDF).
 */
import { useEffect, useState } from 'react';

const PREFIX = 'commitLedger:';

export function readStored(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeStored(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage unavailable: keep it in memory only */
  }
}

export function usePersistentState(key, fallback) {
  const [value, setValue] = useState(() => (key ? readStored(key, fallback) : fallback));
  useEffect(() => { if (key) writeStored(key, value); }, [key, value]);
  return [value, setValue];
}
