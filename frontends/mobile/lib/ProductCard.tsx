import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Heart, Plus } from 'lucide-react-native';
import { Text } from './T';
import { MedicineArt } from './MedicineArt';
import { inr } from './market';
import { C, F, R, depth } from './theme';
import { toggleWishlist, useSaved } from './wishlist';

/**
 * A medicine card for the horizontal rails (Home deals, order again): the
 * photo or drawn pack on a soft tile, the discount, a heart, name and pack,
 * price with MRP, and a round add button.
 */
function ProductCardInner({ id, name, form, category, pack, image, price, mrp, rx, onPress, onAdd, width = 150 }: {
  id: string; name: string; form?: string; category?: string; pack?: string; image?: string; price: number; mrp?: number; rx?: boolean;
  onPress?: () => void; onAdd: () => void; width?: number;
}) {
  const off = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
  const saved = useSaved(id);
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={`${name}, ${inr(price)}`}
      style={({ pressed }) => [s.card, { width }, pressed && { transform: [{ scale: 0.98 }] }]}>
      <View style={s.img}>
        <MedicineArt name={name} form={form} category={category} image={image} height={100} style={StyleSheet.absoluteFill} />
        {off >= 5 ? <View style={s.off}><Text style={s.offText}>{off}% OFF</Text></View> : null}
        <Pressable onPress={() => toggleWishlist(id)} hitSlop={8} style={s.heart} accessibilityRole="button"
          accessibilityState={{ selected: saved }} accessibilityLabel={saved ? `Remove ${name} from saved` : `Save ${name}`}>
          <Heart size={15} color={saved ? C.rose : C.muted} fill={saved ? C.rose : 'transparent'} strokeWidth={2.2} />
        </Pressable>
      </View>
      <Text style={s.name} numberOfLines={2}>{name}</Text>
      <Text style={s.pack} numberOfLines={1}>{rx ? 'Prescription needed' : pack || ' '}</Text>
      <View style={s.row}>
        <View style={{ flexShrink: 1 }}>
          <Text style={s.price}>{inr(price)}</Text>
          {off >= 5 ? <Text style={s.mrp}>{inr(mrp as number)}</Text> : <Text style={s.mrp}> </Text>}
        </View>
        <Pressable onPress={onAdd} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Add ${name}`}
          style={({ pressed }) => [s.add, pressed && { transform: [{ scale: 0.9 }] }]}>
          <Plus size={18} color={C.onCta} strokeWidth={2.6} />
        </Pressable>
      </View>
    </Pressable>
  );
}

export const ProductCard = memo(ProductCardInner);

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: R.lg, padding: 8, ...depth.card },
  img: { height: 100, borderRadius: R.md, overflow: 'hidden', backgroundColor: C.cardAlt },
  off: { position: 'absolute', top: 6, left: 6, backgroundColor: C.mint, borderRadius: R.full, paddingHorizontal: 7, paddingVertical: 2 },
  offText: { color: '#ffffff', fontFamily: F.heavy, fontSize: 10, letterSpacing: 0.3 },
  heart: { position: 'absolute', top: 6, right: 6, width: 28, height: 28, borderRadius: 14, backgroundColor: C.glass, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: F.bold, fontSize: 13.5, lineHeight: 18, color: C.ink, marginTop: 8, minHeight: 36, paddingHorizontal: 2 },
  pack: { fontFamily: F.medium, fontSize: 11.5, color: C.muted, marginTop: 1, paddingHorizontal: 2 },
  row: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 6, paddingHorizontal: 2 },
  price: { fontFamily: F.display, fontSize: 17, color: C.ink },
  mrp: { fontFamily: F.medium, fontSize: 11, color: C.muted, textDecorationLine: 'line-through' },
  add: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.cta, alignItems: 'center', justifyContent: 'center', ...depth.button }
});
