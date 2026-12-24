import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTabBarSpace } from '@/lib/PillTabBar';
import { router, useFocusEffect } from 'expo-router';
import { ArrowLeft, BadgeCheck, Fingerprint, Gift, IndianRupee, LogOut, Share2, ShieldCheck, Star, Store, Syringe, Wallet } from 'lucide-react-native';
import type { PartnerAccount } from '@medrush/shared';
import { api, describeNetworkError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { inr } from '@/lib/care';
import { appAlert } from '@/lib/dialog';
import { stopBackgroundOnline } from '@/lib/partnerOnline';
import { PayoutsCard } from '@/lib/payoutsCard';
import { MyPostsCard } from '@/lib/partnerPosts';
import { C, F, R, clay, ui } from '@/lib/theme';
import { BrandGradient, LightStatusBar } from '@/lib/BrandHeader';
import { PhotoAvatar } from '@/lib/profilePhoto';

const STAFF_ROLES = ['nurse', 'physiotherapist', 'medical_staff'];

/** Partner account: who I am, what I earned, my rating, payouts and my referral code. */
/** People-facing names for account roles (never the internal "lab_partner"). */
const ROLE_LABELS: Record<string, string> = {
  nurse: 'Nurse', physiotherapist: 'Physiotherapist', medical_staff: 'Medical staff', lab_partner: 'Path lab',
  phlebotomist: 'Phlebotomist', pharmacy_vendor: 'Pharmacy partner', rider: 'Delivery partner', caregiver: 'Caregiver'
};
const roleLabel = (role?: string) => (role ? ROLE_LABELS[role] || role.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : undefined);

export default function PartnerAccountScreen() {
  return <PartnerAccount />;
}

/** `embedded`: shown as the Account tab of the partner app (no back arrow, room for the tab bar). */
export function PartnerAccount({ embedded = false }: { embedded?: boolean }) {
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const { session, logout } = useAuth();
  const [acct, setAcct] = useState<PartnerAccount | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.getPartnerAccount().then((r) => { setAcct(r.account); setError(null); }).catch((e) => setError(describeNetworkError(e)));
  }, []);
  useFocusEffect(load);

  async function signOut() {
    appAlert('Log out?', STAFF_ROLES.includes(session?.role || '') ? 'You’ll go offline and stop getting visit requests.' : undefined, [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Log out', style: 'destructive', onPress: async () => {
          if (STAFF_ROLES.includes(session?.role || '')) {
            await api.setStaffAvailability(false).catch(() => undefined);
            await stopBackgroundOnline().catch(() => undefined);
          }
          await logout();
          router.replace('/partner');
        }
      }
    ]);
  }

  async function shareCode() {
    if (!acct) return;
    const r = acct.referral;
    await Share.share({
      message: `Join me on Nabz: verified nurses, physios and medicines at home in Jaipur. Use my code ${r.code} when you sign up. Partners can apply with it too.`
    }).catch(() => undefined);
  }

  const e = acct?.earnings;
  const v = acct?.verification;

  return (
    <ScrollView style={ui.screen} contentContainerStyle={{ paddingBottom: embedded ? tabSpace : insets.bottom + 30 }} refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}>
      <View style={[styles.head, { paddingTop: insets.top + 12 }]}>
        <BrandGradient />
        <LightStatusBar />
{!embedded && (
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.back} accessibilityRole="button" accessibilityLabel="Back">
          <ArrowLeft size={20} color={C.onHeader} />
        </Pressable>
        )}
        <Text style={styles.eyebrow}>MY ACCOUNT</Text>
        {acct && <View style={{ marginVertical: 8 }}><PhotoAvatar name={acct.name} url={acct.photoUrl} size={72} editable onChange={(url) => setAcct({ ...acct, photoUrl: url })} /></View>}
        <Text style={styles.name}>{acct?.name || session?.name || ''}</Text>
        <Text style={styles.sub}>{acct?.kind === 'PHARMACY' ? acct.store?.name || 'Pharmacy partner' : [roleLabel(acct?.role), acct?.profile?.qualification].filter(Boolean).join(' · ')}</Text>
        {acct && (
          <View style={styles.ratingRow}>
            <Star size={16} color={C.plus} fill={acct.rating.average ? C.plus : 'transparent'} />
            <Text style={styles.ratingText}>{acct.rating.average ? `${acct.rating.average.toFixed(1)} · ${acct.rating.count} reviews` : 'New · no reviews yet'}</Text>
          </View>
        )}
      </View>

      <View style={{ padding: 16, gap: 14 }}>
        {error && <Text style={ui.error}>{error}</Text>}
        {!acct && !error && <ActivityIndicator color={C.brand} style={{ marginTop: 20 }} />}

        {e && (
          <>
            <Text style={ui.label}>Earnings</Text>
            <View style={styles.grid}>
              <Tile icon={IndianRupee} label={`Today · ${e.todayJobs} ${acct?.kind === 'PHARMACY' ? 'orders' : 'visits'}`} value={inr(e.today)} />
              <Tile icon={Wallet} label="This week" value={inr(e.week)} />
              <Tile icon={BadgeCheck} label={`All time · ${e.jobs} jobs`} value={inr(e.allTime)} />
              <Tile icon={IndianRupee} label="Next weekly payout" value={inr(Math.max(0, e.netPayout))} />
            </View>
            {e.cashHeld > 0 && (
              <Text style={ui.muted}>You hold {inr(e.cashHeld)} in cash from customers; it’s taken off your payout ({inr(e.pendingPayout)} earned − {inr(e.cashHeld)} cash).</Text>
            )}
          </>
        )}

        {acct && <PayoutsCard />}
        {acct && <MyPostsCard />}

        {acct?.commission && (
          <View style={[styles.card, { gap: 8 }]}>
            <View style={styles.inline}><IndianRupee size={18} color={C.brand} /><Text style={ui.h3}>Your Nabz commission: {acct.commission.currentRatePercent}%</Text></View>
            {acct.commission.flat ? (
              <Text style={ui.muted}>A flat {acct.commission.currentRatePercent}% on the medicines in each delivered order.</Text>
            ) : (
              <>
                <Text style={ui.muted}>
                  {acct.commission.jobsThisMonth} visits this month.
                  {acct.commission.jobsToNextTier ? ` ${acct.commission.jobsToNextTier} more and it drops to ${acct.commission.nextRatePercent}%.` : ' You’re on the lowest rate.'}
                  {' '}Resets on the 1st of every month.
                </Text>
                <View style={styles.tiers}>
                  {(acct.commission.tiers || []).map((t) => {
                    const on = t.ratePercent === acct.commission?.currentRatePercent;
                    return (
                      <View key={t.from} style={[styles.tier, on && styles.tierOn]}>
                        <Text style={[styles.tierRate, on && { color: C.onNight }]}>{t.ratePercent}%</Text>
                        <Text style={[styles.tierJobs, on && { color: C.onNightMuted }]}>{t.to ? `jobs ${t.from}–${t.to}` : `jobs ${t.from}+`}</Text>
                      </View>
                    );
                  })}
                </View>
              </>
            )}
          </View>
        )}

        {acct?.referral && (
          <View style={[styles.card, { gap: 10 }]}>
            <View style={styles.inline}><Gift size={18} color={C.brand} /><Text style={ui.h3}>Refer and keep more</Text></View>
            <Text style={ui.muted}>
              When someone you refer completes their first order (customers, {inr(acct.referral.minFirstOrder)} or more) or their first job (partners),
              your next {acct.referral.rewardJobs} jobs carry only {acct.referral.reducedCommissionPercent}% Nabz commission.
            </Text>
            <View style={styles.codeBox}>
              <Text style={styles.code} selectable>{acct.referral.code}</Text>
            </View>
            <View style={styles.inline}>
              <Text style={[ui.muted, { flex: 1 }]}>{acct.referral.successful} successful referrals · {acct.referral.credits} low-commission jobs left</Text>
            </View>
            <Pressable style={ui.btnDark} onPress={shareCode} accessibilityRole="button">
              <View style={styles.inline}><Share2 size={16} color={C.onNight} /><Text style={ui.btnText}>Share my code</Text></View>
            </Pressable>
          </View>
        )}

        {acct?.kind === 'STAFF' && v && (
          <View style={[styles.card, { gap: 8 }]}>
            <Text style={ui.h3}>Verification</Text>
            <Check ok={v.id} icon={Fingerprint} label="ID verified" />
            <Check ok={v.police} icon={ShieldCheck} label="Police verification" />
            <Check ok={v.council} icon={BadgeCheck} label="Council registration" />
            <Check ok={v.vaccinated} icon={Syringe} label="Vaccinated" />
            {!(v.id && v.police && v.council) && <Text style={ui.muted}>You can go online once ID, police and council checks are done.</Text>}
            <Pressable style={ui.btnOutline} onPress={() => router.push('/verification')} accessibilityRole="button"><Text style={ui.btnOutlineText}>Manage documents</Text></Pressable>
          </View>
        )}

        {acct?.kind === 'PHARMACY' && acct.store && (
          <View style={[styles.card, { gap: 6 }]}>
            <View style={styles.inline}><Store size={18} color={C.brand} /><Text style={ui.h3}>{acct.store.name}</Text></View>
            {acct.store.address ? <Text style={ui.muted}>{acct.store.address}</Text> : null}
            <Text style={ui.muted}>Status: {acct.store.status}{acct.store.licence ? ` · Licence ${acct.store.licence}` : ''}</Text>
            <Pressable style={ui.btnOutline} onPress={() => router.push('/verification')} accessibilityRole="button"><Text style={ui.btnOutlineText}>Licences and documents</Text></Pressable>
          </View>
        )}

        {acct && (
          <View style={[styles.card, { gap: 4 }]}>
            <Text style={ui.h3}>Contact details</Text>
            <Text style={ui.muted}>{acct.email}</Text>
            {acct.phone ? <Text style={ui.muted}>{acct.phone}</Text> : null}
          </View>
        )}

        <Pressable style={ui.btnOutline} onPress={signOut} accessibilityRole="button">
          <View style={styles.inline}><LogOut size={16} color={C.roseInk} /><Text style={[ui.btnOutlineText, { color: C.roseInk }]}>Log out</Text></View>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function Tile({ icon: Icon, label, value }: { icon: typeof Wallet; label: string; value: string }) {
  return (
    <View style={styles.tile}>
      <Icon size={16} color={C.brand} />
      <Text style={styles.tileValue}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

function Check({ ok, icon: Icon, label }: { ok: boolean; icon: typeof Wallet; label: string }) {
  return (
    <View style={styles.inline}>
      <Icon size={16} color={ok ? C.mint : C.faint} />
      <Text style={[ui.body, { flex: 1, color: ok ? C.ink : C.muted }]}>{label}</Text>
      <Text style={[styles.pill, ok ? styles.pillOk : styles.pillWait]}>{ok ? 'Done' : 'Pending'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { backgroundColor: C.brand, paddingHorizontal: 18, paddingBottom: 24, borderBottomLeftRadius: R.sheet, borderBottomRightRadius: R.sheet, gap: 4, overflow: 'hidden' },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.headerGlass, borderWidth: 1, borderColor: C.headerGlassBorder, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  eyebrow: { color: C.onHeaderMuted, fontFamily: F.heavy, fontSize: 12, letterSpacing: 1.4 },
  name: { color: C.onHeader, fontFamily: F.displayHeavy, fontSize: 34, lineHeight: 38, letterSpacing: -0.9 },
  sub: { color: C.onHeaderMuted, fontFamily: F.semi, fontSize: 14, textTransform: 'capitalize' },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  ratingText: { color: C.onHeader, fontFamily: F.bold, fontSize: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '48%', flexGrow: 1, backgroundColor: C.card, borderRadius: 16, padding: 14, gap: 4, ...clay },
  tileValue: { fontFamily: F.heavy, fontSize: 20, color: C.ink },
  tileLabel: { fontFamily: F.medium, fontSize: 12, color: C.muted },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 16, ...clay },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  codeBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.brand, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12 },
  code: { fontFamily: F.heavy, fontSize: 22, letterSpacing: 3, color: C.ink },
  tiers: { flexDirection: 'row', gap: 8 },
  tier: { flex: 1, alignItems: 'center', borderRadius: 14, paddingVertical: 10, backgroundColor: C.cardAlt },
  tierOn: { backgroundColor: C.night },
  tierRate: { fontFamily: F.heavy, fontSize: 18, color: C.ink },
  tierJobs: { fontFamily: F.medium, fontSize: 11, color: C.muted },
  pill: { fontFamily: F.bold, fontSize: 11, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  pillOk: { backgroundColor: C.mintSoft, color: C.mint },
  pillWait: { backgroundColor: C.amberSoft, color: C.amber }
});
