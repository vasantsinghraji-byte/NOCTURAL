import { Vibration } from 'react-native';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

/**
 * Call-style ringing for a visit offer while the Partner app is on screen:
 * the ringtone loops at full volume with a repeating vibration until the
 * partner accepts, declines or the offer expires.
 */
let player: AudioPlayer | null = null;
let starting: Promise<void> | null = null;

export function startRinging(): Promise<void> {
  if (player || starting) return starting || Promise.resolve();
  starting = (async () => {
    try {
      // Ring even in silent mode, and don't just duck under other audio.
      await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'doNotMix', shouldPlayInBackground: false });
      const p = createAudioPlayer(require('../assets/sounds/visit_ring.wav'));
      p.loop = true;
      p.volume = 1.0;
      p.play();
      player = p;
    } catch {
      // No audio (e.g. silent hardware switch): the vibration still alerts.
    }
    Vibration.vibrate([0, 800, 400, 800, 1200], true);
  })().finally(() => { starting = null; });
  return starting;
}

export async function stopRinging(): Promise<void> {
  if (starting) await starting;
  Vibration.cancel();
  const current = player;
  player = null;
  if (current) {
    try { current.pause(); } catch { /* already stopped */ }
    try { current.remove(); } catch { /* already released */ }
  }
}
