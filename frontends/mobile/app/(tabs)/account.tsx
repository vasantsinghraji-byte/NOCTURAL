import { useCallback, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { reloadAppAsync } from 'expo';
import { Text } from '@/lib/T';
import { useTabBarSpace } from '@/lib/PillTabBar';
import { router, useFocusEffect, type Href } from 'expo-router';
import type { MembershipStatus } from '@medrush/shared';
import { api, describeNetworkError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { BadgeCheck, Briefcase, CalendarHeart, Heart, HeartHandshake, Pill, ChevronRight, Crown, FlaskConical, Gift, Languages, LogOut, MapPin, Moon, Palette, ShieldCheck, Smartphone, Sun, Trash2, Type, UserRound, type LucideIcon } from 'lucide-react-native';
import { useT } from '@/lib/i18n';
import { CallMeBack } from '@/lib/CallMeBack';
import { openTextSizeSettings, useEasyMode } from '@/lib/easyMode';
import { C, F, R, ui } from '@/lib/theme';
import { readThemePref, saveThemePref, type ThemePref } from '@/lib/themePref';
import { BrandHeader } from '@/lib/BrandHeader';
import { NabzMark } from '@/lib/Brand';
import { Gloss } from '@/lib/Skeuo';
import { appAlert, appPrompt } from '@/lib/dialog';
import { PhotoAvatar } from '@/lib/profilePhoto';

/** Rows grouped in one card with hairline dividers (one list, not a stack of floating cards). */
function Group({ children }: { children: ReactNode }) {
  return <View style={styles.group}>{children}</View>;
}

function Row({ icon: Icon, title, desc, href, onPress, right, danger }: { icon: LucideIcon; title: string; desc: string; href?: Href; onPress?: () => void; right?: ReactNode; danger?: boolean }) {
  return (
    <Pressable style={({ pressed }) => [styles.row, pressed && { backgroundColor: C.cardAlt }]} onPress={onPress || (() => href && router.push(href))} accessibilityRole="button">
      <View style={[styles.rowIcon, danger && { backgroundColor: C.roseSoft }]}><Icon size={20} color={danger ? C.rose : C.brand} /></View>
      <View style={{ flex: 1 }}>
        <Text style={ui.h3}>{title}</Text>
        <Text style={ui.muted}>{desc}</Text>
      </View>
      {right ?? <ChevronRight size={18} color={C.faint} />}
    </Pressable>
  );
}

export default function Account() {
  const tabSpace = useTabBarSpace();
  const { session, logout, setExplored } = useAuth();

  async function enterReferral() {
    const code = await appPrompt({ title: 'Referral code', message: 'Got a code from a Nabz nurse, physio or pharmacy? Enter it before your first order.', placeholder: 'NZXXXXXX', confirmText: 'Apply', maxLength: 12 });
    if (!code) return;
    try {
      const r = await api.applyPartnerReferral(code.trim().toUpperCase());
      appAlert('Referral applied', r.message);
    } catch (e) {
      appAlert('Could not apply the code', describeNetworkError(e));
    }
  }

  function deleteAccount() {
    appAlert('Delete your account?', 'Your name, phone, email and addresses are erased and you are signed out everywhere. Your health records are kept as your medical history, and past orders and visits stay as records we must keep by law, no longer linked to your name. This can’t be undone.', [
      { text: 'Keep account', style: 'cancel' },
      {
        text: 'Continue', style: 'destructive', onPress: async () => {
          const typed = await appPrompt({ title: 'Type DELETE', message: 'To confirm, type DELETE in capitals.', placeholder: 'DELETE', confirmText: 'Delete account', maxLength: 10 });
          if (typed === null) return;
          if (typed !== 'DELETE') { appAlert('Not deleted', 'The text didn’t match, so your account is unchanged.'); return; }
          try {
            await api.deleteMyAccount(typed);
            await logout();
            setExplored(false);
            router.replace('/welcome');
            appAlert('Account deleted', 'Your personal data has been erased. Thank you for using Nabz.');
          } catch (e) {
            appAlert('Could not delete account', describeNetworkError(e));
          }
        }
      }
    ]);
  }
  const { t, lang, setLang } = useT();
  const { easy, setEasy } = useEasyMode();
  // Easy mode changes Home, so show it straight away rather than leave the person on Account.
  function toggleEasy(on: boolean) {
    setEasy(on);
    if (!on) return;
    router.navigate('/');
    appAlert('Easy mode is on', 'Home now shows a few big buttons, and the tabs at the bottom are larger. Turn it off any time in Account.');
  }
  // Theme: saved, then the app reloads once so every screen is drawn in it.
  const [theme] = useState<ThemePref>(readThemePref);
  async function chooseTheme(next: ThemePref) {
    if (next === theme) return;
    await saveThemePref(next).catch(() => undefined);
    // Works in release builds too (same bundle, fresh start); the cart and sign-in are kept on the phone.
    reloadAppAsync('theme').catch(() => appAlert('Theme saved', 'Close Nabz and open it again to see the new look.'));
  }
  const [plus, setPlus] = useState<MembershipStatus | null>(null);
  const [busy, setBusy] = useState(false);

  const loadPlus = useCallback(() => {
    if (session?.kind !== 'patient') { setPlus(null); return; }
    api.getMembership().then(setPlus).catch(() => setPlus(null));
  }, [session?.kind]);
  useFocusEffect(loadPlus);
  // Profile photo (customers): fetched with the profile, changed here.
  const [photo, setPhoto] = useState<string | null>(null);
  useFocusEffect(useCallback(() => {
    if (session?.kind !== 'patient') return;
    api.me().then((r) => setPhoto(r.patient?.profilePhoto?.url || null)).catch(() => undefined);
  }, [session?.kind]))

  async function startTrial() {
    setBusy(true);
    try {
      await api.startMembershipTrial();
      loadPlus();
      appAlert('Welcome to Nabz Plus', 'Free delivery and no platform fee on nurse visits are now on.');
    } catch (e) {
      appAlert('Could not start trial', describeNetworkError(e));
    } finally {
      setBusy(false);
    }
  }

  // Cheapest per day first; plans and benefits come from the admin panel.
  const plan = plus?.plans?.reduce<NonNullable<typeof plus>['plans'][number] | undefined>((best, p) => (!best || p.price / p.days < best.price / best.days ? p : best), undefined);
  const perks = [
    (plus?.benefits?.freeDelivery ?? true) && 'Free medicine delivery',
    (plus?.benefits?.noVisitFee ?? true) && 'No platform fee on nurse visits',
    'Priority support'
  ].filter(Boolean).join(' · ');

  return (
    <ScrollView style={ui.screen} contentContainerStyle={{ padding: 16, paddingTop: 0, paddingBottom: tabSpace, gap: 12 }}>
      <BrandHeader bleed={16} style={{ paddingHorizontal: 16 }}>
      <View style={styles.markRow}>
        <View style={styles.mark}><NabzMark size={22} /></View>
        <Text style={styles.markText}>NABZ</Text>
      </View>
      <View style={styles.profile}>
        {session
          ? <PhotoAvatar name={session.name} url={photo} size={60} editable={session.kind === 'patient'} onChange={setPhoto} />
          : <View style={styles.avatar}><UserRound size={28} color={C.onNight} /></View>}
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>{session ? session.name : 'Welcome to Nabz'}</Text>
          <Text style={styles.email}>{session ? session.email : 'Sign in to book staff and order medicines'}</Text>
        </View>
      </View>
      </BrandHeader>

      {!session && (
        <Pressable style={ui.btnDark} onPress={() => router.push('/welcome')}><Text style={ui.btnText}>Sign in / Create account</Text></Pressable>
      )}

      {session?.kind === 'patient' && plus && (
        <View style={styles.plus}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Crown size={22} color={C.plus} />
            <Text style={styles.plusTitle}>Nabz Plus</Text>
            {plus.active && <View style={styles.plusBadge}><BadgeCheck size={12} color={C.mint} /><Text style={styles.plusBadgeText}>ACTIVE</Text></View>}
          </View>
          <Text style={styles.plusText}>{perks}</Text>
          {plus.active ? (
            <Text style={styles.plusSub}>Valid till {plus.validUntil ? new Date(plus.validUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</Text>
          ) : plus.trialAvailable ? (
            <Pressable style={styles.plusBtn} disabled={busy} onPress={startTrial} accessibilityRole="button" accessibilityState={{ busy }}>
              <Gloss radius={14} />
              {busy ? <ActivityIndicator color={C.brand} /> : <Text style={styles.plusBtnText}>Start {plus.trialDays}-day free trial</Text>}
            </Pressable>
          ) : (
            <Text style={styles.plusSub}>
              {plan ? `${plus.plans.length > 1 ? 'From ' : ''}₹${plan.price} / ${plan.days} days · ` : ''}{plus.onlinePayment ? 'Subscribe on nabz web' : 'Online payment coming soon'}
            </Text>
          )}
        </View>
      )}

      {session?.kind === 'patient' && (
        <>
          <Text style={ui.section}>Your care</Text>
          <Group>
          <Row icon={CalendarHeart} title="Care plans and credit" desc="Physio and home care plans, suggestions, Nabz credit" href="/care/plans" />
          <Row icon={FlaskConical} title="Lab tests" desc="Bookings, collection codes and reports" href="/labs/orders" />
          <Row icon={MapPin} title="Saved addresses" desc="Home, work, family: one tap at booking" href="/addresses" />
          <Row icon={Heart} title="Saved medicines" desc="The medicines you hearted, with today’s prices" href="/saved" />
          <Row icon={Pill} title="Medicine refills" desc="Reminders before regular medicines run out; reorder in one tap" href="/refills" />
          <Row icon={HeartHandshake} title="Care Circle" desc="Help a parent with their care, or let family help you" href="/family" />
          </Group>
        </>
      )}

      <Text style={ui.section}>Easy to use</Text>
      <Group>
      <View style={[styles.row, { alignItems: 'center' }]}>
        <View style={{ flex: 1 }}>
          <Text style={ui.h3}>Easy mode</Text>
          <Text style={ui.muted}>A simple home with big buttons and fewer choices</Text>
        </View>
        <Switch value={easy} onValueChange={toggleEasy} trackColor={{ true: C.brand, false: C.faint }} thumbColor="#ffffff" accessibilityLabel="Easy mode" />
      </View>
      <Row icon={Type} title="Make text bigger" desc="Opens your phone’s display settings. Nabz follows the size you choose." onPress={openTextSizeSettings} />
      </Group>
      {session?.kind === 'patient' && <CallMeBack topic="OTHER" />}

      <Text style={ui.section}>Settings</Text>
      <Group>
      <View style={styles.row}>
        <View style={[styles.rowIcon]}><Palette size={20} color={C.brand} /></View>
        <View style={{ flex: 1, gap: 8 }}>
          <Text style={ui.h3}>Theme</Text>
          <View style={styles.themeSeg} accessibilityRole="radiogroup" accessibilityLabel="Theme">
            {([['system', 'Phone', Smartphone], ['light', 'Light', Sun], ['dark', 'Dark', Moon]] as const).map(([v, label, Icon]) => {
              const on = theme === v;
              return (
                <Pressable key={v} onPress={() => chooseTheme(v)} style={[styles.themeBtn, on && styles.themeOn]} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${label} theme`}>
                  <Icon size={15} color={on ? C.onCta : C.inkSoft} />
                  <Text style={[styles.themeText, on && { color: C.onCta }]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
      <Row icon={Languages} title={t('account.language')} desc={t('account.languageDesc')} onPress={() => setLang(lang === 'en' ? 'hi' : 'en')}
        right={<Text style={styles.lang}>{lang === 'en' ? 'English' : 'हिन्दी'}</Text>} />
      <Row icon={ShieldCheck} title="Permissions" desc="Location, notifications, camera" href="/permissions" />
      <Row icon={Briefcase} title="Work with Nabz" desc="Nurses, physios, pharmacies, labs: apply to join" href="/partner-apply" />
      {session?.kind === 'patient' && <Row icon={Gift} title="Have a referral code?" desc="From a Nabz nurse, physio or pharmacy" onPress={enterReferral} />}
      </Group>
      {session ? (
        <Group>
          <Row icon={LogOut} title="Log out" desc={`Signed in as ${session.email}`} onPress={async () => { await logout(); setExplored(false); router.replace('/welcome'); }} />
          {session.kind === 'patient' && <Row icon={Trash2} title="Delete account" desc="Erase your personal data from Nabz" danger onPress={deleteAccount} />}
        </Group>
      ) : null}

      <Text style={[ui.muted, { textAlign: 'center', marginTop: 20 }]}>Nabz · care at your doorstep</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  themeSeg: { flexDirection: 'row', gap: 6, backgroundColor: C.cardAlt, borderRadius: R.full, padding: 4 },
  themeBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: R.full, paddingVertical: 8 },
  themeOn: { backgroundColor: C.cta },
  themeText: { fontFamily: F.bold, fontSize: 13, color: C.inkSoft },
  markRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  mark: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: C.headerGlass, borderWidth: 1, borderColor: C.headerGlassBorder },
  markText: { fontFamily: F.heavy, fontSize: 20, letterSpacing: 1, color: C.onHeader },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: C.headerGlass, borderWidth: 1, borderColor: C.headerGlassBorder, alignItems: 'center', justifyContent: 'center' },
  name: { color: C.onHeader, fontSize: 26, fontFamily: F.displayHeavy, letterSpacing: -0.5 },
  email: { color: C.onHeaderMuted, marginTop: 2, fontFamily: F.medium },
  initial: { color: C.onNight, fontSize: 30, fontFamily: F.display },
  // The group's colour shows through the 1 px gaps as dividers between rows.
  group: { borderRadius: R.lg, overflow: 'hidden', backgroundColor: C.border, gap: 1, borderWidth: 1, borderColor: C.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, paddingHorizontal: 14, paddingVertical: 13 },
  plus: { backgroundColor: C.wine2, borderRadius: 18, padding: 18, gap: 8 },
  plusTitle: { color: '#ffffff', fontSize: 24, fontFamily: F.displayHeavy },
  plusText: { color: 'rgba(255,255,255,0.8)', fontSize: 13, lineHeight: 19, fontFamily: F.medium },
  plusSub: { color: C.plus, fontFamily: F.bold },
  plusBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.mintSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  plusBadgeText: { color: C.mint, fontSize: 10, fontFamily: F.heavy },
  plusBtn: { backgroundColor: C.plus, borderRadius: 14, paddingVertical: 13, alignItems: 'center', marginTop: 4, },
  plusBtnText: { color: C.ink, fontFamily: F.heavy },
  rowIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  lang: { fontFamily: F.bold, color: C.brand }
});
