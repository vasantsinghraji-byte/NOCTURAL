import * as SecureStore from 'expo-secure-store';
import { parseThemePref, type ThemePref } from './themeChoice';

export type { ThemePref };

/**
 * The saved theme choice (lib/themeChoice.ts). Read synchronously once at launch (lib/theme.ts builds every style from it),
 * so a change shows the next time the app opens.
 */
export const THEME_KEY = 'nabz.theme';

export function readThemePref(): ThemePref {
  try {
    return parseThemePref(SecureStore.getItem(THEME_KEY));
  } catch {
    return 'system';
  }
}

export async function saveThemePref(pref: ThemePref): Promise<void> {
  if (pref === 'system') await SecureStore.deleteItemAsync(THEME_KEY);
  else await SecureStore.setItemAsync(THEME_KEY, pref);
}
