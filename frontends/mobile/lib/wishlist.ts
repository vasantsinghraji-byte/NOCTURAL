import { useEffect, useSyncExternalStore } from 'react';
import * as SecureStore from 'expo-secure-store';
import { api } from './api';
import { useAuth } from './auth';
import { cartOwner } from './cartStore';
import { tap } from './motion';
import { decodeSaved, mergeSaved, toggleSaved } from './wishlistList';

/**
 * Saved medicines (the heart on product cards). Kept on this phone and, when a
 * customer is signed in, on their account (GET/PUT /pharmacy/saved), so hearts
 * follow them to another device. Signing out clears this phone's copy.
 */
const KEY = 'nabz.wishlist';
let saved: string[] = [];
let loaded = false;
// The signed-in customer (cartOwner key) while their account list is in use.
let accountId: string | null = null;
// A customer was signed in during this run (so signing out clears the phone list).
let hadCustomer = false;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function readPhone(): Promise<string[]> {
  return SecureStore.getItemAsync(KEY).then(decodeSaved).catch(() => []);
}

function persist() {
  SecureStore.setItemAsync(KEY, JSON.stringify(saved)).catch(() => undefined);
}

function load() {
  if (loaded) return;
  loaded = true;
  readPhone().then((list) => { saved = list; emit(); });
}

function subscribe(l: () => void) {
  load();
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** Sends the list to the account shortly after the last tap (one request for quick taps). */
function pushToAccount() {
  if (!accountId) return;
  if (pushTimer) clearTimeout(pushTimer);
  const forAccount = accountId;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    if (accountId !== forAccount) return;
    // Hearts stay on the phone if this fails; the next tap or sign-in sends them again.
    api.saveSavedMedicines(saved).catch(() => undefined);
  }, 800);
}

export function toggleWishlist(id: string) {
  tap();
  saved = toggleSaved(saved, id);
  emit();
  persist();
  pushToAccount();
}

/** Is this medicine saved? Re-renders when the list changes. */
export function useSaved(id: string): boolean {
  return useSyncExternalStore(subscribe, () => saved.includes(id));
}

/** The saved medicine ids, newest first. */
export function useWishlist(): string[] {
  return useSyncExternalStore(subscribe, () => saved);
}

/**
 * Mounted once under AuthProvider: on sign-in, merges this phone's hearts into
 * the account and uses the account list; on sign-out, clears the phone list so
 * the next person on this phone doesn't see (or inherit) them.
 */
export function WishlistSync() {
  const { ready, session } = useAuth();
  const customer = session && session.kind === 'patient' ? cartOwner(session) || 'patient' : null;
  useEffect(() => {
    if (!ready) return;
    if (!customer) {
      if (hadCustomer) {
        hadCustomer = false;
        accountId = null;
        saved = [];
        emit();
        SecureStore.deleteItemAsync(KEY).catch(() => undefined);
      }
      return;
    }
    hadCustomer = true;
    if (accountId === customer) return;
    accountId = customer;
    let cancelled = false;
    Promise.all([readPhone(), api.getSavedMedicines().then((r) => r.ids)])
      .then(async ([phone, account]) => {
        if (cancelled || accountId !== customer) return;
        const merged = mergeSaved(phone, account);
        const kept = merged.join() === account.join() ? account : (await api.saveSavedMedicines(merged)).ids;
        if (cancelled || accountId !== customer) return;
        saved = kept;
        loaded = true;
        emit();
        persist();
      })
      // Offline: keep the phone list and don't push it over the account's; tried again next launch.
      .catch(() => { if (accountId === customer) accountId = null; });
    return () => { cancelled = true; };
  }, [ready, customer]);
  return null;
}
