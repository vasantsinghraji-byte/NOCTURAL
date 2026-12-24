import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/lib/T';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LucideIcon } from 'lucide-react-native';
import { tap, useReducedMotion } from './motion';
import { C, F, IS_DARK } from './theme';
import { isHiddenTab } from './partnerTabs';
import { useEasyMode } from './easyMode';
import { LiveOrderStrip, STRIP_SPACE, useActiveOrder } from './activeOrder';
import { Gradient } from './BrandHeader';

/**
 * Bottom tab bar shared by the customer and partner apps: a dark dock that
 * floats above the bottom edge, with a glowing brand-colour bubble that slides
 * to the tab you pick (raspberry in Nabz, green in Nabz Partner). Every tab
 * keeps its word under the icon: icons alone are easy to misread.
 * (The file keeps its old name so the layouts don't change.)
 */
export const TAB_BAR_HEIGHT = 64;
/** Easy mode: taller dock, bigger icons and labels. */
const EASY_TAB_BAR_HEIGHT = 78;
/** Gap between the dock and the bottom edge (or the gesture bar). */
const DOCK_GAP = 10;
/** Inner padding of the dock, around the sliding bubble. */
const PAD = 6;
// The dock stays dark in both themes: the brand bubble glows on it, and the
// white active icon always has contrast.
const DOCK = IS_DARK ? '#2e2826' : '#2a2523';
const IDLE = 'rgba(255,255,255,0.62)';

/** Bottom space a tab screen leaves so its last item clears the dock. */
export function useTabBarSpace() {
  const insets = useSafeAreaInsets();
  const { easy } = useEasyMode();
  // Room for the live order strip too, so a screen's last item isn't hidden behind it.
  const { item } = useActiveOrder();
  return (easy ? EASY_TAB_BAR_HEIGHT : TAB_BAR_HEIGHT) + insets.bottom + DOCK_GAP + 12 + (item ? STRIP_SPACE : 0);
}

export function PillTabBar({ state, descriptors, emitter, navigateToTab, icons }: BottomTabBarProps & { icons: Record<string, LucideIcon> }) {
  const insets = useSafeAreaInsets();
  const { easy } = useEasyMode();
  const reduceMotion = useReducedMotion();
  const height = easy ? EASY_TAB_BAR_HEIGHT : TAB_BAR_HEIGHT;
  const { item } = useActiveOrder();
  // Tabs hidden with `href: null` aren't shown. expo-router removes `href`
  // from the options and marks hidden tabs with display: 'none' instead
  // (checking `href` let every tab through: nurses saw the pharmacy tabs).
  const routes = state.routes.filter((r) => !isHiddenTab(descriptors[r.key].options));
  const activeKey = state.routes[state.index]?.key;
  const index = routes.findIndex((r) => r.key === activeKey);

  // The bubble slides under the active tab. It jumps into place on the first
  // layout, then springs between tabs (or jumps, with reduced motion on).
  const [width, setWidth] = useState(0);
  const tabWidth = routes.length && width ? (width - PAD * 2) / routes.length : 0;
  const x = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);
  useEffect(() => {
    if (!tabWidth || index < 0) return;
    const to = index * tabWidth;
    if (!placed.current || reduceMotion) { x.setValue(to); placed.current = true; return; }
    Animated.spring(x, { toValue: to, useNativeDriver: true, speed: 14, bounciness: 6 }).start();
  }, [index, tabWidth, reduceMotion, x]);

  const radius = height / 2;
  return (
    <>
    {item ? <LiveOrderStrip item={item} bottom={height + insets.bottom + DOCK_GAP + 8} /> : null}
    <View style={[s.dock, { bottom: insets.bottom + DOCK_GAP, height, borderRadius: radius }]} accessibilityRole="tablist"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {tabWidth && index >= 0 ? (
        <Animated.View pointerEvents="none"
          style={[s.bubble, { width: tabWidth, borderRadius: radius - PAD, transform: [{ translateX: x }], boxShadow: `0 6px 18px -4px ${C.brand}` }]}>
          <Gradient from={C.brandLight} to={C.brandDark} radius={radius - PAD} />
        </Animated.View>
      ) : null}
      {routes.map((route) => {
        const focused = route.key === activeKey;
        const { options } = descriptors[route.key];
        const label = String(options.title ?? route.name);
        const onPress = () => {
          const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !e.defaultPrevented) { tap(); navigateToTab(route.key); }
        };
        return <TabButton key={route.key} icon={icons[route.name]} label={label} focused={focused} onPress={onPress} easy={easy} />;
      })}
    </View>
    </>
  );
}

function TabButton({ icon: Icon, label, focused, onPress, easy }: { icon?: LucideIcon; label: string; focused: boolean; onPress: () => void; easy?: boolean }) {
  const color = focused ? '#ffffff' : IDLE;
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={label}
      style={({ pressed }) => [s.tab, pressed && !focused && { opacity: 0.6 }]}>
      {Icon ? <Icon size={easy ? 28 : 22} color={color} strokeWidth={focused ? 2.4 : 1.8} /> : null}
      <Text style={[s.label, { color }, easy && { fontSize: 14 }, focused && { fontFamily: F.bold }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  dock: {
    position: 'absolute', left: 12, right: 12, flexDirection: 'row', padding: PAD,
    backgroundColor: DOCK, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.10)',
    boxShadow: IS_DARK ? '0 12px 28px rgba(0,0,0,0.6)' : `0 14px 30px -10px rgba(${C.tint},0.55), 0 2px 8px rgba(0,0,0,0.12)`
  },
  bubble: { position: 'absolute', top: PAD, bottom: PAD, left: PAD, overflow: 'visible' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  label: { fontFamily: F.semi, fontSize: 11 }
});
