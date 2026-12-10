import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon, type AppIconName } from './AppIcon';
import { theme } from '../theme';

export type DockTab = 'home' | 'search' | 'library' | 'profile';

type BottomDockProps = {
  active?: DockTab;
  onSelect: (tab: DockTab) => void;
  onScan: () => void;
};

type DockItem = { key: DockTab; label: string; icon: AppIconName };

const leftItems: readonly DockItem[] = [
  { key: 'profile', label: 'پروفایل', icon: 'user' },
  { key: 'library', label: 'کتابخانه من', icon: 'bookmark' },
];
const rightItems: readonly DockItem[] = [
  { key: 'search', label: 'جستجو', icon: 'search' },
  { key: 'home', label: 'کاوش', icon: 'compass' },
];

export function BottomDock({ active, onSelect, onScan }: BottomDockProps) {
  const insets = useSafeAreaInsets();
  const renderItem = (item: DockItem) => {
    const selected = active === item.key;
    return <Pressable
      key={item.key}
      accessibilityRole="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected }}
      onPress={() => onSelect(item.key)}
      style={({ pressed }) => [styles.item, pressed && styles.pressed]}
    >
      <AppIcon name={item.icon} size={23} color={selected ? theme.colors.coral : theme.colors.muted} filled={selected && item.key === 'home'} />
      <Text numberOfLines={1} maxFontSizeMultiplier={1.35} style={[styles.label, selected && styles.activeLabel]}>{item.label}</Text>
    </Pressable>;
  };

  return <View style={[styles.container, { paddingBottom: Math.max(12, insets.bottom) }]}>
    <View style={styles.dock}>
      {leftItems.map(renderItem)}
      <View style={styles.scanSlot}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="اسکن کارت صوتی"
          accessibilityHint="دوربین یا گالری را برای شناسایی کارت صوتی باز می‌کند"
          onPress={onScan}
          style={({ pressed }) => [styles.scan, pressed && styles.scanPressed]}
        ><AppIcon name="scan" size={31} color={theme.colors.white} /></Pressable>
      </View>
      {rightItems.map(renderItem)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  container: { width: '100%', paddingHorizontal: 20, paddingTop: 20, backgroundColor: theme.colors.background },
  dock: { width: '100%', maxWidth: 540, alignSelf: 'center', height: 76, flexDirection: 'row', ...(Platform.OS === 'web' ? {} : { direction: 'ltr' as const }), alignItems: 'center', paddingHorizontal: 8, borderRadius: 40, backgroundColor: 'rgba(255,255,255,0.96)', shadowColor: '#462314', shadowOpacity: 0.09, shadowRadius: 22, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  item: { flex: 1, minWidth: 44, minHeight: 54, alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 24 },
  label: { fontFamily: 'Vazirmatn', fontSize: 10, lineHeight: 18, textAlign: 'center', color: theme.colors.muted },
  activeLabel: { fontFamily: 'VazirmatnBold', color: theme.colors.coralDeep },
  scanSlot: { width: 72, alignItems: 'center', justifyContent: 'center' },
  scan: { width: 64, height: 64, transform: [{ translateY: -18 }], alignItems: 'center', justifyContent: 'center', borderRadius: 32, backgroundColor: theme.colors.coral, shadowColor: theme.colors.coral, shadowOpacity: 0.34, shadowRadius: 15, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
  pressed: { opacity: 0.65, backgroundColor: theme.colors.surfaceSoft },
  scanPressed: { opacity: 0.85, transform: [{ translateY: -18 }, { scale: 0.94 }] },
});
