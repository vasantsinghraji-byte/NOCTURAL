import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WifiOff } from 'lucide-react-native';
import { connection } from '@medrush/shared';
import { Text } from '@/lib/T';
import { api } from './api';
import { C, F, R } from './theme';

/**
 * Wraps every screen. While the app can't reach Nabz (no internet or the
 * server is down) a bar sits at the top, in the layout: it takes the status-bar
 * space itself and the screens below get a top inset of 0, so it never covers a
 * heading or a back button (QA report U01). It goes away by itself on the next
 * request that gets through; meanwhile it re-checks every 15 seconds, and
 * "Retry" checks at once.
 *
 * The bar is dark on purpose: the status-bar icons stay readable over it
 * whatever style the screen below asked for (QA report U03).
 *
 * The tree has the same shape online and offline, so the navigator below is
 * never remounted (that would lose the user's place).
 */
export function OfflineArea({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [online, setOnline] = useState(connection.isOnline());
  const [checking, setChecking] = useState(false);
  useEffect(() => connection.subscribe(setOnline), []);
  useEffect(() => connection.startRecheck(() => api.health()), []);
  const below = useMemo(() => (online ? insets : { ...insets, top: 0 }), [online, insets]);
  const retry = () => {
    setChecking(true);
    api.health().catch(() => undefined).finally(() => setChecking(false));
  };
  return (
    <View style={{ flex: 1 }}>
      {online ? null : (
        <View style={[s.bar, { paddingTop: insets.top + 6 }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <WifiOff size={16} color={AMBER} />
          <Text style={s.text}>No connection to Nabz. What you see may be out of date.</Text>
          <Pressable onPress={retry} disabled={checking} hitSlop={8} style={s.btn} accessibilityRole="button" accessibilityLabel="Retry connection">
            <Text style={s.btnText}>{checking ? 'Checking…' : 'Retry'}</Text>
          </Pressable>
        </View>
      )}
      <SafeAreaInsetsContext.Provider value={below}>
        <View style={{ flex: 1 }}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

const INK = C.wine2;
const AMBER = '#f5b94a';

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingBottom: 8, backgroundColor: INK },
  text: { flex: 1, color: '#ffffff', fontFamily: F.semi, fontSize: 13, lineHeight: 18 },
  btn: { paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: R.full, borderWidth: 1, borderColor: AMBER },
  btnText: { color: AMBER, fontFamily: F.bold, fontSize: 13 }
});
