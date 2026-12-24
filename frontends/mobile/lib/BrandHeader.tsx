import { useCallback, useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { C, R } from './theme';
import { mixHex } from './color';

export { mixHex };

/**
 * White status-bar icons while a brand header is on screen. Only the focused
 * screen renders it, so going back to (or pushing) a light screen drops the
 * entry and the root's dark icons return.
 */
export function LightStatusBar() {
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  return focused ? <StatusBar style="light" /> : null;
}

/**
 * A flat colour fill (the design is flat, like quick-commerce apps: no meshes,
 * glows or sheens). Takes the two colours a card used to blend and fills with
 * the one halfway between. Fills its parent; put it first inside a View.
 */
export function Gradient({ from, to, radius = 0 }: { from: string; to: string; radius?: number }) {
  return <View style={[StyleSheet.absoluteFill, { borderRadius: radius, backgroundColor: mixHex(from, to) }]} pointerEvents="none" />;
}

/** Kept for callers; the flat design has no darkening overlay. */
export function Scrim(_props: { radius?: number; strength?: number }) {
  return null;
}

/** The brand band: solid brand colour. Fills its parent; put it first inside a View. */
export function BrandGradient({ radius = 0 }: { radius?: number; pulse?: boolean }) {
  return <View style={[StyleSheet.absoluteFill, { borderRadius: radius, backgroundColor: C.brand }]} pointerEvents="none" />;
}

/**
 * Brand header for tab screens: the gradient band from the top of the screen
 * (under the status bar) with rounded bottom corners and a soft lift. Children
 * use C.onHeader / C.onHeaderMuted for text and C.headerGlass for chips.
 */
export function BrandHeader({ children, style, bleed = 0 }: { children: ReactNode; style?: StyleProp<ViewStyle>; bleed?: number }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.wrap, bleed ? { marginHorizontal: -bleed } : null]}>
      <View style={[s.band, { paddingTop: insets.top + 10 }, style]}>
        <BrandGradient />
        <LightStatusBar />
        {children}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderBottomLeftRadius: R.xl, borderBottomRightRadius: R.xl, backgroundColor: C.brand },
  band: { paddingHorizontal: 16, paddingBottom: 18, borderBottomLeftRadius: R.xl, borderBottomRightRadius: R.xl, overflow: 'hidden' }
});
