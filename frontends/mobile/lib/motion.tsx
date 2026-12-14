import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, PanResponder, Pressable, StyleSheet, View, type GestureResponderHandlers, type LayoutChangeEvent, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { shouldCloseSheet } from './sheetDrag';
import { C } from './theme';

/** Light tap feedback; never throws (some devices have no vibrator). */
export const tap = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); };
export const success = () => { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); };
export const warn = () => { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined); };

// All motion here uses React Native's own Animated. Don't add react-native-reanimated:
// on RN 0.76 with the new architecture it makes every Modal open collapsed in the
// top-left corner (reanimated issue 6659). lib/motionGuard.test.ts enforces this.

// Read once at start, then kept up to date: mount animations need the answer straight away.
let reduceMotion = false;
AccessibilityInfo.isReduceMotionEnabled().then((v) => { reduceMotion = v; }).catch(() => undefined);
AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => { reduceMotion = v; });

/** Whether the person asked their phone for less movement. */
export function useReducedMotion(): boolean {
  const [v, setV] = useState(reduceMotion);
  useEffect(() => {
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setV);
    return () => sub.remove();
  }, []);
  return v;
}

export type SheetDrag = {
  handlers: GestureResponderHandlers;
  style: { transform: Array<{ translateY: Animated.Value }> };
  onLayout: (e: LayoutChangeEvent) => void;
  close: () => void;
};

/**
 * Pull a bottom sheet down by its handle to close it: it follows the finger, a
 * long pull or a flick slides it away (lib/sheetDrag.ts decides), a short pull
 * springs back. Put `style` and `onLayout` on an Animated.View around the sheet
 * and render <SheetHandle drag={…} /> at its top.
 */
export function useSheetDrag(visible: boolean, onClose: () => void): SheetDrag {
  const y = useRef(new Animated.Value(0)).current;
  const height = useRef(0);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => { if (visible) y.setValue(0); }, [visible, y]);

  const [drag] = useState<SheetDrag>(() => {
    const back = () => Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
    const close = () => Animated.timing(y, { toValue: height.current || 800, duration: 170, easing: Easing.out(Easing.quad), useNativeDriver: true })
      .start(() => closeRef.current());
    const pan = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_e, g) => y.setValue(Math.max(0, g.dy)),
      onPanResponderTerminationRequest: () => false, // a scroll view in the sheet mustn't take the drag over
      onPanResponderRelease: (_e, g) => (shouldCloseSheet(g.dy, g.vy, height.current) ? close() : back()),
      onPanResponderTerminate: back
    });
    return {
      handlers: pan.panHandlers,
      style: { transform: [{ translateY: y }] },
      onLayout: (e) => { height.current = e.nativeEvent.layout.height; },
      close
    };
  });
  return drag;
}

/** The sheet's grab bar, with a tall touch area; anything passed in (a title) can be dragged too. */
export function SheetHandle({ drag, barStyle, children }: { drag: SheetDrag; barStyle?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return (
    <View {...drag.handlers} style={{ alignSelf: 'stretch', gap: 12 }}>
      <View accessible accessibilityRole="button" accessibilityLabel="Close" accessibilityHint="Drag down or double tap to close"
        onAccessibilityTap={drag.close} style={{ alignSelf: 'stretch', alignItems: 'center', paddingVertical: 8, marginTop: -8 }}>
        <View style={barStyle ?? { width: 44, height: 5, borderRadius: 3, backgroundColor: C.faint }} />
      </View>
      {children}
    </View>
  );
}

/** Fades in on mount. */
export function FadeInView({ children, duration = 200, style }: { children: ReactNode; duration?: number; style?: StyleProp<ViewStyle> }) {
  const reduce = useReducedMotion();
  const v = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => { Animated.timing(v, { toValue: 1, duration, useNativeDriver: true }).start(); }, [v, duration]);
  return <Animated.View style={[style, { opacity: v }]}>{children}</Animated.View>;
}

/** Springs up from below on mount (cart bars, sticky buy bars). */
export function SlideUp({ children, distance = 120, style }: { children: ReactNode; distance?: number; style?: StyleProp<ViewStyle> }) {
  const reduce = useReducedMotion();
  const v = useRef(new Animated.Value(reduce ? 0 : distance)).current;
  useEffect(() => { Animated.spring(v, { toValue: 0, useNativeDriver: true, damping: 18, stiffness: 220, mass: 1 }).start(); }, [v]);
  return <Animated.View style={[style, { transform: [{ translateY: v }] }]}>{children}</Animated.View>;
}

const OUTER_KEYS = new Set([
  'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf', 'width', 'minWidth', 'maxWidth',
  'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'marginHorizontal', 'marginVertical',
  'position', 'top', 'bottom', 'left', 'right', 'zIndex'
]);

/** Pressable that springs down slightly when touched (+ haptic tick). */
export function PressScale({ children, style, onPress, haptic = true, ...rest }: PressableProps & {
  children: ReactNode; style?: StyleProp<ViewStyle>; haptic?: boolean;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 6 }).start();
  // Layout props (flex, width, margins, alignSelf…) size the touch target in its
  // parent, so they go on the Pressable; the look (colour, padding, radius…)
  // stays on the animated view. Without this, flex: 1 buttons shrank to their text.
  const flat = (StyleSheet.flatten(style) || {}) as ViewStyle & Record<string, unknown>;
  const outer: Record<string, unknown> = {};
  const inner: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(flat)) (OUTER_KEYS.has(k) ? outer : inner)[k] = v;
  if (outer.flex !== undefined || outer.flexGrow !== undefined || outer.width !== undefined || outer.alignSelf === 'stretch') inner.flexGrow = 1;
  return (
    <Pressable
      {...rest}
      style={outer as ViewStyle}
      onPressIn={() => to(0.97)}
      onPressOut={() => to(1)}
      onPress={(e) => { if (haptic) tap(); onPress?.(e); }}
    >
      <Animated.View style={[inner as ViewStyle, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

/** Shimmering placeholder block while content loads. */
export function Skeleton({ height = 16, width = '100%', radius = 10, style }: {
  height?: number; width?: number | `${number}%`; radius?: number; style?: StyleProp<ViewStyle>;
}) {
  const v = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(v, { toValue: 0.45, duration: 700, useNativeDriver: true })
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View style={[{ height, width, borderRadius: radius, backgroundColor: C.cardAlt, opacity: v }, style]} />;
}

/** Content that rises + fades in on mount (staggered with `delay`). */
export function Rise({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 420, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [v, delay]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** Expanding radar rings: the "finding your nurse" moment. */
export function Radar({ size = 240, color = C.brand, children }: { size?: number; color?: string; children?: ReactNode }) {
  const rings = [useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current];
  useEffect(() => {
    const loops = rings.map((r, i) => Animated.loop(Animated.sequence([
      Animated.delay(i * 700),
      Animated.timing(r, { toValue: 1, duration: 2100, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(r, { toValue: 0, duration: 0, useNativeDriver: true })
    ])));
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Animated.View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {rings.map((r, i) => (
        <Animated.View key={i} style={{
          position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: color,
          opacity: r.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
          transform: [{ scale: r.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] }) }]
        }} />
      ))}
      {children}
    </Animated.View>
  );
}
