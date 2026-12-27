import { Pressable, StyleSheet, Text, TextInput, type TextInputProps } from 'react-native';
import { colors } from '../../../packages/ui-tokens/src';

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pad: { padding: 12, gap: 8 },
  panel: { backgroundColor: colors.panel, padding: 10 },
  text: { color: colors.text, fontSize: 15 },
  muted: { color: colors.muted, fontSize: 12 },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  input: { backgroundColor: colors.raised, color: colors.text, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  bubble: { maxWidth: '82%', borderRadius: 14, padding: 10, gap: 4 },
});

export function Btn({ label, onPress, color = colors.raised }: { label: string; onPress(): void; color?: string }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={({ pressed }) => ({ backgroundColor: color, borderRadius: 10, padding: 10, alignItems: 'center', opacity: pressed ? 0.6 : 1 })}>
      <Text style={s.text}>{label}</Text>
    </Pressable>
  );
}
export const Field = (p: TextInputProps) => (
  <TextInput placeholderTextColor={colors.muted} autoCapitalize="none" {...p} style={[s.input, p.style]} />
);
