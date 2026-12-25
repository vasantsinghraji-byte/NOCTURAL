import { KeyboardAvoidingView, Platform } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { Outfit_600SemiBold, Outfit_700Bold, Outfit_800ExtraBold } from '@expo-google-fonts/outfit';
import {
  Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold
} from '@expo-google-fonts/manrope';
// Registers the Partner background task before anything renders (must be top-level).
import '@/lib/partnerOnline';
import { AuthProvider } from '@/lib/auth';
import { CartProvider } from '@/lib/cart';
import { WishlistSync } from '@/lib/wishlist';
import { DialogHost } from '@/lib/dialog';
import { LangProvider } from '@/lib/i18n';
import { LoadingScreen } from '@/lib/LoadingScreen';
import { EasyModeProvider } from '@/lib/easyMode';
import { LiveProvider } from '@/lib/live';
import { C, F, IS_DARK } from '@/lib/theme';
import { OfflineArea } from '@/lib/OfflineBanner';
import { BrandGradient, LightStatusBar } from '@/lib/BrandHeader';

/** Native headers (Sign in, Permissions, Join Nabz Partner) on the logo gradient like the rest of the app. */
function BrandHeaderBackground() {
  return (
    <>
      <BrandGradient />
      <LightStatusBar />
    </>
  );
}

export default function RootLayout() {
  // Fonts ship inside the app bundle (no network at runtime).
  const [fontsLoaded, fontError] = useFonts({
    Outfit_600SemiBold, Outfit_700Bold, Outfit_800ExtraBold,
    Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, Manrope_800ExtraBold
  });
  if (!fontsLoaded && !fontError) return <LoadingScreen fontsReady={false} />;

  return (
    <SafeAreaProvider>
      <LangProvider>
        <AuthProvider>
        <WishlistSync />
        <CartProvider>
          <EasyModeProvider>
          <LiveProvider>
          <StatusBar style={IS_DARK ? 'light' : 'dark'} />
          {/* Android 16+ always draws the app edge to edge, so the system no longer
              shrinks the window for the keyboard (adjustResize). Do it here for every
              screen, so a scrolling form keeps the focused field above the keyboard.
              iOS screens keep their own KeyboardAvoidingView; sheets (their own window)
              wrap themselves (lib/keyboardGuard.test.ts). */}
          <OfflineArea>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'android' ? 'padding' : undefined}>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: C.bg },
              headerBackground: BrandHeaderBackground,
              // Screens start below the gradient bar (not underneath it), on both platforms.
              headerTransparent: false,
              headerTintColor: C.onHeader,
              headerTitleStyle: { fontFamily: F.heavy },
              headerTitleAlign: 'center',
              headerShadowVisible: false,
              contentStyle: { backgroundColor: C.bg },
              animation: 'slide_from_right'
            }}
          >
            {/* Customer app */}
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="welcome" options={{ headerShown: false, animation: 'fade' }} />
            <Stack.Screen name="phone" options={{ headerShown: false }} />
            <Stack.Screen name="book" options={{ headerShown: false }} />
            <Stack.Screen name="track" options={{ headerShown: false }} />
            <Stack.Screen name="login" options={{ title: 'Sign in' }} />
            <Stack.Screen name="forgot" options={{ headerShown: false }} />
            <Stack.Screen name="permissions" options={{ title: 'Permissions' }} />
            {/* Care marketplace (physio, home care, labs) */}
            <Stack.Screen name="care/[kind]" options={{ headerShown: false }} />
            <Stack.Screen name="care/shop/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="care/book" options={{ headerShown: false }} />
            <Stack.Screen name="care/plan/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="care/plans" options={{ headerShown: false }} />
            <Stack.Screen name="labs/index" options={{ headerShown: false }} />
            <Stack.Screen name="labs/orders" options={{ headerShown: false }} />
            <Stack.Screen name="labs/order/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="order/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="help/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="rx/[id]" options={{ headerShown: false, animation: 'fade' }} />
            <Stack.Screen name="pharmacy-search" options={{ headerShown: false, animation: 'fade_from_bottom' }} />
            <Stack.Screen name="product/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="addresses" options={{ headerShown: false }} />
            <Stack.Screen name="map" options={{ headerShown: false, animation: 'fade_from_bottom' }} />
            <Stack.Screen name="chat/index" options={{ headerShown: false }} />
            <Stack.Screen name="chat/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="call" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }} />
            <Stack.Screen name="family/index" options={{ headerShown: false }} />
            <Stack.Screen name="refills" options={{ headerShown: false }} />
            <Stack.Screen name="saved" options={{ headerShown: false }} />
            <Stack.Screen name="family/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="care-log/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="care-log/staff/[id]" options={{ headerShown: false }} />
            {/* Partner app (Nabz Partner build) */}
            <Stack.Screen name="partner" options={{ headerShown: false, animation: 'fade' }} />
            <Stack.Screen name="partner-apply" options={{ title: 'Join Nabz Partner' }} />
            <Stack.Screen name="store-settings" options={{ headerShown: false }} />
            <Stack.Screen name="(partner)" options={{ headerShown: false, animation: 'fade' }} />
            <Stack.Screen name="partner-account" options={{ headerShown: false }} />
            <Stack.Screen name="verification" options={{ headerShown: false }} />
          </Stack>
          </KeyboardAvoidingView>
          </OfflineArea>
          <DialogHost />
          </LiveProvider>
          </EasyModeProvider>
        </CartProvider>
        </AuthProvider>
      </LangProvider>
    </SafeAreaProvider>
  );
}
