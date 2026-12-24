import { type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { C, IS_DARK } from './theme';
import { mixHex } from './color';

/**
 * Gloss was a top-edge sheen for filled buttons. The design is now flat, so it
 * draws nothing; callers keep it so a later look can return in one place.
 */
export function Gloss(_props: { radius?: number; strength?: number }) {
  return null;
}

/**
 * An icon tile, flat: a solid colour face (`gradient` gives the two colours a
 * tile used to blend; it fills with the one halfway between) or, without one, a
 * soft tinted face. No glow or bevel.
 */
export function EmbossTile({ children, size = 72, radius = 22, tint, gradient, style }: { children: ReactNode; size?: number; radius?: number; tint?: string; gradient?: { from: string; to: string }; style?: StyleProp<ViewStyle> }) {
  const face = gradient ? mixHex(gradient.from, gradient.to) : IS_DARK ? C.cardAlt : tint || C.cardAlt;
  return (
    <View style={[{ width: size, height: size, borderRadius: radius, alignItems: 'center', justifyContent: 'center', backgroundColor: face }, style]}>
      {children}
    </View>
  );
}
