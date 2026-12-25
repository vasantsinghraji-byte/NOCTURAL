import { memo, useState } from 'react';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import { Bandage, Droplet, Droplets, HeartPulse, Package, Pill, PillBottle, Syringe, Tablets, Wind, type LucideIcon } from 'lucide-react-native';
import { ART_TONES, artTone, R } from './theme';
import { api } from './api';
import { photoUrl as pickPhoto } from './productPhoto';

/**
 * Product picture for a medicine tile. A real pack photo when the catalogue has
 * one. Otherwise a quiet placeholder: the product's form as one clean icon on
 * its shelf colour. It never draws a fake pack with the brand printed on it,
 * which looked like (and could be mistaken for) the real packaging.
 */
const ICON_OF: Record<string, LucideIcon> = {
  TABLET: Tablets, CAPSULE: Pill,
  SYRUP: PillBottle, SUSPENSION: PillBottle, SOLUTION: PillBottle, LOTION: PillBottle,
  DROPS: Droplet, SPRAY: Droplets,
  POWDER: Package, SACHET: Package,
  CREAM: Droplets, OINTMENT: Droplets, GEL: Droplets,
  INHALER: Wind, INJECTION: Syringe, PATCH: Bandage,
  DEVICE: HeartPulse, SUPPOSITORY: Pill, OTHER: Package
};

/** A medicine's photo to show, with our uploaded photo paths resolved against the API server. */
export const photoUrl = (images?: string[]) => pickPhoto(images, api.getBaseUrl());

function MedicineArtInner({ name, form, category, height = 76, style, image }: {
  name: string; form?: string; category?: string; height?: number; style?: StyleProp<ViewStyle>;
  /** The product's photo: shown on a white tile when it loads, the placeholder otherwise. */
  image?: string;
}) {
  const [broken, setBroken] = useState(false);
  if (image && !broken) {
    return (
      <View style={[{ height, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, style]}>
        <Image source={{ uri: image }} onError={() => setBroken(true)} resizeMode="contain" accessibilityIgnoresInvertColors
          style={{ width: '86%', height: '86%' }} />
      </View>
    );
  }
  const tone = ART_TONES[artTone(category, name)];
  const Icon = ICON_OF[form || ''] || Pill;
  const disc = Math.round(height * 0.58);
  return (
    <View style={[{ height, borderRadius: R.md, overflow: 'hidden', backgroundColor: tone.bg, alignItems: 'center', justifyContent: 'center' }, style]} accessible={false}>
      <View style={{ width: disc, height: disc, borderRadius: disc / 2, backgroundColor: '#ffffff', opacity: 0.75, position: 'absolute' }} />
      <Icon size={Math.round(height * 0.3)} color={tone.fg} strokeWidth={1.75} />
    </View>
  );
}

export const MedicineArt = memo(MedicineArtInner);
