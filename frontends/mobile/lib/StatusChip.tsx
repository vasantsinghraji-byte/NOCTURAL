import { View, StyleSheet } from 'react-native';
import { Text } from './T';
import { C, F, R } from './theme';
import { statusTone, statusWords, type StatusTone } from './statusTone';

const CHIP: Record<StatusTone, { bg: string; fg: string }> = {
  live: { bg: C.brand, fg: '#ffffff' },
  waiting: { bg: C.amberSoft, fg: C.amber },
  done: { bg: C.mintSoft, fg: C.mint },
  stopped: { bg: C.cardAlt, fg: C.muted }
};

/** A status chip coloured by what the status means: live, waiting, done or stopped. */
export function StatusChip({ status, label }: { status: string; label?: string }) {
  const c = CHIP[statusTone(status)];
  return (
    <View style={[styles.chip, { backgroundColor: c.bg }]}>
      <Text style={[styles.text, { color: c.fg }]}>{label || statusWords(status)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: R.full, alignSelf: 'flex-start' },
  text: { fontSize: 11.5, fontFamily: F.bold }
});
