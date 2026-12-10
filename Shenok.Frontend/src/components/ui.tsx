import React from 'react';
import { Image, ImageBackground, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { theme } from '../theme';

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <View style={styles.brandRow}>
      <View style={styles.brandIcon}><Text style={styles.brandWave}>≈</Text></View>
      <Text style={[styles.brandText, compact && styles.brandTextCompact]}>شنوک</Text>
    </View>
  );
}

export function PageArt({ cover, title, size = 78 }: { cover?: string | null; title?: string; size?: number }) {
  const style = { width: size, height: size, borderRadius: size > 100 ? 24 : 18 };
  if (cover) {
    return <ImageBackground source={{ uri: cover }} imageStyle={{ borderRadius: style.borderRadius }} style={[styles.art, style]}>
      <View style={styles.artOverlay}><Text style={styles.artGlyph}>♫</Text></View>
    </ImageBackground>;
  }
  const seed = (title || 'شنوک').length % 3;
  const color = [theme.colors.teal, theme.colors.coralDeep, '#87634D'][seed];
  return <View style={[styles.art, style, { backgroundColor: color }]}><Text style={styles.artGlyph}>≈</Text><Text numberOfLines={2} style={styles.artLabel}>{title || 'شنوک'}</Text></View>;
}

export function ActionButton({ label, onPress, variant = 'primary', disabled = false, style }: {
  label: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'quiet'; disabled?: boolean; style?: ViewStyle;
}) {
  return <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.button, styles[`button_${variant}`], disabled && styles.disabled, pressed && !disabled && styles.pressed, style]}>
    <Text style={[styles.buttonText, variant !== 'primary' && styles.buttonTextDark]}>{label}</Text>
  </Pressable>;
}

export function IconButton({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}><Text style={styles.iconText}>{label}</Text></Pressable>;
}

export function Field({ label, value, onChangeText, placeholder, secureTextEntry, keyboardType, autoCapitalize, multiline, style, rightToLeft = true, ...props }: TextInputProps & {
  label: string; value: string; onChangeText: (value: string) => void; rightToLeft?: boolean;
}) {
  return <View style={styles.fieldWrap}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <TextInput
      {...props}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={theme.colors.muted}
      secureTextEntry={secureTextEntry}
      keyboardType={keyboardType}
      autoCapitalize={autoCapitalize || 'none'}
      multiline={multiline}
      textAlign={rightToLeft ? 'right' : 'left'}
      style={[styles.input, multiline && styles.multiline, style]}
    />
  </View>;
}

export function SectionTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return <View style={styles.sectionRow}>
    {action && onAction ? <Pressable onPress={onAction}><Text style={styles.link}>{action}</Text></Pressable> : <View />}
    <Text style={styles.sectionTitle}>{title}</Text>
  </View>;
}

export function EmptyNotice({ title, detail }: { title: string; detail: string }) {
  return <View style={styles.empty}><Text style={styles.emptyGlyph}>♫</Text><Text style={styles.emptyTitle}>{title}</Text><Text style={styles.emptyDetail}>{detail}</Text></View>;
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function InlineMessage({ message, error = false }: { message: string; error?: boolean }) {
  return <View style={[styles.inline, error && styles.inlineError]}><Text style={[styles.inlineText, error && styles.inlineErrorText]}>{message}</Text></View>;
}

const styles = StyleSheet.create({
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandIcon: { width: 38, height: 38, borderRadius: 14, backgroundColor: theme.colors.coral, alignItems: 'center', justifyContent: 'center' },
  brandWave: { color: theme.colors.white, fontSize: 25, fontWeight: '800', marginTop: -4 },
  brandText: { color: theme.colors.ink, fontSize: 23, fontWeight: '800' },
  brandTextCompact: { fontSize: 18 },
  art: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  artOverlay: { flex: 1, width: '100%', backgroundColor: 'rgba(23, 36, 38, 0.28)', alignItems: 'center', justifyContent: 'center' },
  artGlyph: { color: theme.colors.white, fontSize: 35, fontWeight: '800' },
  artLabel: { color: theme.colors.white, fontSize: 11, fontWeight: '700', textAlign: 'center', paddingHorizontal: 6, position: 'absolute', bottom: 6 },
  button: { minHeight: 50, paddingHorizontal: 18, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  button_primary: { backgroundColor: theme.colors.coral },
  button_secondary: { backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.line },
  button_quiet: { backgroundColor: theme.colors.surfaceSoft },
  buttonText: { color: theme.colors.white, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  buttonTextDark: { color: theme.colors.ink },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.99 }] },
  iconButton: { minWidth: 42, minHeight: 42, borderRadius: 15, backgroundColor: theme.colors.surfaceSoft, justifyContent: 'center', alignItems: 'center' },
  iconText: { color: theme.colors.ink, fontSize: 18, fontWeight: '700' },
  fieldWrap: { marginBottom: 13 },
  fieldLabel: { color: theme.colors.ink, fontSize: 13, fontWeight: '700', marginBottom: 7, textAlign: 'right' },
  input: { minHeight: 50, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: theme.colors.surfaceSoft, borderWidth: 1, borderColor: '#EDE4E1', color: theme.colors.ink, fontSize: 15 },
  multiline: { minHeight: 86, textAlignVertical: 'top' },
  sectionRow: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center', marginTop: 22, marginBottom: 12 },
  sectionTitle: { fontSize: 19, fontWeight: '800', color: theme.colors.ink, textAlign: 'right' },
  link: { fontSize: 13, color: theme.colors.teal, fontWeight: '700' },
  card: { borderRadius: 22, backgroundColor: theme.colors.surface, padding: 16, shadowColor: '#462314', shadowOpacity: 0.06, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  empty: { alignItems: 'center', paddingVertical: 30, paddingHorizontal: 22, backgroundColor: theme.colors.surfaceSoft, borderRadius: 22, marginVertical: 10 },
  emptyGlyph: { color: theme.colors.coral, fontSize: 32, fontWeight: '800', marginBottom: 10 },
  emptyTitle: { color: theme.colors.ink, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptyDetail: { color: theme.colors.muted, fontSize: 13, textAlign: 'center', lineHeight: 21, marginTop: 6 },
  inline: { padding: 12, borderRadius: 14, backgroundColor: theme.colors.tealTint, marginVertical: 8 },
  inlineError: { backgroundColor: '#FFEFEC' },
  inlineText: { color: theme.colors.teal, fontSize: 13, textAlign: 'right', lineHeight: 20 },
  inlineErrorText: { color: theme.colors.error },
});
