import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { api } from '../../api/client';
import type { DiscoveryPageCard, HomeFeedSection } from '../../api/types';
import { persianNumber } from '../../content/editorial';
import { theme } from '../../theme';
import { AppIcon } from '../AppIcon';

type CatalogCategoryPagesProps = {
  categoryId: string;
  onOpenPage: (id: string) => void;
};

const PAGE_SIZE = 12;

/** A category change starts a fresh window without showing the previous topic. */
export function CatalogCategoryPages(props: CatalogCategoryPagesProps) {
  return <CatalogPageWindow key={props.categoryId} sourceKey={props.categoryId} sourceType="category" onOpenPage={props.onOpenPage} />;
}

/** Retains the selected server ranking and its independent pagination window. */
export function CatalogFeedPages({ sectionKey, onOpenPage }: { sectionKey: HomeFeedSection['key']; onOpenPage: (id: string) => void }) {
  return <CatalogPageWindow key={sectionKey} sourceKey={sectionKey} sourceType="feed" onOpenPage={onOpenPage} />;
}

function CatalogPageWindow({ sourceKey, sourceType, onOpenPage }: { sourceKey: string; sourceType: 'category' | 'feed'; onOpenPage: (id: string) => void }) {
  const [pages, setPages] = useState<DiscoveryPageCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const nextOffset = useRef(0);
  const requestSequence = useRef(0);
  const mounted = useRef(false);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    const request = ++requestSequence.current;
    const offset = nextOffset.current;
    busy.current = true;
    setLoading(true);
    setError('');
    try {
      let result: DiscoveryPageCard[];
      if (sourceType === 'category') {
        result = await api.listCategoryPages(sourceKey, PAGE_SIZE, offset);
      } else {
        const feed = await api.getHomeFeed(PAGE_SIZE, offset);
        const section = feed.sections.find((item) => item.key === sourceKey);
        if (!section) throw new Error('The requested feed section is unavailable.');
        result = section.items;
      }
      if (!mounted.current || request !== requestSequence.current) return;
      nextOffset.current = offset + result.length;
      setHasMore(result.length === PAGE_SIZE);
      setPages((current) => Array.from(new Map(
        [...current, ...result].map((page) => [page.pageId, page]),
      ).values()));
    } catch {
      if (mounted.current && request === requestSequence.current) {
        setError('دریافت صفحه‌های این بخش ممکن نشد. دوباره تلاش کنید.');
      }
    } finally {
      if (mounted.current && request === requestSequence.current) {
        busy.current = false;
        setLoading(false);
      }
    }
  }, [sourceKey, sourceType]);

  useEffect(() => {
    mounted.current = true;
    busy.current = false;
    void load();
    return () => {
      mounted.current = false;
      requestSequence.current++;
    };
  }, [load]);

  return <View style={styles.container}>
    {pages.map((page) => <Pressable
      key={page.pageId}
      accessibilityRole="button"
      accessibilityLabel={`باز کردن ${page.title}`}
      onPress={() => onOpenPage(page.pageId)}
      style={({ pressed }) => [styles.pageRow, pressed && styles.pressed]}
    >
      <CategoryCover uri={page.coverImageUrl} title={page.title} />
      <View style={styles.pageCopy}>
        <Text numberOfLines={2} style={styles.pageTitle}>{page.title}</Text>
        <Text style={styles.pageMeta}>{persianNumber(page.subscriberCount)} دنبال‌کننده</Text>
      </View>
      <View style={styles.rowArrow}><AppIcon name="chevron-left" size={20} color={theme.colors.teal} /></View>
    </Pressable>)}

    {loading ? <View accessibilityState={{ busy: true }} style={styles.status}>
      <ActivityIndicator color={theme.colors.coral} />
      <Text style={styles.statusText}>در حال دریافت صفحه‌ها…</Text>
    </View> : null}

    {error ? <View style={styles.errorNotice}>
      <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="تلاش دوباره برای دریافت صفحه‌های این بخش" onPress={() => void load()} style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}>
        <AppIcon name="refresh" size={17} color={theme.colors.coralDeep} />
        <Text style={styles.retryText}>تلاش دوباره</Text>
      </Pressable>
    </View> : null}

    {!loading && !error && pages.length === 0 ? <View style={styles.emptyState}>
      <AppIcon name="headphones" size={30} color={theme.colors.teal} />
      <Text style={styles.emptyTitle}>هنوز صفحه‌ای در این بخش منتشر نشده</Text>
      <Text style={styles.statusText}>شنیدنی‌های این بخش پس از انتشار اینجا دیده می‌شوند.</Text>
    </View> : null}

    {!loading && !error && hasMore ? <Pressable
      accessibilityRole="button"
      accessibilityLabel="نمایش صفحه‌های بیشتر این بخش"
      onPress={() => void load()}
      style={({ pressed }) => [styles.loadMore, pressed && styles.pressed]}
    >
      <Text style={styles.loadMoreText}>نمایش بیشتر</Text>
      <AppIcon name="plus" size={18} color={theme.colors.teal} />
    </Pressable> : null}
  </View>;
}

function CategoryCover({ uri, title }: { uri: string | null; title: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [uri]);
  return uri && !failed
    ? <Image source={{ uri }} accessibilityLabel={`جلد ${title}`} onError={() => setFailed(true)} style={styles.cover} />
    : <View style={[styles.cover, styles.coverFallback]}><AppIcon name="headphones" color={theme.colors.teal} size={25} /></View>;
}

const styles = StyleSheet.create({
  container: { paddingTop: 4, paddingBottom: 6 },
  pageRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: 12, minHeight: 90, backgroundColor: '#F6F3F2', padding: 11, borderRadius: 19, marginBottom: 11 },
  cover: { width: 64, height: 68, borderRadius: 15, resizeMode: 'cover' },
  coverFallback: { backgroundColor: '#D8EDF0', alignItems: 'center', justifyContent: 'center' },
  pageCopy: { flex: 1, minWidth: 0 },
  pageTitle: { fontFamily: 'VazirmatnBold', fontSize: 13, lineHeight: 24, color: theme.colors.ink, textAlign: 'right' },
  pageMeta: { fontFamily: 'Vazirmatn', fontSize: 11, lineHeight: 22, color: theme.colors.muted, textAlign: 'right', marginTop: 3 },
  rowArrow: { width: 25, alignItems: 'center', justifyContent: 'center' },
  status: { paddingVertical: 23, flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center', gap: 10 },
  statusText: { fontFamily: 'Vazirmatn', fontSize: 11, lineHeight: 23, color: theme.colors.muted, textAlign: 'center' },
  errorNotice: { backgroundColor: '#FFF0EB', borderRadius: 17, padding: 14, marginTop: 3 },
  errorText: { fontFamily: 'Vazirmatn', fontSize: 12, lineHeight: 25, color: theme.colors.coralDeep, textAlign: 'right' },
  retryButton: { flexDirection: 'row-reverse', alignSelf: 'flex-end', alignItems: 'center', gap: 7, minHeight: 44, paddingHorizontal: 4, marginTop: 4 },
  retryText: { fontFamily: 'VazirmatnBold', fontSize: 12, color: theme.colors.coralDeep },
  emptyState: { alignItems: 'center', gap: 10, padding: 24, backgroundColor: '#ECF2F0', borderRadius: 22 },
  emptyTitle: { fontFamily: 'VazirmatnBold', fontSize: 13, lineHeight: 25, color: theme.colors.teal, textAlign: 'center' },
  loadMore: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, borderRadius: 25, backgroundColor: '#E7EFEC', marginTop: 5 },
  loadMoreText: { fontFamily: 'VazirmatnBold', fontSize: 12, color: theme.colors.teal },
  pressed: { opacity: 0.7 },
});
