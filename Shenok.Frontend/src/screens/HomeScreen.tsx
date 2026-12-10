import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, ApiError } from '../api/client';
import type { CatalogCategory, DiscoveryPageCard, HomeFeedSection, PageCard } from '../api/types';
import { AppIcon } from '../components/AppIcon';
import { CategoryTile, EditorialBanner, FeatureCard, HomeSectionHeading, PodcastCard, PreviewListRow, RankedRow, RoundButton, TopicCard, homeShadow } from '../components/home/HomeCards';
import { editorialItems, homeCategories, persianNumber, type EditorialItem, type HomeCategory } from '../content/editorial';
import { DEMO_CONTENT_ENABLED, demoPages, type DemoEpisode, type DemoPage } from '../demo/catalog';
import { theme } from '../theme';
import { CatalogCategoryPages, CatalogFeedPages } from '../components/home/CatalogCategoryPages';

type HomeSheet = { kind: 'detail'; item: EditorialItem } | { kind: 'category'; category: HomeCategory; live?: boolean } | { kind: 'feed'; sectionKey: HomeFeedSection['key']; title: string } | { kind: 'collection' } | { kind: 'notifications' } | { kind: 'filters' };
const waveform = [10, 21, 14, 28, 18, 31, 13, 35, 25, 17, 29, 39, 28, 19, 33, 24, 40, 30, 17, 25, 36, 20, 31, 15, 26, 19, 12];

export function HomeScreen({ onOpenPage, onOpenDemoPage, onPlayDemo, onSearch, onLibrary }: {
  onOpenPage: (id: string) => void; onOpenDemoPage: (id: string) => void;
  onPlayDemo: (page: DemoPage, episode: DemoEpisode) => void;
  onSearch: (query?: string) => void; onLibrary: () => void;
}) {
  const [pages, setPages] = useState<PageCard[]>([]);
  const [feed, setFeed] = useState<HomeFeedSection[]>([]);
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [legacyCatalog, setLegacyCatalog] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [sheet, setSheet] = useState<HomeSheet | null>(null);
  const [previewStarted, setPreviewStarted] = useState(false);
  const [audioError, setAudioError] = useState('');
  const generation = useRef(0);
  const searchRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const insets = useSafeAreaInsets();
  const sample = demoPages[0];
  const episode = sample.episodes[0];
  const player = useAudioPlayer(DEMO_CONTENT_ENABLED ? episode.audioSource : null);
  const status = useAudioPlayerStatus(player);

  const load = useCallback(() => {
    const request = ++generation.current;
    setLoading(true); setError('');
    // Only an older deployment without discovery routes falls back to /pages.
    // A failed feed must remain visible as an error rather than fabricated data.
    api.getHomeFeed().then((response) => {
      if (request !== generation.current) return;
      setFeed(response.sections); setLegacyCatalog(false);
      setPages((response.sections.find((section) => section.key === 'latest')?.items || []).map(toPageCard));
    }).catch(async (error: unknown) => {
      if (!(error instanceof ApiError) || (error.status !== 404 && error.status !== 501)) throw error;
      const items = await api.listPages();
      if (request === generation.current) { setPages(items); setFeed([]); setLegacyCatalog(true); }
    })
      .catch(() => { if (request === generation.current) setError('دریافت صفحه‌های منتشرشده ممکن نشد. دوباره تلاش کنید.'); })
      .finally(() => { if (request === generation.current) setLoading(false); });
    // Taxonomy is optional: its failure does not block a successful home feed.
    api.listCategories().then((items) => { if (request === generation.current) setCategories(items); })
      .catch(() => { if (request === generation.current) setCategories([]); });
  }, []);
  useEffect(() => { load(); return () => { generation.current++; }; }, [load]);
  // expo-audio disposes this local preview when Home unmounts; it never reports
  // synthetic audio as a real play session to the server.
  async function togglePreview() {
    try {
      setAudioError('');
      if (status.playing) { player.pause(); return; }
      await setAudioModeAsync({ playsInSilentMode: true });
      if (status.didJustFinish || status.currentTime >= (status.duration || episode.duration) - 0.2) await player.seekTo(0);
      player.play(); setPreviewStarted(true);
    } catch { setAudioError('پخش نمونه انجام نشد؛ دوباره امتحان کنید.'); }
  }
  function openFullPlayer() { player.pause(); onPlayDemo(sample, episode); }
  const currentTime = status.currentTime || 0;
  const duration = status.duration || episode.duration;
  const progress = Math.max(0, Math.min(1, currentTime / duration));
  const sectionItems = (key: HomeFeedSection['key']) => feed.find((section) => section.key === key)?.items || [];
  const rankedPages = legacyCatalog ? [...pages].sort((a, b) => b.subscriberCount - a.subscriberCount).slice(0, 3) : sectionItems('popular').slice(0, 3).map(toPageCard);
  const recommendations = sectionItems('recommendations');
  const editorsPicks = sectionItems('editorsPicks');
  const trending = sectionItems('trending');
  const featured = editorsPicks[0] || sectionItems('latest')[0];
  const categoryTiles = categories.length ? categories.map(toCategoryTile) : homeCategories;
  const openCategory = (category: HomeCategory) => setSheet({ kind: 'category', category, live: categories.some((item) => item.id === category.id) });
  const showEditorial = (item: EditorialItem) => setSheet({ kind: 'detail', item });
  const openCollection = () => setSheet({ kind: 'collection' });
  const openFeed = (sectionKey: HomeFeedSection['key'], title: string) => setSheet({ kind: 'feed', sectionKey, title });
  const categoryItems = sheet?.kind === 'category' ? editorialItems.filter((item) => item.category === sheet.category.id) : editorialItems;

  return <View style={s.screen}>
    <View style={s.header}>
      <View style={s.headerBrand}><Text accessibilityRole="header" style={s.headerTitle}>کاوش</Text><Text style={s.brandNote}>شنوک؛ شنیدن، جور دیگر</Text></View>
      <View style={s.headerActions}>
        <RoundButton icon="search" label="رفتن به جستجو" onPress={() => searchRef.current?.focus()} style={s.headerButton} />
        <RoundButton icon="bell" label="اعلان‌ها" onPress={() => setSheet({ kind: 'notifications' })} style={s.headerButton} />
      </View>
    </View>
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={theme.colors.coral} colors={[theme.colors.coral]} />}>
      <View style={s.searchBar}>
        <Pressable onPress={() => onSearch(query.trim())} accessibilityRole="button" accessibilityLabel="جستجوی پادکست" style={s.searchSubmit}><AppIcon name="search" color={theme.colors.coralDeep} size={23} /></Pressable>
        <TextInput ref={searchRef} value={query} onChangeText={setQuery} onSubmitEditing={() => onSearch(query.trim())} returnKeyType="search" placeholder="جستجوی نام پادکست…" placeholderTextColor="#8F827B" accessibilityLabel="نام پادکست" style={s.searchInput} maxLength={200} autoCorrect={false} />
        {query ? <RoundButton icon="close" label="پاک کردن جستجو" onPress={() => setQuery('')} style={s.clearSearch} /> : null}
        <RoundButton icon="sliders" label="کاوش موضوع‌ها" onPress={() => setSheet({ kind: 'filters' })} style={s.filterButton} />
      </View>
      <HomeRail compact>
        <Text style={s.suggestionLabel}>پیشنهادات:</Text>
        {[['هنر و تصویر', 0], ['شاهنامه و اساطیر', 2], ['منظره‌های صوتی', 3]].map(([label, index], i) => <Pressable key={label} onPress={() => showEditorial(editorialItems[Number(index)])} accessibilityRole="button" style={({ pressed }) => [s.suggestionChip, pressed && s.pressed]}>{i === 0 ? <AppIcon name="sparkles" color={theme.colors.coral} size={13} /> : null}<Text style={s.suggestionText}>{label}</Text></Pressable>)}
      </HomeRail>

      <View style={s.feature}>{featured ? <FeatureCard item={{ title: featured.title, subtitle: `${featured.categoryName || 'صفحه منتشرشده'} · ${persianNumber(featured.subscriberCount)} دنبال‌کننده`, image: featured.coverImageUrl ? { uri: featured.coverImageUrl } : undefined }} preview={false} onPress={() => onOpenPage(featured.pageId)} /> : <FeatureCard item={editorialItems[0]} onPress={() => showEditorial(editorialItems[0])} />}</View>
      <View style={s.categoryGrid}>{categoryTiles.slice(0, 6).map((category) => <CategoryTile key={category.id} category={category} onPress={() => openCategory(category)} />)}</View>

      <View style={s.section}>
        <HomeSectionHeading title="ممکن است دوست داشته باشید" subtitle={recommendations.length ? 'پیشنهادهایی از صفحه‌های پرطرفدار شنوک' : 'از میان جهان‌های شنیدنی، مسیر خودتان را پیدا کنید'} onAction={recommendations.length ? () => openFeed('recommendations', 'پیشنهادهای شنوک') : openCollection} />
        {recommendations.length ? <HomeRail>{recommendations.map((page) => <TopicCard key={page.pageId} title={page.title} detail={page.categoryName || `${persianNumber(page.subscriberCount)} دنبال‌کننده`} icon="headphones" color={theme.colors.teal} image={page.coverImageUrl ? { uri: page.coverImageUrl } : undefined} onPress={() => onOpenPage(page.pageId)} />)}</HomeRail> : <HomeRail>
          <TopicCard title="اسرار رنگ و فرم" detail="دنیای تصویرگری" icon="palette" color="#E98A13" onPress={() => setSheet({ kind: 'category', category: homeCategories[0] })} />
          <TopicCard title="هارمونی سکوت" detail="آرامش در شنیدن" icon="leaf" color="#008C70" onPress={() => setSheet({ kind: 'category', category: homeCategories[1] })} />
          <TopicCard title="آواهای کهن" detail="روایت‌های ماندگار" icon="mic" color="#E1A900" onPress={() => setSheet({ kind: 'category', category: homeCategories[3] })} />
          <TopicCard title="معماری خیال" detail="نور، سایه، زندگی" icon="museum" color="#293A44" onPress={() => setSheet({ kind: 'category', category: homeCategories[4] })} />
        </HomeRail>}
      </View>

      {DEMO_CONTENT_ENABLED ? <View style={s.spotlight}>
        <View style={s.spotlightTop}><Text style={s.spotlightEyebrow}>یک مکث شنیدنی · صدای نمونه</Text><Text style={s.time}>{timeLabel(currentTime)} / {timeLabel(duration)}</Text></View>
        <Text style={s.spotlightTitle}>{sample.title}: {episode.title}</Text>
        <Text style={s.spotlightSubtitle}>منظره صوتیِ بی‌کلام · ساخته‌شده برای تجربه شنوک</Text>
        <View style={s.waveform} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{waveform.map((height, index) => <View key={index} style={[s.waveBar, { height, backgroundColor: index / waveform.length <= progress && previewStarted ? theme.colors.coral : '#DADDD8' }]} />)}</View>
        <View style={s.previewActions}>
          <RoundButton icon={status.playing ? 'pause' : 'play'} label={status.playing ? 'مکث پیش‌شنو' : 'پخش پیش‌شنو'} onPress={togglePreview} accent style={s.previewPlay} />
          <Pressable onPress={openFullPlayer} accessibilityRole="button" style={({ pressed }) => [s.listenButton, pressed && s.pressed]}><AppIcon name="headphones" size={17} color="#FFFFFF" /><Text style={s.listenLabel}>باز کردن پخش‌کننده</Text></Pressable>
          <RoundButton icon="info" label="درباره صدای نمونه" onPress={() => onOpenDemoPage(sample.id)} style={s.previewInfo} />
        </View>
        {audioError || status.error ? <Text accessibilityRole="alert" style={s.audioError}>{audioError || 'خطا در بارگذاری صدای نمونه'}</Text> : null}
      </View> : null}

      <View style={s.section}>
        <HomeSectionHeading title="جدیدترین‌ها" icon="sun" subtitle="تازه‌ترین صفحه‌های منتشرشده در شنوک" action={legacyCatalog ? 'جستجوی همه' : 'مشاهده همه'} onAction={legacyCatalog ? () => onSearch() : () => openFeed('latest', 'جدیدترین‌ها')} />
        {loading && !pages.length ? <View style={s.loadingRow}><ActivityIndicator color={theme.colors.coral} /><Text style={s.loadingLabel}>در حال دریافت شنیدنی‌ها…</Text></View> : null}
        {error ? <View style={s.networkNotice}><View style={s.noticeCopy}><AppIcon name="info" size={17} color={theme.colors.coralDeep} /><Text accessibilityRole="alert" style={s.noticeText}>{error}</Text></View><Pressable onPress={load} accessibilityRole="button" accessibilityLabel="تلاش دوباره برای دریافت صفحه‌ها" style={s.retryButton}><AppIcon name="refresh" size={16} color={theme.colors.coralDeep} /><Text style={s.retryLabel}>تلاش دوباره</Text></Pressable></View> : null}
        {!loading && !error && !pages.length ? <View style={s.emptyState}><AppIcon name="headphones" size={29} color={theme.colors.teal} /><Text style={s.emptyTitle}>شنیدنی‌های تازه در راه‌اند</Text><Text style={s.emptyDetail}>صفحه‌های منتشرشده اینجا نمایش داده می‌شوند.</Text></View> : null}
        {pages.length ? <HomeRail>{pages.slice(0, 8).map((page) => <PodcastCard key={page.id} title={page.title} subtitle="صفحه منتشرشده در شنوک" image={page.cover ? { uri: page.cover } : undefined} badge="منتشرشده" footer={`${persianNumber(page.subscriberCount)} دنبال‌کننده`} onPress={() => onOpenPage(page.id)} />)}</HomeRail> : null}
      </View>

      <View style={s.section}>
        <HomeSectionHeading title="ویترین شنیدنی‌ها" subtitle="پیش‌نمایش موضوع‌ها و جلدهای منتخب" action="کاوش بیشتر" onAction={openCollection} />
        <HomeRail>{editorialItems.slice(1, 5).map((item) => <PodcastCard key={item.id} title={item.title} subtitle={item.subtitle} image={item.image} badge="پیش‌نمایش" footer={homeCategories.find((category) => category.id === item.category)!.title} onPress={() => showEditorial(item)} />)}</HomeRail>
      </View>

      <View style={s.section}>
        <HomeSectionHeading title={editorsPicks.length ? 'انتخاب سردبیر' : 'روایت‌هایی برای کشف دوباره'} subtitle={editorsPicks.length ? 'گزیده‌ای از صفحه‌های منتشرشده شنوک' : 'از خط و تصویر تا سکوت و موسیقی'} onAction={editorsPicks.length ? () => openFeed('editorsPicks', 'انتخاب سردبیر') : openCollection} />
        <HomeRail>{editorsPicks.length ? editorsPicks.map((page) => <PodcastCard key={page.pageId} title={page.title} subtitle={page.categoryName || 'انتخاب سردبیر شنوک'} image={page.coverImageUrl ? { uri: page.coverImageUrl } : undefined} footer={`${persianNumber(page.subscriberCount)} دنبال‌کننده`} onPress={() => onOpenPage(page.pageId)} />) : editorialItems.slice(5).map((item) => <EditorialBanner key={item.id} item={item} onPress={() => showEditorial(item)} />)}</HomeRail>
      </View>

      {trending.length ? <View style={s.section}><HomeSectionHeading title="شنیدنی‌های این هفته" icon="flame" subtitle="بر اساس پخش‌های ثبت‌شده در هفت روز اخیر" onAction={() => openFeed('trending', 'شنیدنی‌های این هفته')} /><HomeRail>{trending.map((page) => <PodcastCard key={page.pageId} title={page.title} subtitle={page.categoryName || 'از شنیدنی‌های این هفته'} image={page.coverImageUrl ? { uri: page.coverImageUrl } : undefined} footer={`${persianNumber(page.subscriberCount)} دنبال‌کننده`} onPress={() => onOpenPage(page.pageId)} />)}</HomeRail></View> : null}

      <View style={s.section}>
        <HomeSectionHeading title={rankedPages.length ? (legacyCatalog ? 'پرطرفدارهای این بخش' : 'محبوب‌ترین‌ها') : 'برای کنجکاوی‌های شما'} icon="flame" subtitle={rankedPages.length ? (legacyCatalog ? 'بر اساس دنبال‌کنندگان صفحه‌های دریافت‌شده' : 'بر اساس تعداد دنبال‌کنندگان صفحه‌ها') : 'سه مسیر دیگر برای تماشا در ویترین شنوک'} action={legacyCatalog && rankedPages.length ? 'جستجوی همه' : 'مشاهده همه'} onAction={rankedPages.length ? (legacyCatalog ? () => onSearch() : () => openFeed('popular', 'محبوب‌ترین‌ها')) : openCollection} />
        {rankedPages.length ? rankedPages.map((page, index) => <RankedRow key={page.id} rank={index + 1} title={page.title} subtitle="از صفحه‌های منتشرشده شنوک" image={page.cover ? { uri: page.cover } : undefined} detail={`${persianNumber(page.subscriberCount)} دنبال‌کننده`} onPress={() => onOpenPage(page.id)} />) : [editorialItems[3], editorialItems[6], editorialItems[4]].map((item, index) => <RankedRow key={item.id} rank={index + 1} title={item.title} subtitle={item.subtitle} image={item.image} detail={homeCategories.find((category) => category.id === item.category)!.title} preview onPress={() => showEditorial(item)} />)}
      </View>

      {DEMO_CONTENT_ENABLED ? <View style={s.section}>
        <HomeSectionHeading title="برای امتحان کردن شنوک" icon="headphones" subtitle="سه صفحه نمونه با شش قطعه کوتاه و آفلاین" />
        <HomeRail>{demoPages.map((page) => <PodcastCard key={page.id} title={page.title} subtitle={page.subtitle} image={page.cover} badge="صدای نمونه" footer={`${persianNumber(page.episodes.length)} قطعه · ${page.category}`} onPress={() => onOpenDemoPage(page.id)} width={250} />)}</HomeRail>
      </View> : null}
      <View style={s.endMark}><AppIcon name="waveform" size={20} color="#C9B8AB" /><Text style={s.endText}>هر صدا، دری به جهانی تازه</Text></View>
    </ScrollView>

    {previewStarted && DEMO_CONTENT_ENABLED ? <View style={s.miniPlayer}>
      <Pressable accessibilityRole="button" accessibilityLabel="باز کردن پخش‌کننده صدای نمونه" onPress={openFullPlayer} style={s.miniCopy}><Image source={sample.cover} style={s.miniArt} /><View style={s.miniText}><Text numberOfLines={1} style={s.miniTitle}>{sample.title} · {episode.title}</Text><Text style={s.miniMeta}>{status.playing ? 'در حال پخش نمونه' : 'صدای نمونه'} · {timeLabel(currentTime)} / {timeLabel(duration)}</Text></View></Pressable>
      <RoundButton icon={status.playing ? 'pause' : 'play'} label={status.playing ? 'مکث پخش‌کننده کوچک' : 'پخش پخش‌کننده کوچک'} onPress={togglePreview} accent />
    </View> : null}

    <Modal visible={sheet !== null} transparent animationType="slide" onRequestClose={() => setSheet(null)} statusBarTranslucent>
      <View style={s.modalRoot}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setSheet(null)} accessibilityRole="button" accessibilityLabel="بستن پنجره" />
        <View style={[s.sheet, { paddingBottom: Math.max(20, insets.bottom) }]} accessibilityViewIsModal>
          <View style={s.sheetHandle} />
          <View style={s.sheetHeader}><Text accessibilityRole="header" style={s.sheetTitle}>{sheet?.kind === 'detail' ? 'از ویترین شنوک' : sheet?.kind === 'category' ? sheet.category.title : sheet?.kind === 'feed' ? sheet.title : sheet?.kind === 'notifications' ? 'اعلان‌ها' : sheet?.kind === 'filters' ? 'دنیای شنیدنی شما' : 'ویترین شنیدنی‌ها'}</Text><RoundButton icon="close" label="بستن" onPress={() => setSheet(null)} /></View>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {sheet?.kind === 'detail' ? <>
              <Image source={sheet.item.image} style={s.sheetArt} accessibilityLabel={sheet.item.title} />
              <Text style={s.sheetBadge}>پیش‌نمایش محتوای ویترین</Text><Text style={s.sheetItemTitle}>{sheet.item.title}</Text><Text style={s.sheetDescription}>{sheet.item.description}</Text>
              <Text style={s.sheetNote}>این جلد و معرفی، پیش‌نمایش است و هنوز قسمت صوتی منتشرشده ندارد. برای شنیدن، صفحه‌های منتشرشده یا صداهای نمونه را انتخاب کنید.</Text>
              <Pressable onPress={() => { setSheet(null); onSearch(); }} accessibilityRole="button" style={s.sheetPrimary}><Text style={s.sheetPrimaryText}>کاوش پادکست‌های منتشرشده</Text><AppIcon name="arrow-left" color="#FFFFFF" size={19} /></Pressable>
              {DEMO_CONTENT_ENABLED ? <Pressable onPress={() => { setSheet(null); onOpenDemoPage(sample.id); }} accessibilityRole="button" style={s.sheetSecondary}><Text style={s.sheetSecondaryText}>شنیدن یک صدای نمونه</Text></Pressable> : null}
            </> : sheet?.kind === 'notifications' ? <View style={s.notificationState}><View style={s.notificationIcon}><AppIcon name="bell" color={theme.colors.coral} size={30} /></View><Text style={s.sheetItemTitle}>همراه شنیدنی‌های تازه</Text><Text style={s.sheetDescription}>اعلان‌ها هنوز فعال نشده‌اند. صفحه‌های دنبال‌شده و فهرست‌های خود را در کتابخانه ببینید.</Text><Pressable onPress={() => { setSheet(null); onLibrary(); }} accessibilityRole="button" style={s.sheetPrimary}><Text style={s.sheetPrimaryText}>رفتن به کتابخانه من</Text><AppIcon name="bookmark" color="#FFFFFF" size={18} /></Pressable></View>
              : sheet?.kind === 'filters' ? <><Text style={s.sheetDescription}>{categories.length ? 'موضوع دلخواهتان را از میان صفحه‌های منتشرشده انتخاب کنید.' : 'موضوع دلخواهتان را در ویترین انتخاب کنید. جستجوی پادکست‌های منتشرشده بر اساس نام انجام می‌شود.'}</Text><View style={s.categoryGrid}>{categoryTiles.map((category) => <CategoryTile key={category.id} category={category} onPress={() => openCategory(category)} />)}</View></>
                : sheet?.kind === 'category' && sheet.live ? <CatalogCategoryPages key={sheet.category.id} categoryId={sheet.category.id} onOpenPage={(id) => { setSheet(null); onOpenPage(id); }} />
                : sheet?.kind === 'feed' ? <CatalogFeedPages key={sheet.sectionKey} sectionKey={sheet.sectionKey} onOpenPage={(id) => { setSheet(null); onOpenPage(id); }} />
                : <><Text style={s.sheetDescription}>این مجموعه، پیش‌نمایشی از موضوع‌های شنیدنی شنوک است.</Text>{categoryItems.map((item) => <PreviewListRow key={item.id} item={item} onPress={() => showEditorial(item)} />)}<Pressable onPress={() => { setSheet(null); onSearch(); }} accessibilityRole="button" style={s.sheetPrimary}><Text style={s.sheetPrimaryText}>جستجو در صفحه‌های منتشرشده</Text><AppIcon name="search" color="#FFFFFF" size={18} /></Pressable></>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </View>;
}

function HomeRail({ children, compact = false }: { children: React.ReactNode; compact?: boolean }) {
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  return <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" onContentSizeChange={() => ref.current?.scrollToEnd({ animated: false })} style={s.rail} contentContainerStyle={[s.railContent, compact && s.railCompact]}>{children}</ScrollView>;
}

function timeLabel(seconds: number) { const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0; return persianNumber(`${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`); }

function toPageCard(page: DiscoveryPageCard): PageCard { return { id: page.pageId, title: page.title, cover: page.coverImageUrl, subscriberCount: page.subscriberCount }; }
function toCategoryTile(category: CatalogCategory, index: number): HomeCategory {
  const normalized = category.name.replace(/[\s\u200c]/g, '');
  const visual = homeCategories.find((item) => normalized.includes(item.title.split(' ')[0])) || homeCategories[index % homeCategories.length];
  return { ...visual, id: category.id, title: category.name, detail: `${persianNumber(category.pageCount)} صفحه منتشرشده` };
}

const s = StyleSheet.create({
  screen: { flex: 1, ...(Platform.OS === 'web' ? {} : { direction: 'ltr' as const }), backgroundColor: theme.colors.background },
  header: { minHeight: 67, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, backgroundColor: '#FCF9F8F5', borderBottomWidth: 1, borderBottomColor: '#F5F0EC' }, headerBrand: { alignItems: 'flex-end' }, headerTitle: { fontFamily: 'VazirmatnBold', color: theme.colors.ink, fontSize: 19, lineHeight: 29 }, brandNote: { fontFamily: 'Vazirmatn', color: '#96867C', fontSize: 9, lineHeight: 17 }, headerActions: { flexDirection: 'row', gap: 2 }, headerButton: { backgroundColor: 'transparent' },
  content: { paddingHorizontal: 20, paddingTop: 15, paddingBottom: 22 },
  searchBar: { flexDirection: 'row-reverse', alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 32, borderWidth: 1, borderColor: '#EFEAE6', minHeight: 55, padding: 4, ...homeShadow, shadowOpacity: 0.035 }, searchSubmit: { width: 43, minHeight: 44, justifyContent: 'center', alignItems: 'center' }, searchInput: { flex: 1, minWidth: 0, fontFamily: 'Vazirmatn', textAlign: 'right', writingDirection: 'rtl', fontSize: 12, color: theme.colors.ink, paddingVertical: 10, paddingRight: 0, paddingLeft: 4 }, filterButton: { width: 42, height: 42, backgroundColor: '#FFF0EB' }, clearSearch: { width: 35, height: 42, backgroundColor: 'transparent' },
  rail: { marginHorizontal: -20 }, railContent: { flexDirection: 'row-reverse', flexGrow: 1, gap: 14, paddingHorizontal: 20, paddingBottom: 8 }, railCompact: { gap: 8, alignItems: 'center', paddingTop: 14, paddingBottom: 2 }, suggestionLabel: { fontFamily: 'Vazirmatn', fontSize: 10, color: theme.colors.muted, marginLeft: 2 }, suggestionChip: { flexDirection: 'row-reverse', alignItems: 'center', gap: 5, backgroundColor: '#FFFFFF', borderRadius: 25, minHeight: 36, paddingHorizontal: 12, borderWidth: 1, borderColor: '#F4EEEA' }, suggestionText: { fontFamily: 'VazirmatnBold', fontSize: 10, color: '#514740' }, pressed: { opacity: 0.72 },
  feature: { marginTop: 19, marginBottom: 23 }, categoryGrid: { flexDirection: 'row-reverse', flexWrap: 'wrap', justifyContent: 'space-between', gap: 11, marginBottom: 2 }, section: { marginTop: 27 },
  spotlight: { backgroundColor: '#F9F3EF', borderRadius: 24, padding: 17, marginTop: 27, borderWidth: 1, borderColor: '#F1E8E1', ...homeShadow }, spotlightTop: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', marginBottom: 7, gap: 8 }, spotlightEyebrow: { fontFamily: 'VazirmatnBold', color: theme.colors.coralDeep, fontSize: 10, flexShrink: 1 }, time: { fontFamily: 'Vazirmatn', color: theme.colors.muted, fontSize: 10, writingDirection: 'ltr' }, spotlightTitle: { fontFamily: 'VazirmatnBold', fontSize: 15, lineHeight: 26, color: theme.colors.ink, textAlign: 'right' }, spotlightSubtitle: { fontFamily: 'Vazirmatn', fontSize: 10, lineHeight: 22, textAlign: 'right', color: theme.colors.muted, marginTop: 4 },
  waveform: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FFFFFFC9', height: 58, borderRadius: 30, marginVertical: 15, paddingHorizontal: 17 }, waveBar: { width: 4, borderRadius: 3, flexShrink: 1 }, previewActions: { flexDirection: 'row-reverse', alignItems: 'center', gap: 10 }, previewPlay: { width: 48, height: 48, borderRadius: 24 }, listenButton: { flex: 1, minHeight: 44, borderRadius: 25, paddingHorizontal: 12, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: '#366572' }, listenLabel: { fontFamily: 'VazirmatnBold', color: '#FFFFFF', fontSize: 11 }, previewInfo: { backgroundColor: '#FFFFFFB0', width: 40, height: 44 }, audioError: { color: theme.colors.error, fontFamily: 'Vazirmatn', fontSize: 11, textAlign: 'right', lineHeight: 21, marginTop: 9 },
  loadingRow: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 22 }, loadingLabel: { fontFamily: 'Vazirmatn', color: theme.colors.muted, fontSize: 11 }, networkNotice: { padding: 14, borderRadius: 18, backgroundColor: '#FFF0EB' }, noticeCopy: { flexDirection: 'row-reverse', alignItems: 'center', gap: 8 }, noticeText: { fontFamily: 'Vazirmatn', fontSize: 11, lineHeight: 22, textAlign: 'right', color: theme.colors.coralDeep, flex: 1 }, retryButton: { flexDirection: 'row-reverse', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-end', paddingHorizontal: 7, marginTop: 4 }, retryLabel: { fontFamily: 'VazirmatnBold', color: theme.colors.coralDeep, fontSize: 11 },
  emptyState: { backgroundColor: '#F1F4F0', alignItems: 'center', borderRadius: 22, padding: 24, gap: 8 }, emptyTitle: { fontFamily: 'VazirmatnBold', color: theme.colors.teal, fontSize: 14 }, emptyDetail: { fontFamily: 'Vazirmatn', color: theme.colors.muted, fontSize: 11, textAlign: 'center', lineHeight: 21 },
  endMark: { paddingVertical: 24, alignItems: 'center', gap: 7 }, endText: { fontFamily: 'Vazirmatn', color: '#A49183', fontSize: 10 },
  miniPlayer: { marginHorizontal: 20, marginTop: 5, marginBottom: 8, borderRadius: 35, padding: 7, flexDirection: 'row-reverse', alignItems: 'center', gap: 10, backgroundColor: '#EDE9E6', ...homeShadow }, miniCopy: { flex: 1, flexDirection: 'row-reverse', alignItems: 'center', gap: 9, minWidth: 0 }, miniArt: { width: 43, height: 43, borderRadius: 23, borderWidth: 2, borderColor: '#FFFFFF' }, miniText: { flex: 1 }, miniTitle: { fontFamily: 'VazirmatnBold', color: theme.colors.ink, fontSize: 11, lineHeight: 22, textAlign: 'right' }, miniMeta: { fontFamily: 'Vazirmatn', fontSize: 9, lineHeight: 18, color: theme.colors.coralDeep, textAlign: 'right' },
  modalRoot: { flex: 1, backgroundColor: '#251E195C', justifyContent: 'flex-end', alignItems: 'center', ...(Platform.OS === 'web' ? {} : { direction: 'ltr' as const }) }, sheet: { width: '100%', maxWidth: 680, maxHeight: '86%', backgroundColor: theme.colors.background, borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 20, paddingTop: 10 }, sheetHandle: { alignSelf: 'center', width: 40, height: 4, backgroundColor: '#DFD5CE', borderRadius: 4, marginBottom: 10 }, sheetHeader: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }, sheetTitle: { fontFamily: 'VazirmatnBold', fontSize: 18, color: theme.colors.ink }, sheetArt: { width: '100%', height: 210, resizeMode: 'cover', borderRadius: 22 }, sheetBadge: { fontFamily: 'Vazirmatn', fontSize: 10, color: theme.colors.coralDeep, textAlign: 'right', marginTop: 16, marginBottom: 7 }, sheetItemTitle: { fontFamily: 'VazirmatnBold', fontSize: 21, lineHeight: 34, color: theme.colors.ink, textAlign: 'right' }, sheetDescription: { fontFamily: 'Vazirmatn', fontSize: 13, lineHeight: 27, color: theme.colors.muted, textAlign: 'right', marginVertical: 12 }, sheetNote: { fontFamily: 'Vazirmatn', fontSize: 11, lineHeight: 24, color: theme.colors.teal, backgroundColor: '#ECF2F0', padding: 13, borderRadius: 16, textAlign: 'right', marginBottom: 12 }, sheetPrimary: { flexDirection: 'row-reverse', justifyContent: 'center', alignItems: 'center', gap: 9, borderRadius: 28, minHeight: 50, backgroundColor: theme.colors.coral, paddingHorizontal: 14, marginTop: 6 }, sheetPrimaryText: { fontFamily: 'VazirmatnBold', fontSize: 12, color: '#FFFFFF' }, sheetSecondary: { justifyContent: 'center', alignItems: 'center', minHeight: 49, marginTop: 6 }, sheetSecondaryText: { fontFamily: 'VazirmatnBold', color: theme.colors.teal, fontSize: 12 }, notificationState: { paddingVertical: 16 }, notificationIcon: { width: 66, height: 66, borderRadius: 33, backgroundColor: '#FFE7DF', alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 23 },
});
