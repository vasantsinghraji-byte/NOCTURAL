# Nabz fix plan: QA findings of 23–24 Dec 2026

Sources:
- *NABZ Updated Real-Usage Report, 23 Dec 2026*: 9 findings on APK version 756, Xiaomi, Android 16.
- *NABZ Flow Review and Backend Readiness, 24 Dec 2026*: 12 design decisions (D01–D12) and 9 backend gates (G01–G09), from a review of a web prototype.
- Product decision of 24 Dec 2026: stuck home visits auto-close after 3 days.

Status: **Phases 1–4 implemented and committed (24 Dec 2026); Phase 5 (staging deploy, APK build, device retest) in progress.** See section 7 for where the build differs from this plan.

## 1. Root causes (checked in the code)

| ID | Finding | Root cause | Where |
|---|---|---|---|
| D301 | Upload fails: "Unsupported FormDataPart implementation" | **Regression from the Expo SDK 58 upgrade.** Expo now installs its own `fetch` (`expo/src/winter`), which only accepts Blob-like file parts. The app still sends the old React Native `{ uri, name, type }` object. This breaks **all six uploads**, not only the prescription camera: prescription, profile photo, partner document, partner post, help-request photo and lab report. | `frontends/shared/src/api.ts` (6× `form.append(…, file)`), callers in `frontends/mobile/lib/*` |
| U02 | Raw "fetch failed / java.net.UnknownHostException" and the server hostname shown | **Also from SDK 58.** Expo's fetch words network failures differently. `describeNetworkError` and `problem()` only match "network request failed" or "failed to fetch", so the raw text passes through. In addition, `pharmacy.tsx` shows `e.message` directly in two places. | `mobile/lib/api.ts:71`, `mobile/lib/market.ts:77`, `app/(tabs)/pharmacy.tsx:115,154` |
| P201 | Switching pharmacy empties the cart | By design today: the cart holds one store, and `selectStore(other)` empties it ("orders are per store"). | `mobile/lib/cart.tsx`, `lib/cartStore.ts`, `pharmacy.tsx` `selectVendor` |
| D302 | Large text: delivery fee clipped (150%); pay bar under the Android navigation bar (200%) | Bill rows don't wrap: the amount is pushed off-screen. The fixed payment bar has a fixed height and ignores font scale and the bottom inset. | `pharmacy.tsx` cart sheet and footer styles |
| U06 | Large text: medicine names and strengths truncated | The grid is always 3 columns (`numColumns={3}`, tile `maxWidth 32.4%`) and the name is cut at 2 lines (`numberOfLines={2}`). | `pharmacy.tsx:486, 501, 703`, `lib/ProductRow.tsx` |
| U01 | Offline banner covers headings and back buttons | The banner is `position: 'absolute'` over the screen, so nothing moves down to make room. | `mobile/lib/OfflineBanner.tsx` |
| U03 | White status-bar icons on pale screens | `style="light"` is hard-coded on pale screens (partner welcome) and stays when the pale offline banner appears. | `app/partner.tsx`, `app/welcome.tsx`, `lib/BrandHeader.tsx`, `OfflineBanner` |
| U04 | Small touch areas: "Forgot password?" and show-password | The eye button and the text link have no minimum size or `hitSlop`. | `mobile/lib/fields.tsx:27-30`, `app/login.tsx:216` |
| U05 | "You are offline" shown while "Taking new bookings" is on | Wording only. The backend keeps the two independent: **Go online** = on-demand "visit me now" requests (needs a fresh location heartbeat, 10 min); **Taking new bookings** (`isPaused`) = scheduled bookings at the shop. Neither hides work already assigned. | `app/(partner)/staff.tsx:301`, `lib/ShopOverview.tsx:85`, `services/staffAvailabilityService.js`, `services/carePlanService.js:120` |

Two of the high findings (D301, U02) are side effects of the SDK upgrade I did, and the automated tests missed them because:
- the tests run in Node, not in the app's network layer;
- the earlier phone tests didn't upload a file while offline.

The plan adds a test for that gap.

## 2. Architecture of the changes

```
frontends/shared/src
  api.ts            unchanged contract: upload methods still take "a file"
  connection.ts     + isNetworkFailure(err): one rule for every network-error wording
                      (RN, Expo fetch, Java Unknown-host / Connect / SocketTimeout, browser)

frontends/mobile/lib
  upload.ts   NEW   toUploadFile(asset) -> expo-file-system File (a real Blob with
                      name + type). All 6 upload callers go through it.
  api.ts / market.ts  describeNetworkError + problem() use isNetworkFailure;
                      never return raw exception text or the server address
  cart.tsx          one cart PER PHARMACY: { carts: { [storeId]: lines }, active }
  cartStore.ts      save format v2 (reads v1), limits: 5 stores, 50 lines, 24 h each
  textScale.ts NEW  pure rules from fontScale: grid columns, name lines, footer mode
  OfflineBanner.tsx in the layout flow: takes the top inset itself and gives the
                      screens below a top inset of 0 (SafeAreaInsetsContext), so
                      nothing is covered and headers aren't double-padded
  statusBar         one rule: dark icons on light surfaces; light only on the
                      dark brand gradient; dark while the offline banner shows
  fields.tsx        eye button 48x48; links get minHeight 48 / hitSlop

frontends/mobile/app
  (tabs)/pharmacy.tsx   grid columns and name lines from textScale; bill rows wrap;
                          pay bar measures itself + bottom inset, and moves into the
                          scroll at very large text; store chips show "2 items"
  login.tsx, (partner)/staff.tsx, ShopOverview.tsx   touch targets, wording

backend
  services/careVisitSweep.js NEW (or inside carePlanService)
                     every 30 min: visits still REQUESTED/ASSIGNED/CONFIRMED/EN_ROUTE
                     3 days after their date -> the existing NO_SHOW path
                     (session cancelled, refund for that session, no partner pay),
                     compare-and-set on status, SupportAction log, customer notified
  services/cronService.js  + step visitNoShowSweep
  services/liveBoardService.js  VISIT_STUCK keeps alarming at 36 h; label says
                     "auto-closes on <date>"; IN_PROGRESS visits are never auto-closed
```

Design rules for all phases:
- Smallest diff, existing helpers first.
- No change to the API contract, the database schema or payment amounts, except the stuck-visit sweep, which you approved.
- Every behaviour change gets a test.

## 3. Phases

### Phase 1: SDK-upgrade regressions (release blockers)
1. **Uploads (D301).**
   - Add `lib/upload.ts` and route all 6 upload callers through it.
   - Confirm the part keeps the right MIME type and filename. The server checks the type, so a JPEG must still arrive as `image/jpeg`.
   - Tests:
     - a unit test for the adapter;
     - an integration test that posts a real multipart JPEG/PDF to `/pharmacy/prescriptions` with the same shape.
2. **Network errors (U02).**
   - Add `isNetworkFailure` in the shared code, with tests for every known wording.
   - Switch `describeNetworkError` and `problem()` to it, and fix the two raw `e.message` uses in `pharmacy.tsx`.
   - A network failure also marks the connection offline, so the banner and the message agree.
   - Screens that show the banner don't repeat the same error in the page.

### Phase 2: cart per pharmacy (P201)
- Each pharmacy keeps its own cart.
- Checkout uses only the open pharmacy's cart. Placing the order empties only that cart.
- The pharmacy chips show a small "2 items" marker. In the cart sheet: "You also have items at Gulab Chemists."
- Saved carts are encrypted on the phone as today:
  - same account only;
  - each store's cart expires after 24 h;
  - at most 5 stores.
  - Old v1 saves are read and converted.
- Tests in `cartStore.test.ts`: switching keeps both carts, expiry per store, limits, v1→v2 migration.

### Phase 3: large text and layout (D302, U06, U01, U03, U04)
- **Pure rules in `textScale.ts`, unit-tested:**
  - grid columns are 3 at normal text, 2 from 1.3×, 1 from 1.8×;
  - medicine names are never cut below 2 columns;
  - the footer stays fixed up to 1.4×; above that it scrolls with the bill.
- **Bill rows:** the label wraps, and the amount never shrinks or clips.
- **Pay bar:** uses `onLayout` height plus `insets.bottom`, and the scroll content reserves that space.
- **Offline banner:** moves into the layout flow, with the inset handover described above. Check it on Welcome, sign-in, Care, Labs and Permissions.
- **Status bar:** dark icons on pale screens and while the banner shows. Check every screen with a light top.
- **Touch targets:** eye button and "Forgot password?" get at least 48×48 dp. Verify in the layout dump (bounds), as the report did.

### Phase 4: partner wording and stuck visits (U05, plus your decision)
- **Staff dashboard wording:**
  - "**Visit me now** requests: Online / Offline. Needs the app open with location on."
  - "**Scheduled bookings**: Taking / Paused."
  - One line: "These are separate. Visits already booked stay on your list either way."
  - Same wording in `ShopOverview`. No logic change.
- **Stuck-visit auto-close:** as above. Integration tests cover:
  - a visit 3 days old and never started → closed, refunded, no partner pay;
  - an IN_PROGRESS visit → not touched;
  - a visit 2 days old → not touched;
  - two sweeps running at once → refunded once.

### Phase 5: release and retest
- Run the full backend suite, mobile tests, and type checks for mobile, web and shared.
- Deploy the API to staging (the sweep). Commit and push.
- Build the APKs (version ≥ 758). The background build running now has only the cart-address fix.
- **Device retest only when you say so.** Retest list:
  - D301: camera, gallery, PDF upload, and the pharmacist sees the file;
  - U02: offline on Home, Labs, Family, Messages, Refills;
  - P201: switch stores and come back;
  - D302 and U06: text at 1.3×, 1.5× and 2.0× on the pharmacy grid and the cart;
  - U01 and U03: banner on the five screens;
  - U04: layout bounds;
  - U05: wording on a nurse account.

## 4. The design review (D01–D12) and backend gates (G01–G09)

That report reviewed a **web prototype**, not the APK, so most of it is direction for future screens. What the code already answers:

| Gate | Answer from the code | Action |
|---|---|---|
| G05 availability | Answered (see U05): online = on-demand, needs a heartbeat (stale after 10 min); `isPaused` = scheduled bookings; assigned work is never hidden. | Document; Phase 4 wording. |
| G06/G07 duplicate actions | `middleware/idempotency.js` is used on the booking, care marketplace, pharmacy, payment, membership and patient routes; status changes use compare-and-set. | Write a one-page action/idempotency contract (docs only). |
| G03/G04 basket price and stock | No quote ID or expiry. The server re-prices and checks stock when the order is placed; a shortfall returns `OUT_OF_STOCK` details, which the app applies (`applyShortfall`). | Good enough for launch. A "prices changed, review" step (D03/D04) is a later feature. |
| G01 serviceability | Zones and stress level exist, but "outside coverage", "no pharmacy open now" and "couldn't check" are not separate reasons. | Small later change: reason codes in `/pharmacy/vendors/nearby`, and matching empty states (D01). |
| G02 pincode lookup | No pincode-to-area resolver; the app uses GPS or saved/typed addresses. | Later. Needs a provider choice from you. |
| G08 analytics | No production analytics in the app. | Nothing to do until you want analytics. |
| G09 Hindi and screen readers | The app is English-only. | A separate project: needs a native-speaker review of the 30 candidate strings. |

Suggested later batch, after Phases 1–5:
- D01 serviceability reasons and empty states (with G01);
- D07 TalkBack announcements of the result ("Available" / "Not in your area" / "Couldn't check");
- D08 larger quantity buttons, which Phase 3 partly covers.

## 5. Test-access items from the report (not code)

- **Testers' pharmacy logins failed.** Our staging pharmacy accounts work. Give the testers the current passwords one-to-one, or reset them.
- **"No rider account configured".** One exists (Ravi Kumar); share it the same way.
- **Push not observed and OTP off.** These wait on the Firebase project and the SMS provider.
- **Android 13–15 and other models.** Needs more phones or a device farm.

## 6. Order and size

| Phase | Size | Ships in |
|---|---|---|
| 1 Regressions | small | next build (blocker) |
| 2 Cart per pharmacy | medium | next build |
| 3 Large text and layout | medium | next build |
| 4 Wording and stuck visits | small–medium | next build + staging API |
| 5 Release and retest | build ~40 min | when you say test |

## 7. Implementation notes (where the build differs from the plan)

| Phase | Commit | Note |
|---|---|---|
| 1 | 993b811 | As planned. Uploads send `{ name, type, bytes() }` (not an expo-file-system `File`), because Expo's FormData keeps a plain object as-is and its fetch labels the part with our name and type. That way the server's type check doesn't depend on how Expo guesses a file's type. Screens keep their own plain error line when the offline bar also shows; it now offers the retry instead of an exception. |
| 2 | f59072b | As planned. `useCart()` keeps its API, so search and product pages needed no change. The Pharmacy tab follows a store opened elsewhere, and fills in its details from the storefront. |
| 3 | f1a8c45 | **The footer stays fixed.** It doesn't move into the scroll at very large text; instead `BottomSheet` is capped at the screen height and the cart list shrinks and scrolls. That keeps the pay button visible above the navigation bar at every text size, for every sheet. **The offline bar is dark** (ink, with amber accents), so status icons read over it on any screen. |
| 4 | 8551ef4 | **No automatic strike or goodwill credit** on auto-closed no-shows: a strike can auto-pause a shop, and a partner who visited but didn't tap done shouldn't be penalised without a person looking. The desk can still use the existing NO_SHOW decision for that. A prepaid plan's refund is issued when the plan settles (no sessions left open), as for every cancellation. |
