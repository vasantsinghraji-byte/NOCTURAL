import { StyleSheet, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { Text } from './T';
import { PressScale } from './motion';
import { Gradient, Scrim } from './BrandHeader';
import { C, F, IS_DARK, R, SERVICE_GRADIENTS, type ServiceGradient } from './theme';

/**
 * A service card for a bento grid (Home, Care): a vivid gradient with a glass
 * icon chip, a big faint icon as art, an optional coral badge and a white label.
 * `big` spans the row with a subtitle; `stack` is the short form used when large
 * text puts the small tiles in a column.
 */
export function BentoTile({ icon: Icon, label, sub, badge, look, big, stack, onPress }: {
  icon: LucideIcon; label: string; sub?: string; badge?: string; look: ServiceGradient; big?: boolean; stack?: boolean; onPress: () => void;
}) {
  const g = SERVICE_GRADIENTS[look];
  const glow = IS_DARK ? '0 12px 24px -12px rgba(0,0,0,0.8)' : `0 16px 28px -14px ${g.to}`;
  return (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={[label, sub, badge].filter(Boolean).join(', ')}
      style={[s.tile, big ? s.big : stack ? s.stacked : s.small, { boxShadow: glow }]}>
      <Gradient from={g.from} to={g.to} radius={R.xl} />
      <Scrim radius={R.xl} />
      <View style={s.art} pointerEvents="none"><Icon size={big ? 128 : 88} color="#ffffff" strokeWidth={1.2} /></View>
      <View style={[s.icon, big && s.iconBig]}><Icon size={big ? 26 : 22} color="#ffffff" strokeWidth={2.2} /></View>
      {badge ? <View style={s.badge}><Text style={s.badgeText}>{badge}</Text></View> : null}
      <View style={{ marginTop: 'auto' }}>
        <Text style={[s.label, big && s.labelBig]} maxFontSizeMultiplier={1.5}>{label}</Text>
        {sub ? <Text style={s.sub} maxFontSizeMultiplier={1.5}>{sub}</Text> : null}
      </View>
    </PressScale>
  );
}

const s = StyleSheet.create({
  tile: { borderRadius: R.xl, padding: 14, gap: 10, overflow: 'hidden', backgroundColor: C.brand },
  big: { minHeight: 136, paddingRight: 22 },
  small: { flex: 1, minHeight: 142 },
  stacked: { minHeight: 96 },
  art: { position: 'absolute', right: -20, bottom: -24, opacity: 0.2, transform: [{ rotate: '-14deg' }] },
  icon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.22)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.38)' },
  iconBig: { width: 52, height: 52, borderRadius: 18 },
  badge: { position: 'absolute', top: 12, right: 12, backgroundColor: C.coral, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontFamily: F.heavy, fontSize: 11, letterSpacing: 0.4, color: C.wine2 },
  label: { fontFamily: F.display, fontSize: 16, lineHeight: 20, color: '#ffffff', letterSpacing: -0.2 },
  labelBig: { fontSize: 25, lineHeight: 29, letterSpacing: -0.6 },
  sub: { fontFamily: F.medium, fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.94)', marginTop: 3, maxWidth: '78%' }
});
