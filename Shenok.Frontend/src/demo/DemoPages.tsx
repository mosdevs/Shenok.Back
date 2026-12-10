import React from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ActionButton, Card, IconButton, SectionTitle } from '../components/ui';
import { theme } from '../theme';
import { DEMO_CONTENT_ENABLED, demoPages, type DemoEpisode, type DemoPage } from './catalog';

export function DemoShelf({ onOpenPage }: { onOpenPage: (id: string) => void }) {
  if (!DEMO_CONTENT_ENABLED) return null;

  return <View style={styles.shelf}>
    <SectionTitle title="برای امتحان کردن شنوک" />
    <Text style={styles.shelfDescription}>۳ صفحهٔ نمونه با ۶ قطعهٔ کوتاه؛ بدون نیاز به بارگذاری فایل.</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cardList}>
      {demoPages.map((page) => <Pressable key={page.id} onPress={() => onOpenPage(page.id)} accessibilityRole="button" accessibilityLabel={`باز کردن صفحهٔ نمونه ${page.title}`} style={({ pressed }) => [styles.sampleCard, pressed && styles.pressed]}>
        <Image source={page.cover} style={styles.cover} accessibilityLabel={`تصویر جلد ${page.title}`} />
        <View style={styles.cardBody}>
          <View style={styles.badge}><Text style={styles.badgeText}>محتوای نمونه</Text></View>
          <Text style={styles.title}>{page.title}</Text>
          <Text style={styles.subtitle}>{page.subtitle}</Text>
          <Text style={styles.meta}>{page.episodes.length} قطعه · {page.category}</Text>
        </View>
      </Pressable>)}
    </ScrollView>
  </View>;
}

export function DemoPageScreen({ page, onBack, onPlay }: { page: DemoPage; onBack: () => void; onPlay: (episode: DemoEpisode) => void }) {
  const total = page.episodes.reduce((sum, episode) => sum + episode.duration, 0);
  return <ScrollView contentContainerStyle={styles.detailContent}>
    <View style={styles.header}><IconButton label="بازگشت ›" onPress={onBack} /><Text style={styles.headerLabel}>صفحهٔ نمونه</Text></View>
    <Card style={styles.hero}>
      <Image source={page.cover} style={styles.detailCover} accessibilityLabel={`تصویر جلد ${page.title}`} />
      <View style={styles.badge}><Text style={styles.badgeText}>{page.category}</Text></View>
      <Text style={styles.detailTitle}>{page.title}</Text>
      <Text style={styles.detailSubtitle}>{page.subtitle}</Text>
      <Text style={styles.creator}>{page.creator} · {page.episodes.length} قطعه · {durationLabel(total)}</Text>
      <ActionButton label="پخش از ابتدا" onPress={() => onPlay(page.episodes[0])} style={styles.playAll} />
    </Card>
    <SectionTitle title="دربارهٔ این صفحه" />
    <Text style={styles.description}>{page.description}</Text>
    <SectionTitle title="قسمت‌ها" />
    {page.episodes.map((episode, index) => <Pressable key={episode.id} onPress={() => onPlay(episode)} accessibilityRole="button" accessibilityLabel={`پخش ${episode.title}`} style={({ pressed }) => [styles.episode, pressed && styles.pressed]}>
      <View style={styles.episodeNumber}><Text style={styles.number}>{index + 1}</Text></View>
      <View style={styles.episodeCopy}>
        <Text style={styles.title}>{episode.title}</Text>
        <Text style={styles.episodeDescription}>{episode.description}</Text>
        <Text style={styles.meta}>{durationLabel(episode.duration)} · بی‌کلام</Text>
      </View>
      <Text style={styles.playGlyph}>▶</Text>
    </Pressable>)}
    <Text style={styles.disclosure}>این مجموعهٔ آزمایشی داخل برنامه قرار دارد. پخش آن آفلاین است و دنبال‌کردن، خرید یا ثبت پیشرفت در سرور را شبیه‌سازی نمی‌کند.</Text>
  </ScrollView>;
}

function durationLabel(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  shelf: { marginTop: 7 },
  shelfDescription: { color: theme.colors.muted, textAlign: 'right', fontSize: 12, lineHeight: 20, marginTop: -3, marginBottom: 12 },
  cardList: { flexDirection: 'row-reverse', gap: 12, paddingBottom: 8 },
  sampleCard: { width: 222, borderRadius: 22, overflow: 'hidden', backgroundColor: theme.colors.surface },
  cover: { width: 222, height: 166, resizeMode: 'cover' },
  cardBody: { padding: 13, gap: 5, alignItems: 'flex-end' },
  badge: { backgroundColor: theme.colors.surfaceSoft, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8, alignSelf: 'flex-end' },
  badgeText: { color: theme.colors.teal, fontSize: 10, fontWeight: '700' },
  title: { color: theme.colors.ink, fontSize: 15, fontWeight: '800', textAlign: 'right', lineHeight: 23 },
  subtitle: { color: theme.colors.muted, fontSize: 12, textAlign: 'right', lineHeight: 20, minHeight: 40 },
  meta: { color: theme.colors.teal, fontSize: 11, textAlign: 'right', marginTop: 4, lineHeight: 18 },
  pressed: { opacity: 0.8 },
  detailContent: { padding: 20, paddingTop: 13, paddingBottom: 32 },
  header: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center', marginBottom: 15 },
  headerLabel: { color: theme.colors.muted, fontSize: 13, fontWeight: '700' },
  hero: { padding: 14 },
  detailCover: { width: '100%', aspectRatio: 1.4, resizeMode: 'cover', borderRadius: 17, marginBottom: 14 },
  detailTitle: { color: theme.colors.ink, fontSize: 24, fontWeight: '800', textAlign: 'right', lineHeight: 34, marginTop: 10 },
  detailSubtitle: { color: theme.colors.muted, fontSize: 14, textAlign: 'right', lineHeight: 24, marginTop: 4 },
  creator: { color: theme.colors.teal, fontSize: 11, lineHeight: 20, textAlign: 'right', marginTop: 8 },
  playAll: { marginTop: 15 },
  description: { color: theme.colors.muted, textAlign: 'right', fontSize: 14, lineHeight: 26 },
  episode: { flexDirection: 'row-reverse', alignItems: 'center', gap: 11, padding: 14, backgroundColor: theme.colors.surface, borderRadius: 18, marginBottom: 10 },
  episodeNumber: { backgroundColor: theme.colors.surfaceSoft, width: 32, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  number: { color: theme.colors.teal, fontSize: 13, fontWeight: '700' },
  episodeCopy: { flex: 1 },
  episodeDescription: { color: theme.colors.muted, fontSize: 12, textAlign: 'right', lineHeight: 21, marginTop: 4 },
  playGlyph: { color: theme.colors.coral, fontSize: 18 },
  disclosure: { color: theme.colors.muted, textAlign: 'right', fontSize: 11, lineHeight: 21, marginTop: 16 },
});
