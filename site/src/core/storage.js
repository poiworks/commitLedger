/**
 * storage.js – settings that survive a reload, kept in this browser only
 * (localStorage). Nothing here is ever sent anywhere.
 *
 *   const [value, setValue] = usePersistentState('key', defaultValue)
 *
 * Same as useState, but saved. If storage is blocked (private mode, some
 * embedded viewers) it quietly behaves like plain useState.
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
  const [value, setValue] = useState(() => readStored(key, fallback));
  useEffect(() => writeStored(key, value), [key, value]);
  return [value, setValue];
}
