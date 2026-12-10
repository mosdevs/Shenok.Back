import React from 'react';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';
import { AppIcon, type AppIconName } from '../AppIcon';
import { homeCategories, persianNumber, type EditorialItem, type HomeCategory } from '../../content/editorial';
import { theme } from '../../theme';

export const homeShadow = { shadowColor: '#462314', shadowOpacity: 0.055, shadowRadius: 18, shadowOffset: { width: 0, height: 7 }, elevation: 2 };

export function RoundButton({ icon, label, onPress, accent = false, style }: {
  icon: AppIconName; label: string; onPress: () => void; accent?: boolean; style?: StyleProp<ViewStyle>;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={3} style={({ pressed }) => [s.roundButton, accent && s.roundAccent, style, pressed && s.pressed]}>
    <AppIcon name={icon} size={21} color={accent ? '#FFFFFF' : theme.colors.ink} filled={icon === 'play' || icon === 'pause'} />
  </Pressable>;
}

export function HomeSectionHeading({ title, subtitle, icon = 'sparkles', action = 'مشاهده همه', onAction }: {
  title: string; subtitle?: string; icon?: AppIconName; action?: string; onAction?: () => void;
}) {
  return <View style={s.sectionHeading}>
    <View style={s.headingCopy}>
      <View style={s.headingTitle}><View style={s.headingIcon}><AppIcon name={icon} size={18} color={theme.colors.coral} /></View><Text accessibilityRole="header" style={[s.sectionTitle, title.length > 24 && { fontSize: 16 }]}>{title}</Text></View>
      {subtitle ? <Text style={s.sectionSubtitle}>{subtitle}</Text> : null}
    </View>
    {onAction ? <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={`${action}؛ ${title}`} style={({ pressed }) => [s.sectionAction, pressed && s.pressed]}><Text style={s.actionLabel}>{action}</Text><AppIcon name="arrow-left" size={16} color={theme.colors.coralDeep} /></Pressable> : null}
  </View>;
}

export function CategoryTile({ category, onPress }: { category: HomeCategory; onPress: () => void }) {
  const compact = useWindowDimensions().width < 360;
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`کاوش در ${category.title}`} style={({ pressed }) => [s.categoryTile, compact && { paddingHorizontal: 8, gap: 6 }, pressed && s.pressed]}>
    <View style={[s.categoryIcon, compact && { width: 34, height: 34 }, { backgroundColor: category.tint }]}><AppIcon name={category.icon} color={category.color} size={compact ? 21 : 24} /></View>
    <View style={s.categoryCopy}><Text numberOfLines={2} style={[s.categoryTitle, compact && { fontSize: 11 }]}>{category.title}</Text><Text numberOfLines={1} style={s.categoryDetail}>{category.detail}</Text></View>
  </Pressable>;
}

export function FeatureCard({ item, onPress, preview = true }: { item: { title: string; subtitle: string; image?: ImageSourcePropType }; onPress: () => void; preview?: boolean }) {
  return <View style={s.featureCard}>
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${preview ? 'مشاهده پیش‌نمایش' : 'باز کردن'} ${item.title}`} style={({ pressed }) => [s.featureImageWrap, pressed && s.pressed]}>
      {item.image ? <Image source={item.image} style={s.featureImage} accessibilityLabel={item.title} /> : <View style={s.fallbackArt}><AppIcon name="headphones" size={72} color="#B8E7F7" /></View>}
      <View style={s.imageShade} />
      <View style={s.imageBadge}><AppIcon name="headphones" size={13} color={theme.colors.coralDeep} /><Text style={s.badgeText}>{preview ? 'ویترین شنوک' : 'منتشرشده در شنوک'}</Text></View>
      <View style={s.featureOverline}><Text style={s.overlineText}>{preview ? 'پیش‌نمایش' : 'پیشنهاد برای شنیدن'}</Text><View style={s.liveDot} /></View>
    </Pressable>
    <View style={s.featureBottom}>
      <Pressable onPress={onPress} accessibilityRole="button" style={s.featureCopy}><Text style={s.featureTitle}>{item.title}</Text><Text style={s.featureSubtitle}>{item.subtitle}</Text></Pressable>
      <RoundButton icon={preview ? 'plus' : 'chevron-left'} label={`${preview ? 'درباره' : 'باز کردن'} ${item.title}`} onPress={onPress} style={s.featureMore} />
    </View>
  </View>;
}

export function TopicCard({ title, detail, icon, color, image, onPress }: { title: string; detail: string; icon: AppIconName; color: string; image?: ImageSourcePropType; onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title} style={({ pressed }) => [s.topicCard, pressed && s.pressed]}>
    <View style={[s.topicArtwork, { backgroundColor: color }]}>{image ? <Image source={image} style={s.topicImage} /> : <View style={s.topicInner}><AppIcon name={icon} color="#FFFFFF" size={29} /></View>}</View>
    <Text numberOfLines={2} style={s.topicTitle}>{title}</Text><Text numberOfLines={1} style={s.topicDetail}>{detail}</Text>
  </Pressable>;
}

export function PodcastCard({ title, subtitle, image, badge, footer, onPress, width = 272 }: {
  title: string; subtitle: string; image?: ImageSourcePropType; badge?: string; footer: string; onPress: () => void; width?: number;
}) {
  return <View style={[s.podcastCard, { width }]}>
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`باز کردن ${title}`} style={({ pressed }) => [s.podcastImageWrap, pressed && s.pressed]}>
      {image ? <Image source={image} style={s.podcastImage} accessibilityLabel={title} /> : <View style={s.fallbackArt}><AppIcon name="headphones" size={56} color="#B8E7F7" /></View>}
      {badge ? <View style={s.podcastBadge}><AppIcon name="sparkles" size={12} color="#FFFFFF" /><Text style={s.podcastBadgeText}>{badge}</Text></View> : null}
    </Pressable>
    <View style={s.podcastCopy}><Text style={s.podcastTitle} numberOfLines={2}>{title}</Text><Text style={s.podcastSubtitle} numberOfLines={1}>{subtitle}</Text>
      <View style={s.podcastFooter}><View style={s.footerIcon}><AppIcon name="headphones" size={12} color={theme.colors.coralDeep} /></View><Text style={s.footerText}>{footer}</Text><AppIcon name="chevron-left" color={theme.colors.muted} size={15} /></View>
    </View>
    <RoundButton icon="arrow-left" label={`مشاهده ${title}`} onPress={onPress} accent style={s.podcastPlay} />
  </View>;
}

export function EditorialBanner({ item, onPress }: { item: EditorialItem; onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`مشاهده پیش‌نمایش ${item.title}`} style={({ pressed }) => [s.editorialBanner, pressed && s.pressed]}><Image source={item.image} style={s.bannerImage} accessibilityLabel={item.title} /><View style={s.bannerCaption}><Text style={s.bannerTitle}>{item.title}</Text><AppIcon name="arrow-left" color={theme.colors.ink} size={18} /></View></Pressable>;
}

export function RankedRow({ rank, title, subtitle, image, detail, preview = false, onPress }: { rank: number; title: string; subtitle: string; image?: ImageSourcePropType; detail: string; preview?: boolean; onPress: () => void }) {
  const tint = rank === 1 ? theme.colors.coralDeep : theme.colors.teal;
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${persianNumber(rank)}. ${title}`} style={({ pressed }) => [s.rankedCard, pressed && s.pressed]}>
    <View style={s.rankedMain}><Text style={[s.rank, { color: tint }]}>{persianNumber(String(rank).padStart(2, '0'))}</Text>
      {image ? <Image source={image} style={s.rankImage} accessibilityLabel={title} /> : <View style={[s.rankImage, s.rankFallback]}><AppIcon name="headphones" color={theme.colors.teal} /></View>}
      <View style={s.rankCopy}><Text style={s.rankTitle} numberOfLines={2}>{title}</Text><Text style={s.rankSubtitle} numberOfLines={1}>{subtitle}</Text></View>
      <View style={[s.rankArrow, { backgroundColor: rank === 1 ? theme.colors.coral : theme.colors.tealTint }]}><AppIcon name="chevron-left" size={22} color={rank === 1 ? '#FFFFFF' : theme.colors.teal} /></View>
    </View>
    <View style={s.rankFooter}><AppIcon name={preview ? 'info' : 'user'} color={tint} size={13} /><Text style={[s.rankDetail, { color: tint }]}>{detail}</Text><Text style={s.rankTag}>{preview ? 'پیش‌نمایش' : 'صفحه منتشرشده'}</Text></View>
  </Pressable>;
}

export function PreviewListRow({ item, onPress }: { item: EditorialItem; onPress: () => void }) {
  const category = homeCategories.find((value) => value.id === item.category)!;
  return <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.previewRow, pressed && s.pressed]}><Image source={item.image} style={s.rankImage} /><View style={s.rankCopy}><Text style={s.rankTitle}>{item.title}</Text><Text style={s.rankSubtitle}>{category.title} · پیش‌نمایش</Text></View><AppIcon name="chevron-left" color={theme.colors.muted} size={20} /></Pressable>;
}

const s = StyleSheet.create({
  pressed: { opacity: 0.72, transform: [{ scale: 0.985 }] },
  roundButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#F0EDED', justifyContent: 'center', alignItems: 'center' },
  roundAccent: { backgroundColor: theme.colors.coral, shadowColor: theme.colors.coral, shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  sectionHeading: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 14 },
  headingCopy: { flex: 1 }, headingTitle: { flexDirection: 'row-reverse', alignItems: 'center', gap: 7 },
  headingIcon: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#FFF0EB', justifyContent: 'center', alignItems: 'center' },
  sectionTitle: { fontFamily: 'VazirmatnBold', fontSize: 18, lineHeight: 30, textAlign: 'right', color: theme.colors.ink, flexShrink: 1 },
  sectionSubtitle: { fontFamily: 'Vazirmatn', fontSize: 11, lineHeight: 21, textAlign: 'right', color: theme.colors.muted, marginTop: 3 },
  sectionAction: { minHeight: 44, flexDirection: 'row-reverse', alignItems: 'center', gap: 5, paddingLeft: 2 },
  actionLabel: { fontFamily: 'VazirmatnBold', fontSize: 11, color: theme.colors.coralDeep },
  categoryTile: { width: '47.5%', flexDirection: 'row-reverse', alignItems: 'center', gap: 9, paddingVertical: 12, paddingHorizontal: 11, borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#F1EBE7', ...homeShadow, shadowOpacity: 0.025, elevation: 1 },
  categoryIcon: { height: 43, width: 43, borderRadius: 23, alignItems: 'center', justifyContent: 'center' }, categoryCopy: { flex: 1 },
  categoryTitle: { fontFamily: 'VazirmatnBold', fontSize: 12, lineHeight: 23, color: theme.colors.ink, textAlign: 'right' },
  categoryDetail: { fontFamily: 'Vazirmatn', fontSize: 10, lineHeight: 19, textAlign: 'right', color: theme.colors.muted },
  featureCard: { borderRadius: 30, padding: 11, backgroundColor: '#FFFFFF', ...homeShadow },
  featureImageWrap: { height: 222, borderRadius: 23, borderBottomLeftRadius: 42, overflow: 'hidden', backgroundColor: '#EAE7E7' }, featureImage: { height: '100%', width: '100%', resizeMode: 'cover' },
  imageShade: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 50, backgroundColor: '#1C1B1B18' },
  imageBadge: { position: 'absolute', bottom: 12, right: 12, flexDirection: 'row-reverse', alignItems: 'center', gap: 5, backgroundColor: '#FFFFFFEB', borderRadius: 30, paddingVertical: 5, paddingHorizontal: 10 }, badgeText: { fontFamily: 'VazirmatnBold', fontSize: 10, color: theme.colors.ink },
  featureOverline: { position: 'absolute', top: 12, right: 12, flexDirection: 'row-reverse', alignItems: 'center', gap: 5, borderRadius: 20, paddingHorizontal: 9, paddingVertical: 4, backgroundColor: '#FFFFFFE8' },
  overlineText: { fontFamily: 'Vazirmatn', fontSize: 10, color: theme.colors.muted }, liveDot: { width: 5, height: 5, backgroundColor: theme.colors.coral, borderRadius: 3 },
  featureBottom: { flexDirection: 'row-reverse', alignItems: 'center', gap: 8, padding: 6, paddingTop: 14, paddingBottom: 10 }, featureCopy: { flex: 1 },
  featureTitle: { fontFamily: 'VazirmatnBold', fontSize: 19, lineHeight: 31, color: theme.colors.ink, textAlign: 'right' },
  featureSubtitle: { fontFamily: 'Vazirmatn', fontSize: 11, lineHeight: 21, textAlign: 'right', color: theme.colors.muted, marginTop: 4 }, featureMore: { width: 40, height: 40 },
  topicCard: { width: 103, alignItems: 'center', paddingBottom: 3 }, topicArtwork: { width: 80, height: 80, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginBottom: 9, overflow: 'hidden' }, topicInner: { width: 49, height: 49, borderRadius: 18, backgroundColor: '#FFFFFF22', alignItems: 'center', justifyContent: 'center' }, topicImage: { width: '100%', height: '100%', resizeMode: 'cover' },
  topicTitle: { fontFamily: 'VazirmatnBold', fontSize: 12, textAlign: 'center', color: theme.colors.ink }, topicDetail: { fontFamily: 'Vazirmatn', fontSize: 10, color: theme.colors.muted, textAlign: 'center', marginTop: 4 },
  podcastCard: { backgroundColor: '#FFFFFF', borderRadius: 24, padding: 10, ...homeShadow, marginBottom: 7 }, podcastImageWrap: { height: 163, borderRadius: 19, borderBottomLeftRadius: 45, overflow: 'hidden' }, podcastImage: { width: '100%', height: '100%', resizeMode: 'cover' },
  fallbackArt: { flex: 1, backgroundColor: '#1D4E5B', alignItems: 'center', justifyContent: 'center' },
  podcastBadge: { position: 'absolute', right: 8, top: 9, backgroundColor: theme.colors.coral, borderRadius: 20, flexDirection: 'row-reverse', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4 }, podcastBadgeText: { fontFamily: 'Vazirmatn', fontSize: 9, color: '#FFFFFF' },
  podcastCopy: { paddingHorizontal: 3, paddingTop: 15 }, podcastTitle: { fontFamily: 'VazirmatnBold', fontSize: 14, lineHeight: 25, textAlign: 'right', color: theme.colors.ink }, podcastSubtitle: { fontFamily: 'Vazirmatn', fontSize: 11, lineHeight: 22, textAlign: 'right', color: theme.colors.muted, marginTop: 3 },
  podcastFooter: { flexDirection: 'row-reverse', alignItems: 'center', gap: 5, borderTopWidth: 1, borderTopColor: '#F2EDE9', marginTop: 9, paddingTop: 9, paddingBottom: 1 }, footerIcon: { backgroundColor: '#FFF0EB', borderRadius: 12, width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }, footerText: { fontFamily: 'Vazirmatn', color: theme.colors.muted, fontSize: 10, flex: 1, textAlign: 'right' },
  podcastPlay: { position: 'absolute', top: 142, left: 22, width: 42, height: 42 },
  editorialBanner: { width: 285, borderRadius: 21, overflow: 'hidden', backgroundColor: '#F0EDED', marginBottom: 4 }, bannerImage: { height: 163, width: '100%', resizeMode: 'cover' }, bannerCaption: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#FFFFFF', padding: 12 }, bannerTitle: { fontFamily: 'VazirmatnBold', fontSize: 12, color: theme.colors.ink },
  rankedCard: { padding: 13, backgroundColor: '#F6F3F2', borderRadius: 23, borderWidth: 1, borderColor: '#EEE8E3', marginBottom: 11 }, rankedMain: { flexDirection: 'row-reverse', alignItems: 'center', gap: 10 }, rank: { width: 26, fontSize: 21, fontFamily: 'VazirmatnBold', textAlign: 'center' }, rankImage: { width: 61, height: 66, resizeMode: 'cover', borderRadius: 16 }, rankFallback: { backgroundColor: '#D8EDF0', alignItems: 'center', justifyContent: 'center' }, rankCopy: { flex: 1 }, rankTitle: { fontFamily: 'VazirmatnBold', fontSize: 12, lineHeight: 22, textAlign: 'right', color: theme.colors.ink }, rankSubtitle: { fontFamily: 'Vazirmatn', fontSize: 10, lineHeight: 20, color: theme.colors.muted, textAlign: 'right', marginTop: 2 }, rankArrow: { width: 38, height: 38, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  rankFooter: { flexDirection: 'row-reverse', alignItems: 'center', gap: 5, borderTopWidth: 1, borderTopColor: '#EBE5E1', marginTop: 11, paddingTop: 9 }, rankDetail: { fontFamily: 'Vazirmatn', flex: 1, fontSize: 10, textAlign: 'right' }, rankTag: { fontFamily: 'Vazirmatn', color: theme.colors.muted, fontSize: 9 },
  previewRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: 12, backgroundColor: '#F6F3F2', borderRadius: 18, padding: 11, marginBottom: 10 },
});
