import { useId, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { C, IS_DARK, depth } from './theme';

/**
 * Gloss was a top-edge sheen for filled buttons. The design is now flat, so it
 * draws nothing; callers keep it so a later look can return in one place.
 */
export function Gloss(_props: { radius?: number; strength?: number }) {
  // Flat design: no sheen. Kept so existing callers need no change.
  return null;
}

/**
 * An embossed tile: a white face that shades slightly toward the bottom, a
 * highlight on the top edge and a soft brand-tinted shadow below, so icons sit
 * on something you could press.
 */
export function EmbossTile({ children, size = 72, radius = 22, tint, gradient, style }: { children: ReactNode; size?: number; radius?: number; tint?: string; gradient?: { from: string; to: string }; style?: StyleProp<ViewStyle> }) {
  const id = useId().replace(/:/g, '');
  if (gradient) {
    return (
      <View style={[{ width: size, height: size, borderRadius: radius, alignItems: 'center', justifyContent: 'center', backgroundColor: gradient.to,
        boxShadow: IS_DARK ? '0 10px 20px -10px rgba(0,0,0,0.8)' : `0 12px 22px -10px ${gradient.to}` }, style]}>
        <View style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]} pointerEvents="none">
          <Svg width="100%" height="100%" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id={`vg${id}`} x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={gradient.from} />
                <Stop offset="1" stopColor={gradient.to} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={`url(#vg${id})`} />
          </Svg>
        </View>
        <Gloss radius={radius} strength={0.9} />
        {children}
      </View>
    );
  }
  const top = IS_DARK ? C.cardAlt : '#ffffff';
  const bottom = IS_DARK ? C.card : tint || '#f6eeec';
  return (
    <View style={[{ width: size, height: size, borderRadius: radius, alignItems: 'center', justifyContent: 'center', backgroundColor: top }, depth.tile, style]}>
      <View style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]} pointerEvents="none">
        <Svg width="100%" height="100%" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={`em${id}`} x1="0" y1="0" x2="0.4" y2="1">
              <Stop offset="0" stopColor={top} />
              <Stop offset="1" stopColor={bottom} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#em${id})`} />
        </Svg>
      </View>
      {children}
    </View>
  );
}
