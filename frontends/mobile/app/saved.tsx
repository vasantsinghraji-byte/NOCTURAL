import { useCallback, useState } from 'react';
import { RefreshControl } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import type { StorefrontItem } from '@medrush/shared';
import { api } from '@/lib/api';
import { useCart } from '@/lib/cart';
import { problem } from '@/lib/market';
import { Btn, Empty, Meta, Note, Screen, TopBar } from '@/lib/marketUI';
import { Skeleton } from '@/lib/motion';
import { ProductRow } from '@/lib/ProductRow';
import { useWishlist } from '@/lib/wishlist';
import { C } from '@/lib/theme';

/**
 * Saved medicines (hearts), with today's price and stock at the open pharmacy.
 * Prices are per store, so the list follows the store chosen in Pharmacy.
 */
export default function Saved() {
  const ids = useWishlist();
  const { storeId, cart, add, remove } = useCart();
  const [store, setStore] = useState<{ name: string; items: StorefrontItem[] } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    if (!storeId) return;
    api.getVendorStorefront(storeId)
      .then((r) => { setStore({ name: r.vendor?.name || 'this pharmacy', items: r.items }); setError(''); })
      .catch((e) => setError(problem(e).message));
  }, [storeId]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const header = <TopBar title="Saved medicines" />;
  if (ids.length === 0) {
    return (
      <Screen header={header}>
        <Empty title="Nothing saved yet" text="Tap the heart on any medicine to keep it here for next time."
          action={<Btn variant="soft" label="Browse medicines" onPress={() => router.push('/pharmacy')} />} />
      </Screen>
    );
  }
  if (!storeId) {
    return (
      <Screen header={header}>
        <Empty title="Choose a pharmacy" text={`You have ${ids.length} saved medicine${ids.length === 1 ? '' : 's'}. Open a pharmacy to see today’s prices and stock.`}
          action={<Btn label="Open Pharmacy" onPress={() => router.push('/pharmacy')} />} />
      </Screen>
    );
  }

  const byId = new Map((store?.items || []).map((it) => [it.medicine._id, it]));
  const here = ids.map((id) => byId.get(id)).filter((it): it is StorefrontItem => !!it);
  const missing = ids.length - here.length;
  const open = (id: string) => router.push({ pathname: '/product/[id]', params: { id, store: storeId, storeName: store?.name || '' } });

  return (
    <Screen header={header} refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={C.brand} />}>
      {error ? <Note>{error}</Note> : null}
      {!store && !error ? [0, 1, 2].map((i) => <Skeleton key={i} height={92} radius={18} />) : null}
      {store ? <Meta>Prices and stock at {store.name.split(' · ')[0]}</Meta> : null}
      {here.map((it) => (
        <ProductRow key={it.medicine._id} item={it} qty={cart[it.medicine._id] || 0}
          onAdd={() => add(it.medicine._id)} onRemove={() => remove(it.medicine._id)} onOpen={() => open(it.medicine._id)} />
      ))}
      {store && missing > 0 ? (
        <Note>{missing} saved medicine{missing === 1 ? ' isn’t' : 's aren’t'} sold at this pharmacy. Choose another store in Pharmacy to see {missing === 1 ? 'it' : 'them'}.</Note>
      ) : null}
      {store && here.length > 0 ? <Btn label="Go to cart" onPress={() => router.dismissTo({ pathname: '/pharmacy', params: { openCart: String(Date.now()) } })} /> : null}
    </Screen>
  );
}
