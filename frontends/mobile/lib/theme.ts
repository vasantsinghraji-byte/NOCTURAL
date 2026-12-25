import { Appearance, StyleSheet, type ViewStyle } from 'react-native';
import { IS_PARTNER_APP } from './variant';
import { readThemePref } from './themePref';

/**
 * Nabz design tokens (2026-12 "mint" redesign). Nabz is fresh mint on deep
 * navy ink with lavender and sky accents: soft lavender-white pages, white
 * cards with light shadows, navy primary buttons (mint ones in dark mode),
 * light headers on the page colour and soft 3D illustrations. Dark mode is a
 * midnight-navy family of its own, not an inversion. Nabz Partner keeps its
 * emerald family. Outfit for headings, Manrope for everything else (embedded,
 * see app/_layout.tsx). The theme follows the phone, or the choice saved in
 * Profile (lib/themePref.ts), and is fixed for the session.
 */
type BrandFamily = {
  brand: string; brandLight: string; brandDark: string; brandSoft: string; brandSoftInk: string; tint: string;
  /** Mesh-gradient glows on the brand header. */
  glowA: string; glowB: string;
  ink: string; inkSoft: string; muted: string; faint: string; border: string; bg: string; card: string; cardAlt: string;
  /** rgb of the ink, for neutral shadows. */
  inkRgb: string;
};

// Contrast: white on brand 4.6:1 (pink) and 5.0:1 (emerald); muted on the page 5.1:1 or more.
const BRAND: Record<'customer' | 'partner', { light: BrandFamily; dark: BrandFamily }> = {
  customer: {
    light: {
      brand: '#08855c', brandLight: '#2fd39a', brandDark: '#05603f', brandSoft: '#e1f8ef', brandSoftInk: '#05603f', tint: '8,133,92',
      glowA: '#8b7cf6', glowB: '#5ab8ff',
      ink: '#0f1b3d', inkSoft: '#34405f', muted: '#5f6780', faint: '#c7cbdb', border: '#e6e7f0', bg: '#f6f6fb', card: '#ffffff', cardAlt: '#eff0f7', inkRgb: '15,27,61'
    },
    dark: {
      brand: '#08855c', brandLight: '#34d399', brandDark: '#05603f', brandSoft: '#0f2c27', brandSoftInk: '#5ee6b0', tint: '0,0,0',
      glowA: '#8b7cf6', glowB: '#5ab8ff',
      ink: '#eef1f8', inkSoft: '#cdd3e3', muted: '#9aa3bb', faint: '#46506b', border: '#232d48', bg: '#0a1020', card: '#121a2e', cardAlt: '#1a2340', inkRgb: '0,0,0'
    }
  },
  partner: {
    light: {
      brand: '#0b7f62', brandLight: '#17b890', brandDark: '#055c47', brandSoft: '#def5ec', brandSoftInk: '#055c47', tint: '6,80,62',
      glowA: '#b4e43a', glowB: '#0ea5e9',
      ink: '#0e2420', inkSoft: '#30463f', muted: '#5b6d66', faint: '#bccbc5', border: '#e1ebe7', bg: '#f3f8f6', card: '#ffffff', cardAlt: '#e9f3ef', inkRgb: '14,36,32'
    },
    dark: {
      brand: '#0b7f62', brandLight: '#17b890', brandDark: '#055c47', brandSoft: '#0f2e25', brandSoftInk: '#7fe3c1', tint: '0,0,0',
      glowA: '#b4e43a', glowB: '#0ea5e9',
      ink: '#eef6f2', inkSoft: '#cfe0d9', muted: '#9fb4ac', faint: '#4a5c55', border: '#22332d', bg: '#08110e', card: '#111d19', cardAlt: '#182621', inkRgb: '0,0,0'
    }
  }
};
const FAMILY = BRAND[IS_PARTNER_APP ? 'partner' : 'customer'];

function palette(b: BrandFamily, dark: boolean) {
  return {
    bg: b.bg, // tinted page under white cards
    card: b.card,
    cardAlt: b.cardAlt,
    ink: b.ink,
    inkSoft: b.inkSoft,
    muted: b.muted,
    faint: b.faint,
    border: b.border,
    glowA: b.glowA,
    glowB: b.glowB,
    inkRgb: b.inkRgb,
    brand: b.brand,
    brandLight: b.brandLight,
    brandDark: b.brandDark,
    brandSoft: b.brandSoft,
    brandSoftInk: b.brandSoftInk, // text on brandSoft
    brandText: dark ? b.brandSoftInk : b.brand, // brand-coloured words and outlines on cards and the page
    onBrand: '#ffffff',
    // Primary buttons: navy in light mode, mint in dark (Nabz); the brand colour in Nabz Partner.
    cta: IS_PARTNER_APP ? b.brand : dark ? b.brandLight : b.ink,
    onCta: IS_PARTNER_APP ? '#ffffff' : dark ? '#06231a' : '#ffffff',
    // Frosted floating surfaces (tab dock, chips over art).
    glass: dark ? 'rgba(18,26,46,0.92)' : 'rgba(255,255,255,0.94)',
    glassBorder: dark ? 'rgba(255,255,255,0.08)' : 'rgba(15,27,61,0.06)',
    // Header and what sits on it: a brand band in Nabz Partner, the page itself in Nabz.
    onHeader: IS_PARTNER_APP ? '#ffffff' : b.ink,
    onHeaderMuted: IS_PARTNER_APP ? '#e4f7ef' : b.muted,
    headerGlass: IS_PARTNER_APP ? 'rgba(255,255,255,0.18)' : b.card,
    headerGlassBorder: IS_PARTNER_APP ? 'rgba(255,255,255,0.34)' : b.border,
    // The pulse dot: live, ETA and offer badges. Ink text on it (4.9:1), never small coral text on white.
    coral: '#ff8a1f',
    coralSoft: dark ? '#3a2210' : '#ffefdf',
    coralInk: dark ? '#ffb27a' : '#b34700',
    plus: '#f2c14e', // Nabz Plus only
    // Tinted feature surfaces (hero and highlight cards, selected states) with ink text.
    night: b.brandSoft,
    nightAlt: dark ? (IS_PARTNER_APP ? '#173d31' : '#14423a') : IS_PARTNER_APP ? '#c9eedf' : '#c6efdf',
    wine: IS_PARTNER_APP ? '#06130f' : '#070c1a', // full-screen calls only
    wine2: IS_PARTNER_APP ? '#0e2420' : '#0f1b3d', // always-dark surfaces (offline bar, Plus card)
    onNight: b.ink,
    onNightMuted: b.muted,
    tabBar: b.card,
    accent: b.brand,
    accentSoft: b.brandSoft,
    rose: dark ? '#f97066' : '#c62f1d', // errors: not the brand colour
    roseSoft: dark ? '#3b1512' : '#fef3f2',
    roseInk: dark ? '#fecdca' : '#b42318',
    amber: dark ? '#fdb022' : '#b54708',
    amberSoft: dark ? '#33240b' : '#fffaeb',
    mint: dark ? '#47cd89' : '#0b7a44', // savings, "free", verified (5.4:1)
    mintSoft: dark ? '#0f2d1f' : '#e7f4ec',
    violet: dark ? '#b3a8f5' : '#5b4bb7', // lavender
    violetSoft: dark ? '#221f42' : '#efedff',
    sky: dark ? '#84caff' : '#1f6f99',
    skySoft: dark ? '#102a43' : '#e6f0f5',
    gold: dark ? b.brandSoftInk : b.brand, // small accent labels
    overlay: dark ? 'rgba(0,0,0,0.65)' : `rgba(${b.inkRgb},0.5)`,
    shadow: dark ? '#000000' : b.ink,
    tint: b.tint // rgb of the brand shadow, for the clay depth
  };
}

// The saved choice (Profile > Theme) wins over the phone's setting; read once, before any style is built.
const SAVED = readThemePref();
if (SAVED !== 'system') { try { Appearance.setColorScheme(SAVED); } catch { /* older runtimes: styles still follow SAVED */ } }
export const IS_DARK = SAVED === 'system' ? Appearance.getColorScheme() === 'dark' : SAVED === 'dark';
export const C = palette(IS_DARK ? FAMILY.dark : FAMILY.light, IS_DARK);

/**
 * Colour families for product art, category chips and offer cards: a soft
 * surface (`bg`) with its strong partner (`fg`). Built only from palette tokens.
 */
export const ART_TONES = {
  rose: { bg: C.brandSoft, fg: C.brand },
  mint: { bg: C.mintSoft, fg: C.mint },
  sky: { bg: C.skySoft, fg: C.sky },
  amber: { bg: C.amberSoft, fg: C.amber },
  violet: { bg: C.violetSoft, fg: C.violet },
  coral: { bg: C.coralSoft, fg: C.coralInk }
} as const;
export type ArtTone = keyof typeof ART_TONES;

/**
 * Offer-card gradients (white text on all of them: each end is dark enough for
 * bold 20pt+ text). Kept here so Home and any future offer surface match.
 */
export const OFFER_GRADIENTS = {
  plus: { from: '#0f1b3d', to: '#2b2f6e', accent: C.plus },
  brand: { from: C.brandLight, to: C.brandDark, accent: '#ffffff' },
  mint: { from: '#0b7a44', to: '#13915a', accent: '#ffffff' },
  coral: { from: '#b42318', to: '#d9482b', accent: '#ffffff' }
} as const;

/**
 * Vivid service gradients for the big service tiles (white icons on them; the
 * darker end keeps the icon at 3:1 or more).
 */
export const SERVICE_GRADIENTS = {
  brand: { from: C.brandLight, to: C.brandDark },
  teal: { from: '#12b5a5', to: '#0b5f74' },
  sunset: { from: '#ff9a3c', to: '#d8104f' },
  violet: { from: '#9b6bff', to: '#5420c8' },
  sky: { from: '#38bdf8', to: '#1d4ed8' },
  ink: { from: C.inkSoft, to: C.wine2 }
} as const;
export type ServiceGradient = keyof typeof SERVICE_GRADIENTS;

/** Which colour family each medicine category wears (shelf colours, like a real store). */
const CATEGORY_TONE: Record<string, ArtTone> = {
  PAIN_RELIEF: 'coral', PEDIATRIC: 'coral',
  COLD_FLU: 'sky', RESPIRATORY: 'sky', OPHTHALMOLOGY: 'sky', DEVICES: 'sky',
  ANTIBIOTIC: 'violet', DERMATOLOGY: 'violet', PERSONAL_CARE: 'violet',
  ANTACID: 'mint', GASTRO: 'mint', AYURVEDA: 'mint',
  DIABETES: 'amber', VITAMINS_SUPPLEMENTS: 'amber',
  CARDIAC: 'rose', FIRST_AID: 'rose', GYNAECOLOGY: 'rose'
};
const TONE_ORDER: ArtTone[] = ['rose', 'mint', 'sky', 'amber', 'violet', 'coral'];

/** A medicine's colour family: by category, else a stable pick from its name. */
export function artTone(category?: string, name = ''): ArtTone {
  if (category && CATEGORY_TONE[category]) return CATEGORY_TONE[category];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return TONE_ORDER[h % TONE_ORDER.length];
}

/**
 * Embedded font families (loaded in app/_layout.tsx before first render).
 * Headings are bold Outfit (extra-bold for the big hero numbers); body text
 * tops out at bold Manrope.
 */
export const F = {
  display: 'Outfit_700Bold',
  displayItalic: 'Outfit_700Bold',
  displayHeavy: 'Outfit_800ExtraBold',
  regular: 'Manrope_400Regular',
  medium: 'Manrope_500Medium',
  semi: 'Manrope_600SemiBold',
  bold: 'Manrope_700Bold',
  heavy: 'Manrope_700Bold'
};

/** Background for list cards: one neutral tint (rotating pastels read as decoration). */
export const PASTELS = [C.cardAlt, C.cardAlt, C.cardAlt, C.cardAlt];

/** Raised surfaces that float over content (map pills, sheets). */
export const shadow = {
  shadowColor: C.shadow,
  shadowOpacity: IS_DARK ? 0.4 : 0.08,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 4 },
  elevation: IS_DARK ? 0 : 3
};

/**
 * Depth (boxShadow, New Architecture): flat, quick-commerce style. Light,
 * neutral shadows only (no brand-tinted glows); dark mode keeps a faint rim.
 */
const K = C.inkRgb;
export const depth = {
  /** Cards and list groups. */
  card: (IS_DARK
    ? { boxShadow: '0 0 0 1px rgba(255,255,255,0.05), 0 12px 24px -12px rgba(0,0,0,0.8)' }
    : { boxShadow: `0 1px 3px rgba(${K},0.07), 0 0 0 1px rgba(${K},0.035)` }) as ViewStyle,
  /** Icon tiles (services, store icons). */
  tile: (IS_DARK
    ? { boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.10), 0 10px 20px -10px rgba(0,0,0,0.8)' }
    : { boxShadow: `0 1px 3px rgba(${K},0.08)` }) as ViewStyle,
  /** Things that float: cart bar, brand header, search on the header, sheets. */
  raised: (IS_DARK
    ? { boxShadow: '0 16px 32px -14px rgba(0,0,0,0.85)' }
    : { boxShadow: `0 8px 20px -8px rgba(${K},0.22)` }) as ViewStyle,
  /** Filled buttons: a small neutral lift. */
  button: (IS_DARK
    ? { boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18), 0 10px 20px -10px rgba(0,0,0,0.8)' }
    : { boxShadow: `0 2px 6px -2px rgba(${K},0.25)` }) as ViewStyle,
  /** Pressed: the glow tightens. */
  pressed: { boxShadow: IS_DARK ? 'inset 0 2px 6px rgba(0,0,0,0.35)' : 'none' } as ViewStyle
};

/** Card elevation (kept under the old name so every screen picks up the new depth). */
export const clay: ViewStyle = depth.card;

/** Filled buttons: the glow. */
export const clayButton: ViewStyle = depth.button;

/** Corner radii: badges and ADD 10, buttons and inputs 14, cards 20, tiles 24, sheets 32. */
export const R = { sm: 10, md: 14, lg: 20, xl: 24, sheet: 32, full: 999 } as const;

/** Spacing scale (4-point grid). Screen edge is 16. */
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

/** Type ramp (docs/design/brand-ui): use these instead of ad hoc sizes in new code. */
export const TYPE = {
  display: { fontFamily: 'Outfit_800ExtraBold', fontSize: 32, letterSpacing: -0.8, lineHeight: 36 },
  title: { fontFamily: 'Outfit_700Bold', fontSize: 24, letterSpacing: -0.5, lineHeight: 30 },
  headline: { fontFamily: 'Outfit_700Bold', fontSize: 18, letterSpacing: -0.3, lineHeight: 24 },
  body: { fontFamily: 'Manrope_600SemiBold', fontSize: 15, lineHeight: 21 },
  subhead: { fontFamily: 'Manrope_500Medium', fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: 'Manrope_700Bold', fontSize: 11, letterSpacing: 0.6 }
} as const;

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  card: { backgroundColor: C.card, borderRadius: R.lg, padding: 16, borderWidth: 1, borderColor: C.border, ...clay },
  display: { fontFamily: F.displayHeavy, fontSize: 30, color: C.ink, letterSpacing: -0.8, lineHeight: 35 },
  h1: { fontFamily: F.display, fontSize: 25, color: C.onNight, letterSpacing: -0.6, lineHeight: 31 },
  h2: { fontFamily: F.display, fontSize: 19, color: C.ink, letterSpacing: -0.3 },
  h3: { fontFamily: F.bold, fontSize: 16, color: C.ink },
  body: { fontFamily: F.medium, fontSize: 15, color: C.inkSoft, lineHeight: 22 },
  muted: { fontFamily: F.medium, color: C.muted, fontSize: 14, lineHeight: 20 },
  label: { fontFamily: F.semi, color: C.muted, fontSize: 12, letterSpacing: 0.4, textTransform: 'uppercase' },
  section: { fontFamily: F.display, fontSize: 20, color: C.ink, letterSpacing: -0.4, marginTop: 24, marginBottom: 10 },
  // No boxShadow on TextInput: on Android it swallows the left padding and the
  // text starts at the border.
  input: {
    backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: R.md,
    paddingLeft: 16, paddingRight: 16, paddingVertical: 13, fontSize: 15, color: C.ink, fontFamily: F.medium
  },
  btn: { backgroundColor: C.cta, minHeight: 50, paddingVertical: 14, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', borderRadius: R.md, ...depth.button },
  btnText: { color: C.onCta, fontFamily: F.bold, fontSize: 15 },
  // Kept for existing screens: the same red primary button as btn.
  btnDark: { backgroundColor: C.cta, minHeight: 50, borderRadius: R.md, paddingVertical: 14, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', ...depth.button },
  btnOutline: { borderWidth: 1.5, borderColor: C.brand, backgroundColor: C.card, borderRadius: R.md, minHeight: 48, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  btnOutlineText: { color: C.brand, fontFamily: F.bold },
  pill: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: R.full, backgroundColor: C.brandSoft },
  pillText: { fontSize: 11, fontFamily: F.bold, color: C.brand },
  error: { backgroundColor: C.roseSoft, color: C.roseInk, padding: 12, borderRadius: R.md, overflow: 'hidden', fontFamily: F.semi },
  good: { backgroundColor: C.mintSoft, padding: 12, borderRadius: R.md }
});
