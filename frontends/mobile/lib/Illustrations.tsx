import { memo, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

/**
 * Soft 3D illustrations for Nabz (drawn, so they stay sharp and light): the
 * medicine bottle with floating capsules for the hero, a cold-and-flu still
 * life, a delivery scooter and glossy category icons. Each shape has a lit
 * side, a shaded side and a soft floor shadow. Gradients live only inside the
 * art; screens stay flat. Real product photos replace the drawn packs where
 * the catalogue has them (lib/MedicineArt.tsx).
 */

const NAVY = '#0f1b3d';

/** A two-tone capsule, 44 x 18, drawn at the origin. */
function Capsule({ x, y, rotate = 0, scale = 1, a = 'mintA', b = '#ffffff' }: { x: number; y: number; rotate?: number; scale?: number; a?: string; b?: string }) {
  return (
    <G transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale}) translate(-22 -9)`}>
      <Path d="M9 0 H22 V18 H9 A9 9 0 0 1 9 0 Z" fill={`url(#${a})`} />
      <Path d="M22 0 H35 A9 9 0 0 1 35 18 H22 Z" fill={b} />
      <Path d="M22 0 H35 A9 9 0 0 1 35 18 H22 Z" fill="url(#capShade)" />
      <Rect x={6} y={3} width={30} height={3.2} rx={1.6} fill="#ffffff" opacity={0.55} />
    </G>
  );
}

function SharedDefs() {
  return (
    <>
      <LinearGradient id="mintA" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor="#5fe8b6" />
        <Stop offset="1" stopColor="#0a9466" />
      </LinearGradient>
      <LinearGradient id="capShade" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor="#ffffff" stopOpacity={0} />
        <Stop offset="1" stopColor="#9fb0c8" stopOpacity={0.45} />
      </LinearGradient>
      <LinearGradient id="blueA" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor="#7fb0ff" />
        <Stop offset="1" stopColor="#2f62e0" />
      </LinearGradient>
    </>
  );
}

/** Hero art: a white bottle with a mint cap and cross, capsules floating around it. */
export const MedBottleArt = memo(function MedBottleArt({ size = 150 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 200 200" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <SharedDefs />
        <LinearGradient id="body" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#ffffff" />
          <Stop offset="0.55" stopColor="#f1f4fa" />
          <Stop offset="1" stopColor="#c9d3e3" />
        </LinearGradient>
        <LinearGradient id="cap" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#4fe0ad" />
          <Stop offset="1" stopColor="#08855c" />
        </LinearGradient>
        <LinearGradient id="cross" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#3ddc9f" />
          <Stop offset="1" stopColor="#08855c" />
        </LinearGradient>
      </Defs>
      <Ellipse cx={104} cy={184} rx={54} ry={8} fill={NAVY} opacity={0.12} />
      <Capsule x={36} y={128} rotate={32} scale={0.85} />
      {/* bottle */}
      <Rect x={54} y={66} width={96} height={112} rx={24} fill="url(#body)" />
      <Rect x={64} y={80} width={9} height={84} rx={4.5} fill="#ffffff" opacity={0.95} />
      <Rect x={68} y={54} width={68} height={18} rx={6} fill="#dde4ef" />
      <Rect x={60} y={22} width={84} height={38} rx={13} fill="url(#cap)" />
      {[72, 82, 92, 102, 112, 122, 132].map((x) => <Rect key={x} x={x} y={28} width={2.4} height={28} rx={1.2} fill="#000000" opacity={0.08} />)}
      <Rect x={66} y={26} width={72} height={6} rx={3} fill="#ffffff" opacity={0.35} />
      {/* label with the cross */}
      <Rect x={64} y={98} width={76} height={60} rx={14} fill="#e6faf2" />
      <Rect x={95} y={108} width={14} height={40} rx={4} fill="url(#cross)" />
      <Rect x={82} y={121} width={40} height={14} rx={4} fill="url(#cross)" />
      <Rect x={97} y={110} width={4} height={14} rx={2} fill="#ffffff" opacity={0.45} />
      {/* floating capsules and a sparkle */}
      <Capsule x={164} y={56} rotate={-38} />
      <Capsule x={170} y={150} rotate={18} scale={0.7} a="blueA" />
      <Circle cx={30} cy={60} r={4} fill="#8b7cf6" opacity={0.5} />
      <Circle cx={176} cy={108} r={3} fill="#2fd39a" opacity={0.6} />
    </Svg>
  );
});

/** Seasonal art: a thermometer leaning on a mug of hot tea, with two tablets. */
export const ColdFluArt = memo(function ColdFluArt({ width = 150 }: { width?: number }) {
  return (
    <Svg width={width} height={width * 0.75} viewBox="0 0 200 150" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <LinearGradient id="mug" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#ffd27a" />
          <Stop offset="1" stopColor="#d9962a" />
        </LinearGradient>
        <LinearGradient id="bulb" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#ff8a8a" />
          <Stop offset="1" stopColor="#dc2626" />
        </LinearGradient>
        <LinearGradient id="glass" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#ffffff" />
          <Stop offset="1" stopColor="#dfe5f0" />
        </LinearGradient>
      </Defs>
      <Ellipse cx={120} cy={138} rx={70} ry={7} fill={NAVY} opacity={0.12} />
      {/* steam */}
      <Path d="M122 40 q-8 -10 0 -20 q8 -10 0 -20" stroke="#ffffff" strokeWidth={4} fill="none" strokeLinecap="round" opacity={0.8} />
      <Path d="M140 42 q-7 -9 0 -18 q7 -9 0 -18" stroke="#ffffff" strokeWidth={3.5} fill="none" strokeLinecap="round" opacity={0.6} />
      {/* mug */}
      <Path d="M168 70 q24 0 24 22 q0 22 -24 22" stroke="#d9962a" strokeWidth={9} fill="none" strokeLinecap="round" />
      <Rect x={98} y={52} width={72} height={82} rx={16} fill="url(#mug)" />
      <Ellipse cx={134} cy={55} rx={34} ry={7} fill="#8a4b20" />
      <Rect x={107} y={64} width={8} height={56} rx={4} fill="#ffffff" opacity={0.35} />
      {/* thermometer */}
      <G transform="translate(30 22) rotate(-28)">
        <Rect x={0} y={0} width={18} height={104} rx={9} fill="url(#glass)" stroke="#cdd5e3" strokeWidth={1.5} />
        <Rect x={7} y={36} width={4} height={62} rx={2} fill="#ef4444" />
        {[14, 24, 34, 44, 54, 64].map((y) => <Rect key={y} x={3} y={y} width={5} height={1.6} rx={0.8} fill="#9aa6bd" />)}
        <Circle cx={9} cy={104} r={12} fill="url(#bulb)" />
        <Circle cx={5} cy={100} r={3.5} fill="#ffffff" opacity={0.55} />
        <Rect x={3} y={4} width={3} height={50} rx={1.5} fill="#ffffff" opacity={0.9} />
      </G>
      {/* tablets */}
      <Ellipse cx={58} cy={134} rx={13} ry={6} fill="#ffffff" />
      <Rect x={47} y={133} width={22} height={1.6} rx={0.8} fill="#cdd5e3" />
      <Ellipse cx={82} cy={138} rx={9} ry={4.5} fill="#bdf3dc" />
    </Svg>
  );
});

/** Order tracking art: a mint scooter with a delivery box, motion lines behind. */
export const ScooterArt = memo(function ScooterArt({ width = 160 }: { width?: number }) {
  return (
    <Svg width={width} height={width * 0.7} viewBox="0 0 200 140" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <LinearGradient id="scoot" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#4fe0ad" />
          <Stop offset="1" stopColor="#08855c" />
        </LinearGradient>
        <LinearGradient id="box" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#3ddc9f" />
          <Stop offset="1" stopColor="#05603f" />
        </LinearGradient>
      </Defs>
      <Ellipse cx={108} cy={130} rx={74} ry={6} fill="#000000" opacity={0.14} />
      {[44, 58, 72].map((y, i) => <Rect key={y} x={8 + i * 6} y={y} width={30 - i * 6} height={4} rx={2} fill="#ffffff" opacity={0.35} />)}
      {/* box */}
      <Rect x={46} y={46} width={46} height={40} rx={8} fill="url(#box)" />
      <Rect x={65} y={54} width={8} height={24} rx={2} fill="#ffffff" />
      <Rect x={57} y={62} width={24} height={8} rx={2} fill="#ffffff" />
      {/* body */}
      <Path d="M50 92 h62 l18 -34 h14 l-16 40 q-4 12 -18 12 h-56 q-8 0 -8 -8 z" fill="url(#scoot)" />
      <Path d="M138 58 l10 -26" stroke="#0f1b3d" strokeWidth={6} strokeLinecap="round" />
      <Rect x={140} y={26} width={22} height={7} rx={3.5} fill="#0f1b3d" />
      {/* rider */}
      <Circle cx={112} cy={30} r={13} fill="url(#scoot)" />
      <Rect x={104} y={26} width={18} height={7} rx={3.5} fill="#0f1b3d" opacity={0.85} />
      <Path d="M104 44 q8 -4 16 0 l6 30 h-22 z" fill="#2fd39a" />
      <Path d="M120 50 l20 10" stroke="#2fd39a" strokeWidth={7} strokeLinecap="round" />
      {/* wheels */}
      {[64, 140].map((cx) => (
        <G key={cx}>
          <Circle cx={cx} cy={114} r={15} fill="#0f1b3d" />
          <Circle cx={cx} cy={114} r={6} fill="#cfd6e4" />
        </G>
      ))}
    </Svg>
  );
});

export type CategoryKind = 'medicines' | 'wellness' | 'essentials' | 'personal' | 'lab' | 'nurse' | 'physio' | 'rx';

/** Glossy 3D category icons (64 x 64). */
export const CategoryArt = memo(function CategoryArt({ kind, size = 44 }: { kind: CategoryKind; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <SharedDefs />
        <LinearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={CAT[kind][0]} />
          <Stop offset="1" stopColor={CAT[kind][1]} />
        </LinearGradient>
      </Defs>
      <Ellipse cx={32} cy={58} rx={18} ry={3.5} fill={NAVY} opacity={0.1} />
      {SHAPES[kind]}
    </Svg>
  );
});

const CAT: Record<CategoryKind, [string, string]> = {
  medicines: ['#7fb0ff', '#2f62e0'],
  wellness: ['#6ee7a8', '#15994f'],
  essentials: ['#ffbe7a', '#f0701a'],
  personal: ['#b9a3ff', '#7346e8'],
  lab: ['#5eead4', '#0f8a7e'],
  nurse: ['#ff9ab0', '#e0345d'],
  physio: ['#93c5fd', '#5b6cf0'],
  rx: ['#5fe8b6', '#08855c']
};

const GLOSS = <Ellipse cx={22} cy={18} rx={9} ry={4} fill="#ffffff" opacity={0.45} />;

const SHAPES: Record<CategoryKind, ReactElement> = {
  medicines: (
    <G transform="translate(32 30) rotate(-40) translate(-24 -10)">
      <Path d="M10 0 H24 V20 H10 A10 10 0 0 1 10 0 Z" fill="url(#g)" />
      <Path d="M24 0 H38 A10 10 0 0 1 38 20 H24 Z" fill="#ffffff" />
      <Path d="M24 0 H38 A10 10 0 0 1 38 20 H24 Z" fill="url(#capShade)" />
      <Rect x={6} y={3.5} width={32} height={3.5} rx={1.75} fill="#ffffff" opacity={0.55} />
    </G>
  ),
  wellness: (
    <G>
      <Path d="M32 54 C14 42 8 32 8 23 C8 15 14 10 21 10 C26 10 30 13 32 17 C34 13 38 10 43 10 C50 10 56 15 56 23 C56 32 50 42 32 54 Z" fill="url(#g)" />
      <Path d="M33 16 C34 8 40 4 47 5 C46 12 41 16 33 16 Z" fill="#a7f3c8" />
      {GLOSS}
    </G>
  ),
  essentials: (
    <G transform="translate(32 32) rotate(-35) translate(-27 -11)">
      <Rect x={0} y={0} width={54} height={22} rx={11} fill="url(#g)" />
      <Rect x={18} y={3} width={18} height={16} rx={4} fill="#ffe2c4" />
      {[22, 27, 32].map((x) => <Circle key={x} cx={x} cy={11} r={1.3} fill="#e8913f" />)}
      <Rect x={5} y={4} width={9} height={3} rx={1.5} fill="#ffffff" opacity={0.5} />
    </G>
  ),
  personal: (
    <G>
      <Rect x={20} y={6} width={14} height={6} rx={2} fill="#5b3cc4" />
      <Rect x={30} y={7} width={12} height={4} rx={2} fill="#5b3cc4" />
      <Rect x={23} y={11} width={8} height={8} rx={2} fill="#cdbfff" />
      <Rect x={14} y={18} width={26} height={36} rx={9} fill="url(#g)" />
      <Rect x={18} y={30} width={18} height={12} rx={4} fill="#ffffff" opacity={0.85} />
      <Rect x={17} y={21} width={4} height={26} rx={2} fill="#ffffff" opacity={0.4} />
    </G>
  ),
  lab: (
    <G>
      <Path d="M25 8 H39 V22 L52 46 Q55 54 46 54 H18 Q9 54 12 46 L25 22 Z" fill="#eafaf7" stroke="#bfe9e2" strokeWidth={1.5} />
      <Path d="M17 40 H47 L50 46 Q52 52 46 52 H18 Q12 52 14 46 Z" fill="url(#g)" />
      <Rect x={23} y={6} width={18} height={5} rx={2.5} fill="#0f8a7e" />
      <Circle cx={28} cy={46} r={2} fill="#ffffff" opacity={0.7} />
      <Rect x={27} y={14} width={3} height={22} rx={1.5} fill="#ffffff" opacity={0.8} />
    </G>
  ),
  nurse: (
    <G transform="translate(32 32) rotate(-45) translate(-8 -26)">
      <Rect x={6} y={0} width={4} height={8} rx={1} fill="#9aa6bd" />
      <Rect x={0} y={8} width={16} height={4} rx={2} fill="#7a869d" />
      <Rect x={2} y={12} width={12} height={30} rx={4} fill="url(#g)" />
      <Rect x={4} y={15} width={3} height={22} rx={1.5} fill="#ffffff" opacity={0.5} />
      <Rect x={7} y={42} width={2} height={10} rx={1} fill="#9aa6bd" />
    </G>
  ),
  physio: (
    <G>
      <Circle cx={32} cy={13} r={7} fill="url(#g)" />
      <Path d="M32 22 V38 M32 26 L18 20 M32 26 L46 20 M32 38 L22 52 M32 38 L42 52" stroke="url(#g)" strokeWidth={7} strokeLinecap="round" fill="none" />
      <Circle cx={29} cy={10} r={2.2} fill="#ffffff" opacity={0.6} />
    </G>
  ),
  rx: (
    <G>
      <Rect x={14} y={6} width={36} height={48} rx={8} fill="#ffffff" stroke="#d5dbe7" strokeWidth={1.5} />
      <Rect x={20} y={14} width={24} height={4} rx={2} fill="url(#g)" />
      <Rect x={20} y={24} width={18} height={3} rx={1.5} fill="#cfd6e4" />
      <Rect x={20} y={31} width={22} height={3} rx={1.5} fill="#cfd6e4" />
      <Circle cx={44} cy={46} r={10} fill="url(#g)" />
      <Path d="M39 46 l3.5 3.5 l6.5 -7" stroke="#ffffff" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </G>
  )
};

export type SoftTone = 'mint' | 'lavender' | 'sky' | 'peach' | 'night';
const SOFT: Record<SoftTone, { light: [string, string]; dark: [string, string] }> = {
  mint: { light: ['#e3faf0', '#bdeed8'], dark: ['#123d36', '#0d2a2b'] },
  lavender: { light: ['#efecff', '#d9d2ff'], dark: ['#252552', '#1a1b3d'] },
  sky: { light: ['#e6f2ff', '#cfe4ff'], dark: ['#15304f', '#10213b'] },
  peach: { light: ['#fff1e6', '#ffdcc2'], dark: ['#3d2a1c', '#2b1e17'] },
  // Always dark (white text): the live order hero.
  night: { light: ['#0f4a3f', '#0f1b3d'], dark: ['#0f4a3f', '#0f1b3d'] }
};

/** A soft diagonal wash for hero and offer cards. Fills its parent (put it first); the parent clips the corners. */
export function SoftBg({ tone, dark }: { tone: SoftTone; dark: boolean }) {
  const [a, b] = SOFT[tone][dark ? 'dark' : 'light'];
  return (
    // The wrapper fills the card's border box. A bare absolute Svg sized "100%" resolves against the
    // padded content box on Android and falls short by the card's padding.
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
    <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id="soft" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={a} />
          <Stop offset="1" stopColor={b} />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={100} height={100} fill="url(#soft)" />
      <Circle cx={92} cy={8} r={30} fill="#ffffff" opacity={dark ? 0.04 : 0.35} />
    </Svg>
    </View>
  );
}
