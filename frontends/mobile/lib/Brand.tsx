import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { View } from 'react-native';
import { Text } from '@/lib/T';
import { C, F, IS_DARK } from './theme';

/** Pulse N geometry, in a 120-unit square: one rounded heartbeat stroke that draws the N, plus the arrival dot. */
const PULSE_N = 'M14 64H30L40 34L70 88L80 40';

/**
 * The Nabz mark (the Pulse N). Bare, it is the stroke in `pulse` with a lavender
 * arrival dot. With `tile`, it is the app icon: mint on a midnight-navy tile.
 */
export function NabzMark({ size = 40, pulse = C.brandText, tile = false }: { size?: number; pulse?: string; tile?: boolean }) {
  if (tile) {
    return (
      <Svg width={size} height={size} viewBox="0 0 120 120">
        <Defs>
          <LinearGradient id="nabzTile" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#18264A" />
            <Stop offset="1" stopColor="#080F20" />
          </LinearGradient>
        </Defs>
        <Rect width={120} height={120} rx={27} fill="url(#nabzTile)" />
        <G transform="translate(13 13) scale(0.7833)">
          <Path d={PULSE_N} stroke="#24D6A0" strokeWidth={12} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <Circle cx={98} cy={64} r={8} fill="#A99BFF" />
        </G>
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="4 4 112 112">
      <Path d={PULSE_N} stroke={pulse} strokeWidth={12} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Circle cx={98} cy={64} r={8} fill={IS_DARK ? '#A99BFF' : '#8B7CF6'} />
    </Svg>
  );
}

export function Wordmark({ color = C.onNight, size = 26, suffix }: { color?: string; size?: number; suffix?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <NabzMark size={size + 6} tile />
      <Text style={{ fontFamily: F.heavy, fontSize: size, color, letterSpacing: 1 }}>NABZ</Text>
      {suffix ? <Text style={{ fontFamily: F.displayItalic, fontSize: size * 0.8, color: C.gold }}>{suffix}</Text> : null}
    </View>
  );
}
