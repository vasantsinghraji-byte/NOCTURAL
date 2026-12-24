import { useCallback, useId, useState, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { C, R, depth } from './theme';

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
 * A two-colour diagonal gradient with the same soft highlight as the brand
 * header, for offer cards. Fills its parent; put it first inside a View.
 */
export function Gradient({ from, to, radius = 0 }: { from: string; to: string; radius?: number }) {
  const id = useId().replace(/:/g, '');
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  return (
    <View style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]} pointerEvents="none"
      onLayout={(e) => { const { width: w, height: h } = e.nativeEvent.layout; setSize((p) => (p && p.w === w && p.h === h ? p : { w, h })); }}>
      {size ? <Svg width={size.w} height={size.h} preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
          <RadialGradient id={`h${id}`} cx="90%" cy="0%" r="75%">
            <Stop offset="0" stopColor="#ffffff" stopOpacity="0.26" />
            <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#g${id})`} />
        <Rect width="100%" height="100%" fill={`url(#h${id})`} />
      </Svg> : null}
    </View>
  );
}

/** Darkens the lower part of a gradient card so white labels there stay readable. */
export function Scrim({ radius = 0, strength = 0.3 }: { radius?: number; strength?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <View style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={`sc${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.3" stopColor="#000000" stopOpacity="0" />
            <Stop offset="1" stopColor="#000000" stopOpacity={strength} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#sc${id})`} />
      </Svg>
    </View>
  );
}

/**
 * The brand "mesh": a deep diagonal brand gradient lit by two soft colour
 * glows (sunset orange and violet in Nabz, lime and sky in Nabz Partner), a
 * white sheen top-right, and a faint heartbeat line across it (nabz = pulse).
 * The glows stay light enough that white text keeps its contrast. Fills its
 * parent; put it first inside a View.
 */
export function BrandGradient({ radius = 0, pulse = true }: { radius?: number; pulse?: boolean }) {
  const id = useId().replace(/:/g, '');
  // Sized from layout, not "100%": on Android a percentage-sized Svg keeps its
  // first height, so a header that grows once data loads showed a flat strip.
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  return (
    <View style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]} pointerEvents="none"
      onLayout={(e) => { const { width: w, height: h } = e.nativeEvent.layout; setSize((p) => (p && p.w === w && p.h === h ? p : { w, h })); }}>
      {size ? <Svg width={size.w} height={size.h} preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={C.brandLight} />
            <Stop offset="0.5" stopColor={C.brand} />
            <Stop offset="1" stopColor={C.brandDark} />
          </LinearGradient>
          <RadialGradient id={`a${id}`} cx="0%" cy="100%" r="70%">
            <Stop offset="0" stopColor={C.glowA} stopOpacity="0.42" />
            <Stop offset="1" stopColor={C.glowA} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id={`b${id}`} cx="100%" cy="10%" r="65%">
            <Stop offset="0" stopColor={C.glowB} stopOpacity="0.55" />
            <Stop offset="1" stopColor={C.glowB} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id={`h${id}`} cx="70%" cy="0%" r="45%">
            <Stop offset="0" stopColor="#ffffff" stopOpacity="0.18" />
            <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#g${id})`} />
        <Rect width="100%" height="100%" fill={`url(#a${id})`} />
        <Rect width="100%" height="100%" fill={`url(#b${id})`} />
        <Rect width="100%" height="100%" fill={`url(#h${id})`} />
        {/* Two soft rings top-right, echoing the logo's pin. */}
        <Circle cx={size.w - 30} cy={20} r={80} fill="none" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="18" />
        <Circle cx={size.w - 30} cy={20} r={130} fill="none" stroke="#ffffff" strokeOpacity="0.05" strokeWidth="10" />
        {pulse && size.h > 60 ? <Path d={pulsePath(size.w, size.h)} fill="none" stroke="#ffffff" strokeOpacity="0.16" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" /> : null}
      </Svg> : null}
    </View>
  );
}

/** A heartbeat trace across the lower part of a band of the given size. */
export function pulsePath(w: number, h: number): string {
  const y = Math.round(h * 0.78);
  const x = (f: number) => Math.round(w * f);
  return `M0 ${y} L${x(0.52)} ${y} L${x(0.56)} ${y - 10} L${x(0.6)} ${y + 8} L${x(0.64)} ${y - 38} L${x(0.68)} ${y + 18} L${x(0.71)} ${y} L${x(0.76)} ${y} L${x(0.79)} ${y - 7} L${x(0.82)} ${y} L${w} ${y}`;
}

/**
 * Brand header for tab screens: the gradient band from the top of the screen
 * (under the status bar) with rounded bottom corners and a soft lift. Children
 * use C.onHeader / C.onHeaderMuted for text and C.headerGlass for chips.
 */
export function BrandHeader({ children, style, bleed = 0 }: { children: ReactNode; style?: StyleProp<ViewStyle>; bleed?: number }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.wrap, depth.raised, bleed ? { marginHorizontal: -bleed } : null]}>
      <View style={[s.band, { paddingTop: insets.top + 10 }, style]}>
        <BrandGradient />
        <LightStatusBar />
        {children}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderBottomLeftRadius: R.sheet, borderBottomRightRadius: R.sheet, backgroundColor: C.brand },
  band: { paddingHorizontal: 16, paddingBottom: 18, borderBottomLeftRadius: R.sheet, borderBottomRightRadius: R.sheet, overflow: 'hidden' }
});
