import { StyleSheet, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { Text } from './T';
import { PressScale } from './motion';
import { mixHex } from './BrandHeader';
import { C, F, IS_DARK, R, SERVICE_GRADIENTS, type ServiceGradient } from './theme';

/** Flat pastel faces per look (light theme); dark theme uses the card colour. */
const PASTEL: Record<ServiceGradient, string> = { brand: C.brandSoft, teal: '#dcf4f0', sunset: '#ffeadb', violet: '#ece5ff', sky: '#e0efff', ink: C.cardAlt };

/**
 * A service card for a bento grid (Home, Care), flat like quick-commerce apps:
 * a pastel face with a solid colour icon chip, a big faint icon as art, an
 * optional badge and a dark label. The big tile is solid brand with white text.
 * `big` spans the row with a subtitle; `stack` is the short form used when large
 * text puts the small tiles in a column.
 */
export function BentoTile({ icon: Icon, label, sub, badge, look, big, stack, onPress }: {
  icon: LucideIcon; label: string; sub?: string; badge?: string; look: ServiceGradient; big?: boolean; stack?: boolean; onPress: () => void;
}) {
  const g = SERVICE_GRADIENTS[look];
  const solid = mixHex(g.from, g.to);
  const face = big ? C.brand : IS_DARK ? C.card : PASTEL[look];
  const ink = big ? '#ffffff' : C.ink;
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={[label, sub, badge].filter(Boolean).join(', ')}
      style={[s.tile, big ? s.big : stack ? s.stacked : s.small, { backgroundColor: face }]}>
      <View style={[s.art, { opacity: big ? 0.16 : 0.12 }]} pointerEvents="none"><Icon size={big ? 128 : 88} color={big ? '#ffffff' : solid} strokeWidth={1.4} /></View>
      <View style={[s.icon, big ? s.iconBig : { backgroundColor: solid }]}><Icon size={big ? 26 : 22} color={big ? C.brand : '#ffffff'} strokeWidth={2.2} /></View>
      {badge ? <View style={s.badge}><Text style={s.badgeText}>{badge}</Text></View> : null}
      <View style={{ marginTop: 'auto' }}>
        <Text style={[s.label, { color: ink }, big && s.labelBig]} maxFontSizeMultiplier={1.5}>{label}</Text>
        {sub ? <Text style={[s.sub, { color: big ? 'rgba(255,255,255,0.92)' : C.inkSoft }]} maxFontSizeMultiplier={1.5}>{sub}</Text> : null}
      </View>
    </PressScale>
  );
}

const s = StyleSheet.create({
  tile: { borderRadius: R.xl, padding: 14, gap: 10, overflow: 'hidden' },
  big: { minHeight: 136, paddingRight: 22 },
  small: { flex: 1, minHeight: 142 },
  stacked: { minHeight: 96 },
  art: { position: 'absolute', right: -20, bottom: -24, transform: [{ rotate: '-14deg' }] },
  icon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  iconBig: { width: 52, height: 52, borderRadius: 18, backgroundColor: '#ffffff' },
  badge: { position: 'absolute', top: 12, right: 12, backgroundColor: C.coral, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontFamily: F.heavy, fontSize: 11, letterSpacing: 0.4, color: C.wine2 },
  label: { fontFamily: F.display, fontSize: 16, lineHeight: 20, letterSpacing: -0.2 },
  labelBig: { fontSize: 25, lineHeight: 29, letterSpacing: -0.6 },
  sub: { fontFamily: F.medium, fontSize: 13, lineHeight: 18, marginTop: 3, maxWidth: '78%' }
});
