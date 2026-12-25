import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import * as SecureStore from 'expo-secure-store';
import { useAuth } from './auth';
import { CART_KEY, cartOwner, decodeCarts, encodeCarts, putStoreCart, storeCounts, type StoreCarts } from './cartStore';
import { tap } from './motion';

/**
 * The medicine carts, shared by the Pharmacy tab, search and product pages.
 * One cart per pharmacy (orders are per store); `storeId` is the open one and
 * `cart` its lines. Switching store keeps every cart. Quantities are keyed by
 * medicine id; prices and names come from that store's storefront.
 */
type Lines = Record<string, number>;
interface CartState {
  storeId: string | null;
  /** The open store's lines. */
  cart: Lines;
  /** Change the open store's lines. */
  setCart: Dispatch<SetStateAction<Lines>>;
  /** Open `id`'s cart; the other carts are kept. */
  selectStore: (id: string) => void;
  add: (medicineId: string) => void;
  remove: (medicineId: string) => void;
  /** Units in the open store's cart. */
  count: number;
  /** Units per store that has a cart. */
  counts: Record<string, number>;
}

const Ctx = createContext<CartState | null>(null);
const MAX_PER_LINE = 20;
const EMPTY: Lines = {};

export function CartProvider({ children }: { children: ReactNode }) {
  const [storeId, setStoreId] = useState<string | null>(null);
  const [carts, setCarts] = useState<StoreCarts>({});

  const current = useRef<string | null>(null);
  const selectStore = useCallback((id: string) => {
    if (current.current === id) return;
    current.current = id;
    setStoreId(id);
  }, []);
  const setCart = useCallback<Dispatch<SetStateAction<Lines>>>((update) => {
    const id = current.current;
    if (!id) return;
    setCarts((cs) => {
      const prev = cs[id]?.cart || EMPTY;
      const lines = typeof update === 'function' ? update(prev) : update;
      return lines === prev ? cs : putStoreCart(cs, id, lines, Date.now());
    });
  }, []);
  const add = useCallback((id: string) => {
    tap();
    setCart((c) => ({ ...c, [id]: Math.min(MAX_PER_LINE, (c[id] || 0) + 1) }));
  }, [setCart]);
  const remove = useCallback((id: string) => {
    tap();
    setCart((c) => {
      const next = { ...c };
      if ((next[id] || 0) <= 1) delete next[id]; else next[id] -= 1;
      return next;
    });
  }, [setCart]);
  const cart = (storeId && carts[storeId]?.cart) || EMPTY;
  const counts = useMemo(() => storeCounts(carts), [carts]);
  const count = (storeId && counts[storeId]) || 0;

  // Keep the carts if Android closes the app (lib/cartStore.ts): same account, a day per store.
  const { ready, session } = useAuth();
  const owner = cartOwner(session);
  const [loadedFor, setLoadedFor] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!ready) return undefined;
    // A different account (or signed out): start empty, never show the last person's carts.
    current.current = null;
    setStoreId(null);
    setCarts({});
    if (!owner) {
      SecureStore.deleteItemAsync(CART_KEY).catch(() => undefined);
      setLoadedFor(null);
      return undefined;
    }
    let live = true;
    SecureStore.getItemAsync(CART_KEY)
      .then((raw) => {
        const saved = decodeCarts(raw, owner, Date.now());
        if (!live || !saved) return;
        // Anything added meanwhile wins over the saved lines of that store.
        setCarts((cs) => ({ ...saved.carts, ...cs }));
        if (current.current === null && saved.active) {
          current.current = saved.active;
          setStoreId(saved.active);
        }
      })
      .catch(() => undefined)
      .finally(() => { if (live) setLoadedFor(owner); });
    return () => { live = false; };
  }, [ready, owner]);
  useEffect(() => {
    // Not before the saved carts were read: saving the empty start would erase them.
    if (!owner || loadedFor !== owner) return;
    const raw = encodeCarts(owner, storeId, carts);
    (raw ? SecureStore.setItemAsync(CART_KEY, raw) : SecureStore.deleteItemAsync(CART_KEY)).catch(() => undefined);
  }, [owner, loadedFor, storeId, carts]);

  const value = useMemo(() => ({ storeId, cart, setCart, selectStore, add, remove, count, counts }), [storeId, cart, setCart, selectStore, add, remove, count, counts]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart(): CartState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useCart must be used inside <CartProvider>');
  return v;
}
