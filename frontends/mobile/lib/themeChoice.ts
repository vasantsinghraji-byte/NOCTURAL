/** The theme chosen in Profile: follow the phone, or always light / dark. */
export type ThemePref = 'system' | 'light' | 'dark';

export function parseThemePref(raw: string | null | undefined): ThemePref {
  return raw === 'light' || raw === 'dark' ? raw : 'system';
}
