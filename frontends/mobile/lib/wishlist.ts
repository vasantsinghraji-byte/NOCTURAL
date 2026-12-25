import { useSyncExternalStore } from 'react';
import * as SecureStore from 'expo-secure-store';
import { tap } from './motion';
import { decodeSaved, toggleSaved } from './wishlistList';

/**
 * Saved medicines (the heart on product cards). Kept on this phone only:
 * the API has no wishlist yet, so hearts don't follow the account to
 * another device.
 */
const KEY = 'nabz.wishlist';
let saved: string[] = [];
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function load() {
  if (loaded) return;
  loaded = true;
  SecureStore.getItemAsync(KEY).then((raw) => { saved = decodeSaved(raw); emit(); }).catch(() => undefined);
}

function subscribe(l: () => void) {
  load();
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export function toggleWishlist(id: string) {
  tap();
  saved = toggleSaved(saved, id);
  emit();
  SecureStore.setItemAsync(KEY, JSON.stringify(saved)).catch(() => undefined);
}

/** Is this medicine saved? Re-renders when the list changes. */
export function useSaved(id: string): boolean {
  return useSyncExternalStore(subscribe, () => saved.includes(id));
}

/** The saved medicine ids, newest first. */
export function useWishlist(): string[] {
  return useSyncExternalStore(subscribe, () => saved);
}
