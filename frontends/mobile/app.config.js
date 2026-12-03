/**
 * Expo config (replaces app.json so build-time values can come from env).
 *
 * Two apps from one codebase:
 *   APP_VARIANT unset      → "Nabz" (customers: book staff, order medicines)
 *   APP_VARIANT=partner    → "Nabz Partner" (medical staff, pharmacies, labs)
 *
 * Env (set in eas.json profiles or your shell):
 *   EXPO_PUBLIC_WEB_BASE_URL          website origin used for family tracking links
 *   EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID / EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID / EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID
 *                                     enable "Continue with Google" (customer app)
 *   EXPO_PUBLIC_API_BASE_URL          default API server baked into the build
 *   EXPO_PUBLIC_ALLOW_SERVER_OVERRIDE "true" → login screen lets testers change the server
 *   MEDRUSH_ALLOW_CLEARTEXT           "true" → allow http:// (LAN/emulator testing ONLY)
 *   NABZ_VERSION_CODE                 Android versionCode; must rise with every Play upload (versionCode.js)
 *
 * Push: drop Firebase's google-services.json next to this file to enable FCM.
 */
const fs = require('fs');
const path = require('path');
const { androidVersionCode } = require('./versionCode');

const allowCleartext = process.env.MEDRUSH_ALLOW_CLEARTEXT === 'true';
const IS_PARTNER = process.env.APP_VARIANT === 'partner';
const variant = IS_PARTNER
  ? { name: 'Nabz Partner', slug: 'nabz-partner', scheme: 'nabzpartner', id: 'app.medrush.partner', icon: './assets/partner-icon.png', adaptive: './assets/partner-adaptive-icon.png', color: '#2f7d5b' }
  : { name: 'Nabz', slug: 'medrush', scheme: 'medrush', id: 'app.medrush.mobile', icon: './assets/icon.png', adaptive: './assets/adaptive-icon.png', color: '#b83a50' };
const locationWhy = IS_PARTNER
  ? 'Nabz Partner shares your location with patients while you are online or on the way to a visit.'
  : 'Nabz uses your location to find nearby pharmacies and track deliveries.';
const googleServicesFile = fs.existsSync(path.join(__dirname, 'google-services.json'))
  ? './google-services.json'
  : undefined;
// Without google-services.json the build succeeds but phones get no push (orders,
// visit requests, calls). Set NABZ_REQUIRE_PUSH=1 for store releases to stop such a
// build; otherwise say it loudly in the build log.
if (!googleServicesFile) {
  if (process.env.NABZ_REQUIRE_PUSH === '1') {
    throw new Error('google-services.json is missing: push notifications would not work. Add it, or unset NABZ_REQUIRE_PUSH.');
  }
  console.warn('WARNING: google-services.json not found. This build will have NO push notifications.');
}

module.exports = {
  expo: {
    name: variant.name,
    slug: variant.slug,
    // Customer app: Google sign-in returns to <package>:/oauthredirect.
    scheme: IS_PARTNER ? variant.scheme : [variant.scheme, variant.id],
    version: '0.1.0',
    orientation: 'portrait',
    icon: variant.icon,
    splash: { image: './assets/splash.png', resizeMode: 'contain', backgroundColor: '#f5f3f4' },
    userInterfaceStyle: 'automatic',
    newArchEnabled: true,
    plugins: [
      'expo-router',
      // In-app voice calls (WebRTC): microphone permission and native setup.
      ['@config-plugins/react-native-webrtc', { microphonePermission: 'Nabz uses the microphone for voice calls with your nurse, pharmacy or lab.', cameraPermission: 'Nabz uses the camera to take photos you choose to share.' }],
      // Lets Razorpay open UPI apps directly (Android 11+ package visibility).
      './plugins/withUpiQueries',
      // No black strip under the screens: the system navigation bar takes the tab bar colour.
      './plugins/withNavigationBarTheme',
      // Embed the brand fonts natively (android assets/fonts) so they render even
      // if runtime font loading fails; names match the F.* families in lib/theme.ts.
      [
        'expo-font',
        {
          fonts: [
            'node_modules/@expo-google-fonts/instrument-serif/400Regular/InstrumentSerif_400Regular.ttf',
            'node_modules/@expo-google-fonts/instrument-serif/400Regular_Italic/InstrumentSerif_400Regular_Italic.ttf',
            'node_modules/@expo-google-fonts/manrope/400Regular/Manrope_400Regular.ttf',
            'node_modules/@expo-google-fonts/manrope/500Medium/Manrope_500Medium.ttf',
            'node_modules/@expo-google-fonts/manrope/600SemiBold/Manrope_600SemiBold.ttf',
            'node_modules/@expo-google-fonts/manrope/700Bold/Manrope_700Bold.ttf',
            'node_modules/@expo-google-fonts/manrope/800ExtraBold/Manrope_800ExtraBold.ttf'
          ]
        }
      ],
      'expo-secure-store',
      'expo-audio',
      'expo-video',
      [
        'expo-location',
        {
          locationWhenInUsePermission: locationWhy,
          // Partner app only: stay online (and ring for visit requests) while
          // the app is in the background, via a location foreground service.
          ...(IS_PARTNER ? {
            locationAlwaysAndWhenInUsePermission: 'Nabz Partner uses your location while you are online, even when the app is closed, so nearby patients can book you and track your arrival.',
            isAndroidBackgroundLocationEnabled: true,
            isAndroidForegroundServiceEnabled: true
          } : {})
        }
      ],
      [
        'expo-image-picker',
        {
          cameraPermission: 'Nabz uses the camera to photograph your prescription.',
          photosPermission: 'Nabz lets you attach a prescription photo from your gallery.'
        }
      ],
      [
        'expo-notifications',
        { color: '#b83a50', defaultChannel: 'orders', sounds: ['./assets/sounds/visit_ring.wav'] }
      ],
      [
        'expo-build-properties',
        {
          // WARNING: cleartext (http://) is only for testing against a laptop on
          // the LAN / emulator. Production builds talk to the HTTPS API only.
          android: {
            usesCleartextTraffic: allowCleartext,
            // Expo SDK 52 native modules are compiled with Compose for Kotlin 1.9.25.
            kotlinVersion: '1.9.25'
          }
        }
      ]
    ],
    ios: {
      supportsTablet: true,
      bundleIdentifier: variant.id,
      infoPlist: {
        NSLocationWhenInUseUsageDescription: locationWhy,
        NSCameraUsageDescription: 'Nabz uses the camera to photograph your prescription.',
        NSPhotoLibraryUsageDescription: 'Nabz lets you attach a prescription photo from your gallery.'
      }
    },
    android: {
      package: variant.id, // keep until the Play Store listing is created (changing it = a new app)
      // No Android backup / adb backup of app data (sessions, recipients, health details).
      allowBackup: false,
      adaptiveIcon: { foregroundImage: variant.adaptive, backgroundColor: variant.color },
      versionCode: androidVersionCode(),
      googleServicesFile,
      permissions: [
        'android.permission.INTERNET',
        'android.permission.ACCESS_COARSE_LOCATION',
        'android.permission.ACCESS_FINE_LOCATION',
        'android.permission.CAMERA',
        'android.permission.READ_MEDIA_IMAGES',
        'android.permission.POST_NOTIFICATIONS',
        'android.permission.VIBRATE',
        'android.permission.RECEIVE_BOOT_COMPLETED'
      ],
      // Only what each app needs (Play Store rejects extra permissions):
      // - Partner app keeps background location (rings for visit requests while
      //   online and minimised; see docs/play-store-background-location.md).
      // - Customer app reads one contact the user picks ("book for someone else");
      //   it never writes contacts.
      blockedPermissions: [
        ...(IS_PARTNER ? ['android.permission.READ_CONTACTS'] : ['android.permission.ACCESS_BACKGROUND_LOCATION']),
        'android.permission.WRITE_CONTACTS',
        'android.permission.RECORD_AUDIO',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.SYSTEM_ALERT_WINDOW'
      ]
    },
    extra: {
      apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL || '',
      allowServerOverride: process.env.EXPO_PUBLIC_ALLOW_SERVER_OVERRIDE === 'true',
      variant: IS_PARTNER ? 'partner' : 'customer',
      // Staging only: lets testers outside the launch city use the Jaipur demo area
      // (customer location + staff "Go online"). Never enable in production builds.
      demoArea: process.env.EXPO_PUBLIC_DEMO_AREA === 'true',
      webBaseUrl: process.env.EXPO_PUBLIC_WEB_BASE_URL || '',
      google: {
        androidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || '',
        iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || '',
        webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || ''
      },
      eas: process.env.EAS_PROJECT_ID ? { projectId: process.env.EAS_PROJECT_ID } : undefined
    }
  }
};
