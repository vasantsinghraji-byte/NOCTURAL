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
import { IS_PARTNER_APP } from './variant';

/**
 * Bottom tab bar shared by the customer and partner apps: a capsule that
 * floats above the bottom edge, with a bubble that slides to the tab you pick.
 * Nabz: a frosted white (midnight in dark mode) dock, mint active tab and a
 * raised mint cart button in the middle (`center`). Nabz Partner: a dark dock
 * with a solid green bubble. Every tab keeps its word under the icon.
 * (The file keeps its old name so the layouts don't change.)
 */
export const TAB_BAR_HEIGHT = 64;
/** Easy mode: taller dock, bigger icons and labels. */
const EASY_TAB_BAR_HEIGHT = 78;
/** Gap between the dock and the bottom edge (or the gesture bar). */
const DOCK_GAP = 10;
/** Inner padding of the dock, around the sliding bubble. */
const PAD = 6;
/** The raised centre button. A negative top margin lifts it ~12 pt over the dock's top edge (Android only takes touches inside the dock, so it rises only a little). */
const CENTER = 60;
const LIFT = 28;

const LOOK = IS_PARTNER_APP
  ? { dock: IS_DARK ? C.cardAlt : C.wine2, border: 'rgba(255,255,255,0.10)', bubble: C.brand, idle: 'rgba(255,255,255,0.62)', active: '#ffffff' }
  : { dock: C.glass, border: C.glassBorder, bubble: C.brandSoft, idle: C.muted, active: IS_DARK ? C.brandSoftInk : C.brand };

/** Bottom space a tab screen leaves so its last item clears the dock. */
export function useTabBarSpace() {
  const insets = useSafeAreaInsets();
  const { easy } = useEasyMode();
  // Room for the live order strip too, so a screen's last item isn't hidden behind it.
  const { item } = useActiveOrder();
  return (easy ? EASY_TAB_BAR_HEIGHT : TAB_BAR_HEIGHT) + insets.bottom + DOCK_GAP + 12 + (item ? STRIP_SPACE : 0);
}

/** The raised middle button (Nabz: the cart). `onPress` replaces the plain tab switch. */
export type CenterTab = { name: string; icon: LucideIcon; label: string; badge?: number; onPress?: () => void };

export function PillTabBar({ state, descriptors, emitter, navigateToTab, icons, center }: BottomTabBarProps & { icons: Record<string, LucideIcon>; center?: CenterTab }) {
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
  const onCenter = !!center && routes[index]?.name === center.name;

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
    <View style={[s.dock, { bottom: insets.bottom + DOCK_GAP, height, borderRadius: radius, backgroundColor: LOOK.dock, borderColor: LOOK.border }]} accessibilityRole="tablist"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {tabWidth && index >= 0 && !onCenter ? (
        <Animated.View pointerEvents="none"
          style={[s.bubble, { width: tabWidth, borderRadius: radius - PAD, backgroundColor: LOOK.bubble, transform: [{ translateX: x }] }]} />
      ) : null}
      {routes.map((route) => {
        const focused = route.key === activeKey;
        const { options } = descriptors[route.key];
        const label = String(options.title ?? route.name);
        const isCenter = !!center && route.name === center.name;
        const onPress = () => {
          const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (e.defaultPrevented) return;
          if (isCenter && center?.onPress) { tap(); center.onPress(); return; }
          if (!focused) { tap(); navigateToTab(route.key); }
        };
        if (isCenter && center) return <CenterButton key={route.key} tab={center} focused={focused} onPress={onPress} />;
        return <TabButton key={route.key} icon={icons[route.name]} label={label} focused={focused} onPress={onPress} easy={easy} />;
      })}
    </View>
    </>
  );
}

function TabButton({ icon: Icon, label, focused, onPress, easy }: { icon?: LucideIcon; label: string; focused: boolean; onPress: () => void; easy?: boolean }) {
  const color = focused ? LOOK.active : LOOK.idle;
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={label}
      style={({ pressed }) => [s.tab, pressed && !focused && { opacity: 0.6 }]}>
      {Icon ? <Icon size={easy ? 28 : 22} color={color} strokeWidth={focused ? 2.4 : 1.8} /> : null}
      <Text style={[s.label, { color }, easy && { fontSize: 14 }, focused && { fontFamily: F.bold }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>{label}</Text>
    </Pressable>
  );
}

/** The raised mint circle in the middle of the dock, with a count badge that pops when the count grows. */
function CenterButton({ tab, focused, onPress }: { tab: CenterTab; focused: boolean; onPress: () => void }) {
  const Icon = tab.icon;
  const badge = tab.badge || 0;
  const label = badge ? `${tab.label}, ${badge} item${badge === 1 ? '' : 's'}` : tab.label;
  const pop = useRef(new Animated.Value(1)).current;
  const last = useRef(badge);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (badge > last.current && !reduceMotion) {
      Animated.sequence([
        Animated.timing(pop, { toValue: 1.14, duration: 110, useNativeDriver: true }),
        Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 10 })
      ]).start();
    }
    last.current = badge;
  }, [badge, pop, reduceMotion]);
  return (
    <View style={s.tab}>
      <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={label} hitSlop={6}
        style={({ pressed }) => [s.centerHit, pressed && { transform: [{ scale: 0.94 }] }]}>
        <Animated.View style={[s.center, focused && s.centerOn, { transform: [{ scale: pop }] }]}>
          <Icon size={26} color="#ffffff" strokeWidth={2.2} />
          {badge ? (
            <View style={s.badge}><Text style={s.badgeText} maxFontSizeMultiplier={1.2}>{badge > 99 ? '99+' : badge}</Text></View>
          ) : null}
        </Animated.View>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  dock: {
    position: 'absolute', left: 14, right: 14, flexDirection: 'row', padding: PAD, borderWidth: 1,
    boxShadow: IS_PARTNER_APP
      ? (IS_DARK ? '0 12px 28px rgba(0,0,0,0.6)' : '0 6px 18px -6px rgba(0,0,0,0.28)')
      : (IS_DARK ? '0 14px 30px -8px rgba(0,0,0,0.7)' : `0 12px 28px -10px rgba(${C.inkRgb},0.22), 0 2px 6px rgba(${C.inkRgb},0.06)`)
  },
  bubble: { position: 'absolute', top: PAD, bottom: PAD, left: PAD },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  label: { fontFamily: F.semi, fontSize: 11 },
  centerHit: { marginTop: -LIFT, alignItems: 'center', justifyContent: 'center' },
  center: {
    width: CENTER, height: CENTER, borderRadius: CENTER / 2, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center',
    borderWidth: 4, borderColor: C.bg,
    boxShadow: IS_DARK ? '0 10px 22px -6px rgba(0,0,0,0.7)' : `0 10px 20px -6px rgba(${C.tint},0.45)`
  },
  centerOn: { backgroundColor: C.brandDark },
  // Coral count badge with dark text (white on coral is too faint).
  badge: {
    position: 'absolute', top: -4, right: -4, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5,
    backgroundColor: C.coral, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: C.bg
  },
  badgeText: { color: '#1a0d00', fontFamily: F.heavy, fontSize: 11 }
});
