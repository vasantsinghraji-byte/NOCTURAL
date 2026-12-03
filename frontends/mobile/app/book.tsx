import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Animated, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { FormScrollView } from '@/lib/FormScrollView';
import { Text, useTr } from '@/lib/T';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import type { CarePreferences, CareService, CareSuppliesQuote, CareSupplySource } from '@medrush/shared';
import { api, describeNetworkError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { inr, shortName } from '@/lib/care';
import { pickAndUploadPrescription } from '@/lib/prescription';
import { IconTile, serviceIcon } from '@/lib/icons';
import { PressScale, SheetHandle, success, useSheetDrag } from '@/lib/motion';
import { ArrowLeft, Camera, Check, CircleCheck, CircleX, FileText, MapPin, Store, Zap } from 'lucide-react-native';
import { TextArea } from '@/lib/fields';
import { RecipientPicker, rememberRecipient } from '@/lib/recipients';
import { CouponField, type AppliedCoupon } from '@/lib/CouponField';
import { ProviderPicker } from '@/lib/providerPicker';
import { ALL_SLOTS, SLOTS, earliestTodayMinutes, fmtVisitDay, istNow, istYmd, slotOpen as isSlotOpen } from '@/lib/visitSlots';
import { C, F, shadow, ui } from '@/lib/theme';

type Mode = 'ASAP' | 'SCHEDULED';
type StepId = 'supplies' | 'time' | 'details';
const GENDERS = ['Female', 'Male', 'Other'] as const;
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const TITLES: Record<StepId, string> = { supplies: 'What should they bring?', time: 'Pick a time', details: 'Visit details' };
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;


/** Booking flow: supplies → (time, if scheduled) → details → confirm. Book now goes straight to matching. */
export default function Book() {
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const tr = useTr();
  const params = useLocalSearchParams<{ serviceType: string; lat: string; lng: string; area?: string; mode?: Mode }>();
  const point = { lat: Number(params.lat), lng: Number(params.lng) };
  const mode: Mode = params.mode === 'ASAP' ? 'ASAP' : 'SCHEDULED';
  const steps: StepId[] = mode === 'ASAP' ? ['supplies', 'details'] : ['supplies', 'time', 'details'];

  const [service, setService] = useState<CareService | null>(null);
  const [quote, setQuote] = useState<CareSuppliesQuote | null>(null);
  const [bring, setBring] = useState<Record<string, boolean>>({});
  const [stepIdx, setStepIdx] = useState(0);
  // Today first (same-day visits), then the next 14 days, in India time.
  const days = useMemo(() => {
    const t = istNow();
    return Array.from({ length: 15 }, (_, i) => new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + i)));
  }, []);
  const todayKey = istYmd(days[0]);
  const [date, setDate] = useState(todayKey);
  const [time, setTime] = useState('10:00');
  const [form, setForm] = useState({ street: '', city: 'Jaipur', pincode: '', age: '', gender: 'Female' as (typeof GENDERS)[number], notes: '' });
  // Booking for a parent / relative at their address (e.g. from another city).
  const [forOther, setForOther] = useState(false);
  // Choose a professional; packages keep them for every session.
  const [chosen, setChosen] = useState<string | null>(null);
  const [allowSub, setAllowSub] = useState(true);
  const [weekdays, setWeekdays] = useState<number[]>([1, 3, 5]);
  // Saved preferences: "Use my saved preferences" / "Save for next time".
  const [saved, setSaved] = useState<CarePreferences | null>(null);
  const [savePrefs, setSavePrefs] = useState(false);
  const [other, setOther] = useState({ name: '', contactName: '', contactPhone: '' });
  const [rx, setRx] = useState<{ key: string; url: string } | null>(null);
  // "Upload later": book now, attach the prescription from Bookings before the visit.
  const [rxLater, setRxLater] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const drag = useSheetDrag(confirming, () => setConfirming(false));
  const [busy, setBusy] = useState(false);
  // Discount code: off the service price (checked again when the visit is booked).
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isMember, setIsMember] = useState(false);
  const step = steps[stepIdx];

  useEffect(() => {
    if (session?.kind === 'patient') api.getMembership().then((m) => setIsMember(m.active)).catch(() => undefined);
    if (session?.kind === 'patient') api.getCarePreferences().then((r) => setSaved(r.preferences)).catch(() => undefined);
    api.listCareServices().then((r) => setService(r.services.find((s) => s.serviceType === params.serviceType) || null)).catch((e) => setError(describeNetworkError(e)));
    api.quoteCareSupplies({ serviceType: params.serviceType, ...point })
      .then((r) => {
        setQuote(r.quote);
        setBring(Object.fromEntries(r.quote.items.map((i) => [i.key, canBring(i) && i.defaultSource === 'STAFF_BRINGS'])));
      })
      .catch((e) => setError(describeNetworkError(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.serviceType]);

  const isPackage = service?.category === 'PACKAGE';
  const sessions = service?.pricing.packageDetails?.sessions || 0;
  // Package start: the first chosen weekday on/after the picked date.
  const sessionDates = useMemo(() => {
    if (!isPackage || !sessions || !weekdays.length) return [];
    const out: Date[] = [];
    const start = new Date(`${date}T00:00:00`);
    for (let i = 0; out.length < sessions && i < 112; i += 1) {
      const d = new Date(start.getTime() + i * 86400000);
      if (weekdays.includes(d.getDay())) out.push(d);
    }
    return out;
  }, [isPackage, sessions, weekdays, date]);

  // Packages keep one professional: don't substitute unless the customer allows it.
  useEffect(() => { if (isPackage) setAllowSub(false); }, [isPackage]);

  function applySaved() {
    if (!saved) return;
    setForm((f) => ({ ...f, street: saved.street || f.street, city: saved.city || f.city, pincode: saved.pincode || f.pincode }));
    const provider = saved.preferredProvider && typeof saved.preferredProvider === 'object' ? saved.preferredProvider._id : saved.preferredProvider || null;
    setChosen(provider || null);
    if (typeof saved.allowSubstitute === 'boolean') setAllowSub(saved.allowSubstitute);
  }

  const items = quote?.items || [];
  const bringing = items.filter((i) => bring[i.key]);
  const suppliesTotal = bringing.reduce((s, i) => s + (i.unitPrice || 0) * i.quantity, 0);
  // Server-computed price; Nabz Plus members pay no platform fee.
  const preview = service?.pricingPreview ? (isMember ? service.pricingPreview.member : service.pricingPreview.regular) : null;
  const fee = Math.max(0, (preview ? preview.totalAmount : 0) - (coupon?.discount || 0));
  const needsRx = !!service?.requirements?.prescriptionRequired || bringing.some((i) => i.requiresPrescription);
  // Prescription medicines in the supplies are packed by the pharmacy now, so they need it now.
  const rxNeededNow = bringing.some((i) => i.requiresPrescription);
  const uploadLater = rxLater && !rx && !rxNeededNow;

  // Same day: only times at least the lead time away (India time).
  const earliestToday = earliestTodayMinutes(service?.requirements?.advanceBookingHours || 0);
  const slotOpen = (day: string, tm: string) => isSlotOpen(day, tm, todayKey, earliestToday);
  const openToday = ALL_SLOTS.filter((tm) => slotOpen(todayKey, tm));
  // Nothing left today: start on tomorrow; a time that has passed moves to the next open one.
  useEffect(() => { if (date === todayKey && service && openToday.length === 0) setDate(istYmd(days[1])); }, [service, openToday.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (slotOpen(date, time)) return;
    const next = ALL_SLOTS.find((tm) => slotOpen(date, tm));
    if (next) setTime(next);
  }, [date, time, earliestToday]); // eslint-disable-line react-hooks/exhaustive-deps

  function next() {
    setError(null);
    if (step === 'details') {
      if (!session || session.kind !== 'patient') { router.push('/welcome'); return; }
      if (!form.street.trim() || !/^\d{6}$/.test(form.pincode) || !form.age) { setError('Add the address, a 6-digit pincode and the patient’s age.'); return; }
      if (forOther && (other.name.trim().length < 2 || !/^[6-9]\d{9}$/.test(other.contactPhone))) {
        setError('Add the patient’s name and a 10-digit phone number for someone at the address.');
        return;
      }
      if (needsRx && !rx && !uploadLater) {
        setError(rxNeededNow ? 'Attach the prescription: the pharmacy needs it to pack the prescription medicines.' : 'Attach the prescription, or choose “Upload later”.');
        return;
      }
      if (!slotOpen(date, time)) { setError('That time has passed. Pick a later time or another day.'); return; }
      if (isPackage && sessionDates.length < sessions) { setError('Pick the days of the week for your sessions.'); return; }
      setConfirming(true);
      return;
    }
    setStepIdx((i) => i + 1);
  }

  async function attachRx() {
    setError(null);
    const up = await pickAndUploadPrescription();
    if (up) { setRx({ key: up.key, url: up.url }); setRxLater(false); }
  }

  async function book() {
    if (!service || !session) return;
    setBusy(true);
    const now = new Date();
    try {
      const common = {
        serviceType: service.serviceType,
        requestedProvider: chosen || undefined,
        allowSubstitute: chosen ? allowSub : undefined,
        scheduledTimezone: 'Asia/Kolkata',
        scheduledTimezoneOffsetMinutes: -new Date().getTimezoneOffset() || 330,
        // A package uses the code on its first session.
        ...(coupon ? { couponCode: coupon.code } : {})
      };
      if (savePrefs) {
        api.saveCarePreferences({
          preferredProvider: chosen, allowSubstitute: allowSub,
          street: form.street.trim(), city: form.city.trim(), pincode: form.pincode
        }).then((r) => setSaved(r.preferences)).catch(() => undefined);
      }
      if (isPackage) {
        const pkg = await api.bookCarePackage({
          ...common,
          startDate: date,
          time,
          weekdays,
          serviceLocation: {
            type: 'HOME',
            address: { street: form.street.trim(), city: form.city.trim(), pincode: form.pincode, coordinates: point },
            ...(forOther ? { contactPerson: other.contactName.trim() || other.name.trim(), contactPhone: other.contactPhone } : {})
          },
          patientDetails: { name: forOther ? other.name.trim() : session.name, age: Number(form.age), gender: form.gender },
          specialRequirements: form.notes.trim() || undefined
        });
        success();
        if (forOther) rememberRecipient({ name: other.name, phone: other.contactPhone }).catch(() => undefined);
        setConfirming(false);
        const first = pkg.sessions[0];
        setResult({
          ok: true,
          message: `${pkg.sessions.length} sessions booked from ${String(first?.scheduledDate).slice(0, 10)} at ${fmtTime(time)}. ${chosen ? 'Your chosen professional comes to every session.' : 'Whoever takes the first session keeps the whole package.'} You can change them from Bookings.`
        });
        return;
      }
      const res = await api.createCareBooking({
        ...common,
        mode,
        scheduledDate: mode === 'ASAP' ? ymd(now) : date,
        scheduledTime: mode === 'ASAP' ? hm(now) : time,
        serviceLocation: {
          type: 'HOME',
          address: { street: form.street.trim(), city: form.city.trim(), pincode: form.pincode, coordinates: point },
          ...(forOther ? { contactPerson: other.contactName.trim() || other.name.trim(), contactPhone: other.contactPhone } : {})
        },
        patientDetails: { name: forOther ? other.name.trim() : session.name, age: Number(form.age), gender: form.gender },
        specialRequirements: form.notes.trim() || undefined,
        supplies: items.map((i) => ({ key: i.key, source: (bring[i.key] ? 'STAFF_BRINGS' : 'PATIENT_HAS') as CareSupplySource })),
        suppliesVendorId: bringing.length ? quote?.vendor?._id : undefined,
        prescriptionKey: rx?.key,
        prescriptionUrl: rx?.url,
        prescriptionLater: uploadLater || undefined
      });
      success();
      if (forOther) rememberRecipient({ name: other.name, phone: other.contactPhone }).catch(() => undefined);
      setConfirming(false);
      if (mode === 'ASAP') {
        // Straight into the matching moment (radar → nurse accepted → live route).
        router.replace({ pathname: '/track', params: { id: res.booking._id } });
        return;
      }
      const s = res.booking.supplies;
      const rxNote = uploadLater ? ' Upload the prescription from Bookings: the visit can’t start without it.' : '';
      setResult({
        ok: true,
        message: (s?.status === 'ORDERED'
          ? `${quote?.vendor?.name} is packing your supplies (${inr(s.amount || 0)}). Your nurse collects them on the way.`
          : 'We’ll offer this visit to verified professionals an hour before. You’ll get a notification when one accepts.') + rxNote
      });
    } catch (e) {
      setResult({ ok: false, message: describeNetworkError(e) });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  if (result) {
    return (
      <View style={[styles.result, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.art}>
          <View style={styles.artInner}>
            {result.ok ? <CircleCheck size={92} color={C.onNight} strokeWidth={1.4} /> : <CircleX size={92} color={C.onNight} strokeWidth={1.4} />}
          </View>
        </View>
        <Text style={styles.resultTitle}>{result.ok ? 'Visit booked' : 'Booking failed'}</Text>
        <Text style={styles.resultText}>{result.message}</Text>
        <PressScale style={styles.resultBtn} onPress={() => (result.ok ? router.replace('/bookings') : setResult(null))}>
          <Text style={styles.resultBtnText}>{result.ok ? 'See my bookings' : 'Back to booking'}</Text>
        </PressScale>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={ui.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable hitSlop={12} style={styles.back} onPress={() => (stepIdx === 0 ? router.back() : setStepIdx((i) => i - 1))} accessibilityRole="button" accessibilityLabel="Back">
          <ArrowLeft size={22} color={C.ink} />
        </Pressable>
        <Text style={styles.headerTitle}>{TITLES[step]}</Text>
        <View style={{ width: 40 }} />
      </View>
      <View style={styles.progress}>
        {steps.map((s, i) => <View key={s} style={[styles.bar, i <= stepIdx && { backgroundColor: C.ink }]} />)}
      </View>

      <FormScrollView contentContainerStyle={{ padding: 16, paddingBottom: 130, gap: 12 }} keyboardShouldPersistTaps="handled">
        {service && (
          <View style={styles.serviceRow}>
            <IconTile icon={serviceIcon(service.serviceType)} bg={C.card} size={46} />
            <View style={{ flex: 1 }}>
              <Text style={ui.h3}>{service.displayName || service.name}</Text>
              <View style={styles.inline}><MapPin size={13} color={C.muted} /><Text style={ui.muted} numberOfLines={1}>{params.area || 'Your location'}</Text></View>
            </View>
            {mode === 'ASAP' && <View style={styles.now}><Zap size={12} color={C.onNight} fill={C.onNight} /><Text style={styles.nowText}>NOW</Text></View>}
          </View>
        )}
        {error && <Text style={ui.error}>{error}</Text>}

        {step === 'supplies' && (
          <>
            <View style={styles.banner}>
              <Store size={20} color={C.brand} />
              <Text style={[ui.muted, { flex: 1, color: C.brandDark }]}>
                {quote && !quote.vendor
                  ? 'No partner pharmacy delivers to this address yet (Nabz is live in Jaipur). Keep these supplies ready at home; the professional brings their basic kit.'
                  : `Tick what the staff should bring. ${quote?.vendor ? `Packed at ${quote.vendor.name}${quote.vendor.distanceKm !== undefined ? ` (${quote.vendor.distanceKm} km)` : ''}.` : 'Untick anything you already have.'}`}
              </Text>
            </View>
            {!quote ? <ActivityIndicator color={C.brand} /> : items.length === 0 ? (
              <Text style={[ui.good, ui.body]}>No supplies needed: the professional brings their own kit.</Text>
            ) : items.map((i) => {
              const ok = canBring(i);
              const on = !!bring[i.key];
              return (
                <Pressable key={i.key} disabled={!ok} onPress={() => setBring((b) => ({ ...b, [i.key]: !b[i.key] }))}
                  style={[styles.check, on && styles.checkOn, !ok && { opacity: 0.6 }]}>
                  <View style={[styles.box, on && styles.boxOn]}>{on && <Check size={15} color={C.onNight} strokeWidth={3} />}</View>
                  <View style={{ flex: 1 }}>
                    <Text style={ui.h3}>{i.name} <Text style={ui.muted}>× {i.quantity}</Text>{i.requiresPrescription ? '  ℞' : ''}</Text>
                    <Text style={ui.muted}>{ok ? (on ? 'Staff brings it' : 'I already have it') : (i.note || (i.medicineId ? 'Out of stock nearby, keep it ready' : 'You provide this'))}</Text>
                  </View>
                  {ok && <Text style={[styles.price, !on && { color: C.muted }]}>{inr((i.unitPrice || 0) * i.quantity)}</Text>}
                </Pressable>
              );
            })}
          </>
        )}

        {step === 'time' && (
          <>
            <Text style={styles.month}>{fmtVisitDay(date, { month: 'long' })}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {days.map((d, i) => {
                const key = istYmd(d);
                const on = key === date;
                const full = i === 0 && openToday.length === 0;
                return (
                  <Pressable key={key} onPress={() => setDate(key)} disabled={full} style={[styles.day, on && styles.dayOn, full && { opacity: 0.45 }]}
                    accessibilityRole="button" accessibilityState={{ selected: on, disabled: full }} accessibilityLabel={i === 0 ? 'Today' : d.toUTCString().slice(0, 11)}>
                    <Text style={[styles.dayName, on && { color: C.onNightMuted }]}>{i === 0 ? 'TODAY' : DAYS[d.getUTCDay()]}</Text>
                    <Text style={[styles.dayNum, on && { color: C.onNight }]}>{d.getUTCDate()}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            {isPackage && (
              <View style={{ gap: 8 }}>
                <Text style={ui.section}>{sessions} sessions · which days?</Text>
                <View style={styles.slots}>
                  {DAYS.map((d, i) => {
                    const on = weekdays.includes(i);
                    return (
                      <Pressable key={d} onPress={() => setWeekdays((w) => (on ? w.filter((x) => x !== i) : [...w, i].sort()))}
                        style={[styles.slot, on && styles.slotOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                        <Text style={[styles.slotText, on && { color: C.onNight }]}>{d.slice(0, 1) + d.slice(1).toLowerCase()}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                {sessionDates.length > 0 && (
                  <Text style={ui.muted}>
                    First session {sessionDates[0].toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}, last {sessionDates[sessionDates.length - 1].toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}. Same time each day.
                  </Text>
                )}
              </View>
            )}
            {date === todayKey && openToday.length > 0 && (
              <Text style={ui.muted}>Today: times from {fmtTime(openToday[0])}. For a visit right now, go back and choose “Book now”.</Text>
            )}
            {Object.entries(SLOTS).map(([label, slots]) => {
              const open = slots.filter((tm) => slotOpen(date, tm));
              if (open.length === 0) return null;
              return (
                <View key={label} style={{ gap: 8 }}>
                  <Text style={ui.section}>{label}</Text>
                  <View style={styles.slots}>
                    {open.map((tm) => (
                      <Pressable key={tm} onPress={() => setTime(tm)} style={[styles.slot, time === tm && styles.slotOn]}
                        accessibilityRole="radio" accessibilityState={{ checked: time === tm }}>
                        <Text style={[styles.slotText, time === tm && { color: C.onNight }]}>{fmtTime(tm)}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              );
            })}
          </>
        )}

        {step === 'details' && (
          <View style={[ui.card, { gap: 10 }]}>
            {saved && (
              <Pressable style={styles.savedBtn} onPress={applySaved} accessibilityRole="button">
                <Check size={16} color={C.brand} />
                <Text style={[ui.btnOutlineText, { fontSize: 14 }]}>Use my saved preferences</Text>
              </Pressable>
            )}
            <Text style={ui.label}>Address</Text>
            <TextInput style={ui.input} value={form.street} onChangeText={(street) => setForm({ ...form, street })} placeholder={tr("House / flat / street")} placeholderTextColor={C.faint} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TextInput style={[ui.input, { flex: 1 }]} value={form.city} onChangeText={(city) => setForm({ ...form, city })} placeholder={tr("City")} placeholderTextColor={C.faint} />
              <TextInput style={[ui.input, { width: 120 }]} value={form.pincode} onChangeText={(pincode) => setForm({ ...form, pincode })} placeholder={tr("Pincode")} keyboardType="number-pad" maxLength={6} placeholderTextColor={C.faint} />
            </View>
            <Text style={[ui.label, { marginTop: 6 }]}>Who is the visit for?</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[{ v: false, t: 'Me' }, { v: true, t: 'Someone else' }].map((o) => (
                <Pressable key={o.t} onPress={() => setForOther(o.v)} style={[styles.slot, forOther === o.v && styles.slotOn]}
                  accessibilityRole="radio" accessibilityState={{ checked: forOther === o.v }}>
                  <Text style={[styles.slotText, forOther === o.v && { color: C.onNight }]}>{o.t}</Text>
                </Pressable>
              ))}
            </View>
            {forOther && (
              <View style={{ gap: 8 }}>
                <Text style={ui.muted}>For a parent or relative at the address above. The professional calls the contact below, not you, and you can track the visit live.</Text>
                <RecipientPicker onPick={(r) => setOther({ name: r.name, contactName: '', contactPhone: r.phone })} />
                <TextInput style={ui.input} value={other.name} onChangeText={(name) => setOther({ ...other, name })} placeholder={tr("Patient’s full name")} placeholderTextColor={C.faint} />
                <TextInput style={ui.input} value={other.contactName} onChangeText={(contactName) => setOther({ ...other, contactName })} placeholder={tr("Contact at the address (if not the patient)")} placeholderTextColor={C.faint} />
                <TextInput style={ui.input} value={other.contactPhone} onChangeText={(v) => setOther({ ...other, contactPhone: v.replace(/\D/g, '') })} placeholder={tr("Their mobile number")} keyboardType="phone-pad" maxLength={10} placeholderTextColor={C.faint} />
              </View>
            )}
            <Text style={[ui.label, { marginTop: 6 }]}>Patient</Text>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <TextInput style={[ui.input, { width: 84 }]} value={form.age} onChangeText={(age) => setForm({ ...form, age })} placeholder={tr("Age")} keyboardType="number-pad" maxLength={3} placeholderTextColor={C.faint} />
              {GENDERS.map((g) => (
                <Pressable key={g} onPress={() => setForm({ ...form, gender: g })} style={[styles.slot, form.gender === g && styles.slotOn]}>
                  <Text style={[styles.slotText, form.gender === g && { color: C.onNight }]}>{g}</Text>
                </Pressable>
              ))}
            </View>
            {service && (
              <ProviderPicker serviceType={service.serviceType} value={chosen} onChange={(id) => setChosen(id)}
                allowSubstitute={allowSub} onAllowSubstitute={setAllowSub} isPackage={isPackage} />
            )}
            <View style={styles.saveRow}>
              <Text style={[ui.muted, { flex: 1 }]}>Save these preferences (address, professional) for next time</Text>
              <Switch value={savePrefs} onValueChange={setSavePrefs} trackColor={{ true: C.brand, false: C.border }} thumbColor="#ffffff" />
            </View>
            <TextArea minHeight={80} style={{ marginTop: 6 }} value={form.notes} onChangeText={(notes) => setForm({ ...form, notes })} placeholder={tr("Notes: allergies, floor, gate code (optional)")} />
            {needsRx && (
              <View style={{ gap: 8 }}>
                <Pressable style={ui.btnOutline} onPress={attachRx} accessibilityRole="button">
                  <View style={styles.inline}>
                    {rx ? <FileText size={18} color={C.brand} /> : <Camera size={18} color={C.brand} />}
                    <Text style={ui.btnOutlineText}>{rx ? 'Prescription attached · change' : uploadLater ? 'Attach prescription now' : 'Attach prescription (required)'}</Text>
                  </View>
                </Pressable>
                {!rx && (rxNeededNow ? (
                  <Text style={ui.muted}>Needed now: the pharmacy packs the prescription medicines for this visit.</Text>
                ) : (
                  <Pressable style={[styles.check, rxLater && styles.checkOn]} onPress={() => setRxLater((v) => !v)}
                    accessibilityRole="checkbox" accessibilityState={{ checked: rxLater }}>
                    <View style={[styles.box, rxLater && styles.boxOn]}>{rxLater && <Check size={15} color={C.onNight} strokeWidth={3} />}</View>
                    <View style={{ flex: 1 }}>
                      <Text style={ui.h3}>Upload later</Text>
                      <Text style={ui.muted}>Book now and upload it from Bookings when you have it. The professional can’t start the visit until it’s uploaded.</Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        )}
      </FormScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.total}>{inr(fee + suppliesTotal)}</Text>
          <Text style={ui.muted}>Visit {inr(fee)}{isMember ? ' (Plus: no fee)' : ''} + supplies {inr(suppliesTotal)}</Text>
        </View>
        <PressScale style={[ui.btnDark, { paddingHorizontal: 30 }]} onPress={next}>
          <Text style={ui.btnText}>{step === 'details' ? (session?.kind === 'patient' ? 'Review' : 'Sign in') : 'Next'}</Text>
        </PressScale>
      </View>

      <Modal visible={confirming} transparent animationType="slide" onRequestClose={() => setConfirming(false)}>
        <View style={styles.overlay}>
          <Animated.View onLayout={drag.onLayout} style={[styles.modal, { paddingBottom: insets.bottom + 20 }, drag.style]}>
            <SheetHandle drag={drag} barStyle={styles.grabber} />
            <Text style={[ui.display, { fontSize: 30 }]}>{mode === 'ASAP' ? 'Book now' : 'Confirm visit'}</Text>
            <View style={styles.serviceRow}>
              <IconTile icon={serviceIcon(params.serviceType)} bg={C.card} size={46} />
              <View style={{ flex: 1 }}>
                <Text style={ui.h3}>{service ? shortName(service) : ''}</Text>
                <View style={styles.inline}><MapPin size={13} color={C.muted} /><Text style={ui.muted} numberOfLines={1}>{form.street}, {form.pincode}</Text></View>
              </View>
            </View>
            <View style={styles.bill}>
              <BillRow label="Visit" value={inr(preview?.basePrice ?? 0)} />
              <BillRow label={isMember ? 'Platform fee (waived with Plus)' : 'Platform fee'} value={inr(preview?.platformFee ?? 0)} />
              <BillRow label="GST" value={inr(preview?.gst ?? 0)} />
              {bringing.length > 0 && <BillRow label={`Supplies (${bringing.length})`} value={inr(suppliesTotal)} />}
              {coupon && <BillRow label={`Coupon ${coupon.code}`} value={`−${inr(coupon.discount)}`} />}
              <View style={styles.billLine} />
              <BillRow label="Total · pay after the visit" value={inr(fee + suppliesTotal)} strong />
              <Text style={ui.muted}>{mode === 'ASAP' ? 'We’ll match the nearest verified professional now.' : `${date === todayKey ? 'Today' : fmtVisitDay(date)} · ${fmtTime(time)}`}</Text>
              {uploadLater && <Text style={ui.muted}>Prescription: upload later from Bookings (needed before the visit starts)</Text>}
              {service ? <CouponField service="CARE_VISIT" amount={preview?.basePrice ?? service.pricing.basePrice} value={coupon} onChange={setCoupon} /> : null}
            </View>
            <PressScale style={[ui.btnDark, busy && { opacity: 0.6 }]} disabled={busy} onPress={book}>
              {busy ? <ActivityIndicator color={C.onBrand} /> : <Text style={ui.btnText}>{mode === 'ASAP' ? 'Find my nurse' : 'Book visit'}</Text>}
            </PressScale>
            <Pressable onPress={() => setConfirming(false)}><Text style={[ui.muted, { textAlign: 'center', fontFamily: F.bold }]}>Edit details</Text></Pressable>
          </Animated.View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function BillRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text style={strong ? ui.h3 : ui.muted}>{label}</Text>
      <Text style={strong ? [ui.h3, { fontFamily: F.heavy }] : [ui.muted, { color: C.ink }]}>{value}</Text>
    </View>
  );
}

function canBring(i: CareSuppliesQuote['items'][number]) {
  return i.available && !(i.kind === 'MEDICINE' && !i.medicineId);
}

function fmtTime(t: string) {
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

const styles = StyleSheet.create({
  savedBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', borderWidth: 1.5, borderColor: C.brand, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  saveRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 10, backgroundColor: C.bg },
  back: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.border },
  headerTitle: { fontSize: 17, fontFamily: F.heavy, color: C.ink },
  progress: { flexDirection: 'row', gap: 6, paddingHorizontal: 16 },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: C.border },
  serviceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.cardAlt, borderRadius: 16, padding: 12 },
  now: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.night, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999 },
  nowText: { color: C.onNight, fontFamily: F.heavy, fontSize: 10, letterSpacing: 1 },
  price: { fontFamily: F.heavy, color: C.ink },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.brandSoft, borderRadius: 14, padding: 12 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: C.border },
  checkOn: { borderColor: C.ink, ...shadow },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: C.faint, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: C.night, borderColor: C.brand },
  month: { fontSize: 30, fontFamily: F.display, color: C.ink, textAlign: 'center', marginVertical: 4 },
  day: { width: 58, paddingVertical: 12, borderRadius: 16, alignItems: 'center', backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  dayOn: { backgroundColor: C.night, borderColor: C.brand },
  dayName: { fontSize: 11, fontFamily: F.bold, color: C.muted },
  dayNum: { fontSize: 18, fontFamily: F.heavy, color: C.ink, marginTop: 2 },
  slots: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  slot: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  slotOn: { backgroundColor: C.night, borderColor: C.brand },
  slotText: { fontFamily: F.bold, color: C.ink, fontSize: 13 },
  footer: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card,
    padding: 16, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderColor: C.border, ...shadow, elevation: 20
  },
  total: { fontSize: 22, fontFamily: F.heavy, color: C.ink },
  overlay: { flex: 1, backgroundColor: C.overlay, justifyContent: 'flex-end' },
  modal: { backgroundColor: C.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, gap: 12 },
  grabber: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: C.border },
  bill: { backgroundColor: C.card, borderRadius: 16, padding: 14, gap: 8, borderWidth: 1, borderColor: C.border },
  billLine: { height: 1, backgroundColor: C.border, marginVertical: 2 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  result: { flex: 1, backgroundColor: C.night, alignItems: 'center', paddingHorizontal: 28, gap: 14 },
  art: { width: 220, height: 220, borderRadius: 110, backgroundColor: C.nightAlt, alignItems: 'center', justifyContent: 'center', marginVertical: 30 },
  artInner: { width: 150, height: 150, borderRadius: 75, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  resultTitle: { color: C.onNight, fontSize: 40, fontFamily: F.display },
  resultText: { color: C.onNightMuted, textAlign: 'center', fontSize: 15, lineHeight: 22, fontFamily: F.medium },
  resultBtn: { marginTop: 'auto', alignSelf: 'stretch', backgroundColor: C.onNight, borderRadius: 16, paddingVertical: 16, alignItems: 'center' },
  resultBtnText: { color: '#14171c', fontFamily: F.heavy, fontSize: 15 }
});
