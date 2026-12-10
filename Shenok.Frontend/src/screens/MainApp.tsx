import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, ImageBackground, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, TextInput, View, type ImageSourcePropType } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { api, ApiError } from '../api/client';
import type { DownloadItem, PageCard, PageDetail, PageVoice, PlaylistDetail, PlaylistSummary, ScanResult, UserProfile } from '../api/types';
import { ActionButton, BrandMark, Card, EmptyNotice, Field, IconButton, InlineMessage, PageArt, SectionTitle } from '../components/ui';
import { theme } from '../theme';
import { DemoPageScreen } from '../demo/DemoPages';
import { findDemoPage, type DemoEpisode, type DemoPage } from '../demo/catalog';
import { HomeScreen } from './HomeScreen';
import { BottomDock } from '../components/BottomDock';

type TabKey = 'home' | 'search' | 'library' | 'profile';
type Route =
  | { kind: 'tab' }
  | { kind: 'page'; pageId: string }
  | { kind: 'demo-page'; pageId: string }
  | { kind: 'player'; voiceId: string; title: string; audioUrl: string; duration: number | null; resumeAt: number; pageId?: string; notice?: string; storePath?: string; demoAudioSource?: number; artwork?: ImageSourcePropType; pageTitle?: string }
  | { kind: 'scan' }
  | { kind: 'settings' }
  | { kind: 'playlist'; playlistId: string }
  | { kind: 'store'; pageId: string }
  | { kind: 'creator' };

export function MainApp({ onSignedOut }: { onSignedOut: () => void }) {
  const [tab, setTab] = useState<TabKey>('home');
  const [route, setRoute] = useState<Route>({ kind: 'tab' });
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => { api.me().then(setProfile).catch(() => undefined); }, []);

  function openPage(pageId: string) { setRoute({ kind: 'page', pageId }); }
  function openDemoPage(pageId: string) { setRoute({ kind: 'demo-page', pageId }); }
  function playDemo(page: DemoPage, episode: DemoEpisode) {
    setRoute({ kind: 'player', voiceId: episode.id, title: episode.title, audioUrl: `demo:${episode.id}`, duration: episode.duration, resumeAt: 0, pageId: page.id, demoAudioSource: episode.audioSource, artwork: page.cover, pageTitle: page.title });
  }
  async function playVoice(voiceId: string, title: string, pageId?: string, direct?: { audioUrl: string; duration: number | null; resumeAt?: number }, resumeAt = 0) {
    setBusy(true);
    try {
      const playback = direct ?? await api.startPlayback(voiceId);
      const notice = 'notice' in playback ? playback.notice : undefined;
      const storePath = 'storePath' in playback ? playback.storePath : undefined;
      setRoute({ kind: 'player', voiceId, title, audioUrl: playback.audioUrl, duration: playback.duration, resumeAt: direct?.resumeAt ?? resumeAt, pageId, notice, storePath });
    } catch (error) { Alert.alert('پخش در دسترس نیست', messageFor(error)); }
    finally { setBusy(false); }
  }

  async function addVoiceToPlaylist(voiceId: string) {
    try {
      const lists = await api.listPlaylists();
      if (!lists.length) {
        Alert.alert('افزودن به فهرست', 'هنوز فهرستی ندارید.', [
          { text: 'انصراف', style: 'cancel' },
          { text: 'ساخت فهرست', onPress: () => api.createPlaylist('فهرست شنیدنی من', [voiceId]).then(() => Alert.alert('انجام شد', 'قسمت به فهرست اضافه شد.')).catch((e) => Alert.alert('خطا', messageFor(e))) },
        ]);
        return;
      }
      Alert.alert('افزودن به فهرست', 'یک فهرست را انتخاب کنید.', [
        ...lists.slice(0, 3).map((list) => ({ text: list.name, onPress: () => api.getPlaylist(list.id).then((current) => api.replacePlaylistVoices(list.id, [...new Set([...current.voices.map((voice) => voice.id), voiceId])])).then(() => Alert.alert('انجام شد', 'قسمت به فهرست اضافه شد.')).catch((e) => Alert.alert('خطا', messageFor(e))) })),
        { text: 'انصراف', style: 'cancel' },
      ]);
    } catch (error) { Alert.alert('خطا', messageFor(error)); }
  }

  async function requestDownload(voiceId: string) {
    try {
      const item = await api.requestDownload(voiceId);
      Alert.alert('درخواست ثبت شد', `وضعیت: ${item.status}. این API فایل آفلاین تحویل نمی‌دهد.`);
    } catch (error) { Alert.alert('خطا', messageFor(error)); }
  }

  function tabTo(next: TabKey) { setTab(next); setRoute({ kind: 'tab' }); }
  const demoPage = route.kind === 'demo-page' ? findDemoPage(route.pageId) : undefined;

  return <View style={styles.root}>
    <View style={styles.content}>
      {route.kind === 'tab' && tab === 'home' && <HomeScreen onOpenPage={openPage} onOpenDemoPage={openDemoPage} onPlayDemo={playDemo} onSearch={(query = '') => { setSearchQuery(query); tabTo('search'); }} onLibrary={() => tabTo('library')} />}
      {route.kind === 'tab' && tab === 'search' && <SearchScreen key={searchQuery} initialQuery={searchQuery} onOpenPage={openPage} />}
      {route.kind === 'tab' && tab === 'library' && <LibraryScreen onOpenPage={openPage} onOpenPlaylist={(playlistId) => setRoute({ kind: 'playlist', playlistId })} onPlay={playVoice} />}
      {route.kind === 'tab' && tab === 'profile' && <ProfileScreen profile={profile} onUpdated={setProfile} onSettings={() => setRoute({ kind: 'settings' })} onCreator={() => setRoute({ kind: 'creator' })} />}
      {route.kind === 'page' && <PageDetailScreen pageId={route.pageId} onBack={() => setRoute({ kind: 'tab' })} onPlay={(voice) => playVoice(voice.id, voice.title, route.pageId, undefined, voice.positionSeconds)} onAddToPlaylist={addVoiceToPlaylist} onRequestDownload={requestDownload} onProfileUpdate={() => api.me().then(setProfile).catch(() => undefined)} />}
      {route.kind === 'demo-page' && demoPage && <DemoPageScreen page={demoPage} onBack={() => setRoute({ kind: 'tab' })} onPlay={(episode) => playDemo(demoPage, episode)} />}
      {route.kind === 'player' && <PlayerScreen key={`${route.voiceId}-${route.audioUrl}`} route={route} onBack={() => setRoute(route.demoAudioSource !== undefined && route.pageId ? { kind: 'demo-page', pageId: route.pageId } : { kind: 'tab' })} onStore={() => route.pageId && setRoute({ kind: 'store', pageId: route.pageId })} onDownload={() => requestDownload(route.voiceId)} />}
      {route.kind === 'scan' && <ScanScreen onBack={() => setRoute({ kind: 'tab' })} onOpenPage={openPage} onPlay={(result) => playVoice(result.voice.id, result.voice.title, result.page.id, { audioUrl: result.voice.audioUrl, duration: result.voice.duration, resumeAt: result.resumePositionSeconds })} />}
      {route.kind === 'settings' && <SettingsScreen onBack={() => setRoute({ kind: 'tab' })} onSignOut={onSignedOut} />}
      {route.kind === 'playlist' && <PlaylistScreen playlistId={route.playlistId} onBack={() => setRoute({ kind: 'tab' })} onPlay={playVoice} />}
      {route.kind === 'store' && <StoreScreen pageId={route.pageId} onBack={() => setRoute({ kind: 'tab' })} />}
      {route.kind === 'creator' && <CreatorScreen onBack={() => setRoute({ kind: 'tab' })} />}
    </View>
    {busy ? <View style={styles.busyBar}><ActivityIndicator color={theme.colors.coral} /><Text style={styles.busyText}>در حال دریافت لینک پخش…</Text></View> : null}
    <BottomDock active={route.kind === 'tab' ? tab : undefined} onSelect={(next) => { if (next === 'search') setSearchQuery(''); tabTo(next); }} onScan={() => setRoute({ kind: 'scan' })} />
  </View>;
}

function SearchScreen({ onOpenPage, initialQuery = '' }: { onOpenPage: (id: string) => void; initialQuery?: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [pages, setPages] = useState<PageCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true); setError('');
      api.listPages(query.trim() || undefined).then(setPages).catch((e) => setError(messageFor(e))).finally(() => setLoading(false));
    }, query ? 300 : 0);
    return () => clearTimeout(timer);
  }, [query]);
  return <ScrollView style={styles.scroll} contentContainerStyle={styles.pagePad}>
    <ScreenHeader title="کاوش و جست‌وجو" />
    <Field label="جست‌وجو" value={query} onChangeText={setQuery} placeholder="نام پادکست را بنویسید" returnKeyType="search" />
    <InlineMessage message="این جست‌وجو صفحه‌های منتشرشده را بر اساس نام پیدا می‌کند؛ برای مرور موضوع‌ها از صفحه کاوش استفاده کنید." />
    <SectionTitle title={query ? `نتایج «${query}»` : 'همه صفحه‌ها'} />
    {loading ? <ActivityIndicator color={theme.colors.coral} style={{ marginTop: 24 }} /> : null}
    {error ? <InlineMessage message={error} error /> : null}
    {!loading && !pages.length && !error ? <EmptyNotice title="نتیجه‌ای پیدا نشد" detail="نام دیگری را جست‌وجو کنید." /> : null}
    {pages.map((page) => <PageCardRow key={page.id} page={page} onPress={() => onOpenPage(page.id)} />)}
  </ScrollView>;
}

function PageDetailScreen({ pageId, onBack, onPlay, onAddToPlaylist, onRequestDownload, onProfileUpdate }: {
  pageId: string; onBack: () => void; onPlay: (voice: PageVoice) => void; onAddToPlaylist: (voiceId: string) => void; onRequestDownload: (voiceId: string) => void; onProfileUpdate: () => void;
}) {
  const [detail, setDetail] = useState<PageDetail | null>(null);
  const [favorite, setFavorite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => {
    setBusy(true); setError('');
    Promise.all([api.getPage(pageId), api.listFavorites(undefined, 50, 0)])
      .then(([page, favorites]) => { setDetail(page); setFavorite(favorites.some((item) => item.id === pageId)); })
      .catch((e) => setError(messageFor(e))).finally(() => setBusy(false));
  };
  useEffect(load, [pageId]);
  async function toggleFollow() {
    if (!detail) return;
    try { await (detail.isFollowing ? api.unfollowPage(pageId) : api.followPage(pageId)); load(); onProfileUpdate(); }
    catch (e) { setError(messageFor(e)); }
  }
  async function toggleFavorite() {
    try { favorite ? await api.removeFavorite(pageId) : await api.addFavorite(pageId); setFavorite(!favorite); }
    catch (e) { setError(messageFor(e)); }
  }
  return <ScrollView style={styles.scroll} contentContainerStyle={styles.pagePad}>
    <ScreenHeader title="صفحه پادکست" onBack={onBack} />
    {busy && !detail ? <ActivityIndicator color={theme.colors.coral} style={{ marginTop: 24 }} /> : null}
    {error ? <InlineMessage message={error} error /> : null}
    {detail ? <>
      <Card style={styles.detailHero}>
        <PageArt cover={detail.page.coverUrl} title={detail.page.title} size={150} />
        <Text style={styles.detailTitle}>{detail.page.title}</Text>
        <Text style={styles.detailMeta}>{detail.page.subscriberCount.toLocaleString()} دنبال‌کننده</Text>
        <View style={styles.inlineActions}>
          <ActionButton label={detail.isFollowing ? 'دنبال‌شده ✓' : 'دنبال کردن'} variant={detail.isFollowing ? 'secondary' : 'primary'} onPress={toggleFollow} style={{ flex: 1 }} />
          <IconButton label={favorite ? '♥' : '♡'} onPress={toggleFavorite} />
        </View>
      </Card>
      <SectionTitle title={`قسمت‌ها · ${detail.voices.length}`} />
      {detail.voices.length ? detail.voices.map((voice) => <VoiceRow key={voice.id} voice={voice} onPlay={() => onPlay(voice)} onQueue={() => onAddToPlaylist(voice.id)} onDownload={() => onRequestDownload(voice.id)} />) : <EmptyNotice title="هنوز قسمتی منتشر نشده" detail="قسمت‌های این صفحه پس از آماده‌شدن نمایش داده می‌شوند." />}
      <InlineMessage message="نظرها، امتیازها و صفحه راوی هنوز در API ارائه نشده‌اند." />
    </> : null}
  </ScrollView>;
}

function LibraryScreen({ onOpenPage, onOpenPlaylist, onPlay }: { onOpenPage: (id: string) => void; onOpenPlaylist: (id: string) => void; onPlay: (voiceId: string, title: string) => void }) {
  const [section, setSection] = useState<'following' | 'favorites' | 'playlists' | 'downloads'>('following');
  const [pages, setPages] = useState<PageCard[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    setLoading(true); setError('');
    try {
      if (section === 'following') setPages(await api.listFollowing());
      else if (section === 'favorites') setPages(await api.listFavorites());
      else if (section === 'playlists') setPlaylists(await api.listPlaylists());
      else setDownloads(await api.listDownloads());
    } catch (e) { setError(messageFor(e)); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [section]);
  async function createPlaylist() {
    if (!name.trim()) return;
    try { await api.createPlaylist(name.trim()); setName(''); await load(); }
    catch (e) { setError(messageFor(e)); }
  }
  return <ScrollView style={styles.scroll} contentContainerStyle={styles.pagePad} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={theme.colors.coral} />}>
    <ScreenHeader title="کتابخانه من" subtitle="فهرست‌های شخصی و صفحه‌های ذخیره‌شده" />
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.segmentRow}>
      {([['following', 'دنبال‌شده‌ها'], ['favorites', 'پسندیده‌ها'], ['playlists', 'فهرست‌ها'], ['downloads', 'دانلودها']] as const).map(([key, label]) => <Segment key={key} label={label} active={section === key} onPress={() => setSection(key)} />)}
    </ScrollView>
    {error ? <InlineMessage message={error} error /> : null}
    {loading ? <ActivityIndicator color={theme.colors.coral} style={{ marginTop: 20 }} /> : null}
    {(section === 'following' || section === 'favorites') && !loading && pages.length === 0 ? <EmptyNotice title="کتابخانه‌تان هنوز خالی است" detail={section === 'following' ? 'صفحه‌ای را دنبال کنید تا اینجا ببینید.' : 'صفحه‌ای را پسند کنید تا در این بخش ذخیره شود.'} /> : null}
    {(section === 'following' || section === 'favorites') ? pages.map((page) => <PageCardRow key={page.id} page={page} onPress={() => onOpenPage(page.id)} />) : null}
    {section === 'playlists' ? <>
      <Card style={styles.createCard}><Text style={styles.rowTitle}>فهرست شنیدنی بسازید</Text><Field label="نام فهرست" value={name} onChangeText={setName} placeholder="مثلاً مسیرهای آرام" /><ActionButton label="ساخت فهرست" onPress={createPlaylist} disabled={!name.trim()} /></Card>
      {!loading && !playlists.length ? <EmptyNotice title="فهرستی ندارید" detail="با ساخت فهرست می‌توانید قسمت‌ها را کنار هم نگه دارید." /> : null}
      {playlists.map((item) => <Pressable key={item.id} onPress={() => onOpenPlaylist(item.id)} style={styles.listRow}><View style={styles.rowText}><Text style={styles.rowTitle}>{item.name}</Text><Text style={styles.rowMeta}>{item.voiceCount} قسمت</Text></View><Text style={styles.rowArrow}>‹</Text></Pressable>)}
    </> : null}
    {section === 'downloads' ? <>
      <InlineMessage message="این فهرست فقط وضعیت درخواست را نشان می‌دهد؛ API فایل صوتی آفلاین تحویل نمی‌دهد." />
      {!loading && !downloads.length ? <EmptyNotice title="درخواستی ثبت نشده" detail="درخواست‌های ثبت‌شده برای قسمت‌ها اینجا دیده می‌شوند." /> : null}
      {downloads.map((item) => <View key={item.voiceId} style={styles.listRow}><PageArt title={item.title || 'قسمت'} size={54} /><View style={styles.rowText}><Text style={styles.rowTitle}>{item.title || 'قسمت صوتی'}</Text><Text style={styles.rowMeta}>{item.status === 'Completed' ? 'ثبت‌شده به‌عنوان تکمیل' : 'در انتظار'} · بدون فایل آفلاین</Text></View><Text style={styles.rowMeta}>↓</Text></View>)}
    </> : null}
  </ScrollView>;
}

function ProfileScreen({ profile, onUpdated, onSettings, onCreator }: { profile: UserProfile | null; onUpdated: (profile: UserProfile) => void; onSettings: () => void; onCreator: () => void }) {
  const [editing, setEditing] = useState(false);
  const [username, setUsername] = useState(profile?.username || '');
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [loading, setLoading] = useState(false);
  const canCreate = profile?.roles?.some((role) => role === 'ContentCreator' || role === 'Admin') || false;
  useEffect(() => { api.me().then((user) => { onUpdated(user); setUsername(user.username); setDisplayName(user.displayName); setBio(user.bio || ''); }).catch(() => undefined); }, []);
  async function saveProfile() {
    setLoading(true);
    try { const updated = await api.updateMe({ username: username.trim(), displayName: displayName.trim(), bio }); onUpdated(updated); setEditing(false); }
    catch (e) { Alert.alert('ذخیره نشد', messageFor(e)); }
    finally { setLoading(false); }
  }
  return <ScrollView style={styles.scroll} contentContainerStyle={styles.pagePad}>
    <ScreenHeader title="پروفایل کاربری" action="تنظیمات" onAction={onSettings} />
    <Card style={styles.profileCard}>
      <View style={styles.avatar}><Text style={styles.avatarText}>{(profile?.displayName || 'ش').slice(0, 1)}</Text></View>
      <Text style={styles.profileName}>{profile?.displayName || 'شنونده شنوک'}</Text>
      <Text style={styles.profileHandle}>@{profile?.username || '—'}</Text>
      <Text style={styles.profileBio}>{profile?.bio || 'به دنیای روایت‌های شنیدنی خوش آمدید.'}</Text>
      <ActionButton label={editing ? 'بستن ویرایش' : 'ویرایش پروفایل'} variant="secondary" onPress={() => setEditing(!editing)} style={{ marginTop: 12 }} />
    </Card>
    {editing ? <Card style={{ marginTop: 14 }}>
      <Field label="نام کاربری" value={username} onChangeText={setUsername} />
      <Field label="نام نمایشی" value={displayName} onChangeText={setDisplayName} />
      <Field label="درباره من" value={bio} onChangeText={setBio} multiline />
      <ActionButton label={loading ? 'در حال ذخیره…' : 'ذخیره تغییرات'} onPress={saveProfile} disabled={loading} />
    </Card> : null}
    <SectionTitle title="ادامه شنیدن" />
    <EmptyNotice title="تاریخچه شنیدن در دسترس نیست" detail="صفحهٔ API پیشرفت هر قسمت را نشان می‌دهد، اما فهرست سراسری ادامه شنیدن هنوز ارائه نشده است." />
    {canCreate ? <Card style={{ marginTop: 12 }}><Text style={styles.rowTitle}>ابزار سازنده</Text><Text style={styles.rowMeta}>ایجاد صفحه و بارگذاری صوت</Text><ActionButton label="ورود به استودیو سازنده" variant="secondary" onPress={onCreator} style={{ marginTop: 12 }} /></Card> : null}
    <InlineMessage message="آمار ساعت شنیدن، نشان‌ها و هدف هفتگی در طرح Stitch هستند اما API مربوط به آن‌ها وجود ندارد." />
  </ScrollView>;
}

function PlayerScreen({ route, onBack, onStore, onDownload }: { route: Extract<Route, { kind: 'player' }>; onBack: () => void; onStore: () => void; onDownload: () => void }) {
  const isDemo = route.demoAudioSource !== undefined;
  const player = useAudioPlayer(route.demoAudioSource ?? route.audioUrl, { updateInterval: 1000 });
  const status = useAudioPlayerStatus(player);
  const currentTime = useRef(0);
  const lastProgress = useRef(0);
  const completedOnce = useRef(false);
  const sessionId = useRef(makeClientId());
  const [speed, setSpeed] = useState(1);
  currentTime.current = status.currentTime || 0;

  useEffect(() => { setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined); }, []);
  useEffect(() => {
    if (status.isLoaded) {
      if (route.resumeAt > 0) player.seekTo(route.resumeAt).catch(() => undefined);
      player.play();
    }
    return () => { player.pause(); };
  }, [player, route.resumeAt, status.isLoaded]);
  useEffect(() => {
    if (isDemo || !status.playing) return;
    const timer = setInterval(() => {
      const position = Math.floor(currentTime.current);
      if (position - lastProgress.current >= 15) {
        lastProgress.current = position;
        api.reportProgress(route.voiceId, { playSessionId: sessionId.current, positionSeconds: position, completed: false, isSeek: false }).catch(() => undefined);
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [isDemo, route.voiceId, status.playing]);
  useEffect(() => {
    if (!isDemo && status.duration > 0 && status.currentTime >= status.duration - 2 && !completedOnce.current) {
      completedOnce.current = true;
      api.reportProgress(route.voiceId, { playSessionId: sessionId.current, positionSeconds: Math.floor(status.duration), completed: true, isSeek: false }).catch(() => undefined);
    }
  }, [isDemo, route.voiceId, status.currentTime, status.duration]);

  async function seek(delta: number) {
    const target = Math.max(0, Math.min(status.duration || route.duration || Infinity, status.currentTime + delta));
    await player.seekTo(target);
    if (!isDemo) api.reportProgress(route.voiceId, { playSessionId: sessionId.current, positionSeconds: Math.floor(target), completed: false, isSeek: delta < 0 }).catch(() => undefined);
  }
  async function togglePlayback() {
    if (status.playing) { player.pause(); return; }
    if (status.duration > 0 && status.currentTime >= status.duration - 0.25) await player.seekTo(0);
    player.play();
  }
  function setRate(next: number) { setSpeed(next); player.setPlaybackRate(next); }

  return <ScrollView style={styles.scroll} contentContainerStyle={styles.playerPage}>
    <ScreenHeader title="در حال پخش" onBack={onBack} />
    <View style={styles.playerArtwork}>{route.artwork ? <Image source={route.artwork} style={{ width: '100%', height: '100%', borderRadius: 30 }} /> : <Text style={styles.playerWave}>≈  ♫  ≈</Text>}</View>
    <Text style={styles.playerOverline}>{isDemo ? 'قطعهٔ نمونه · پخش آفلاین' : 'قسمت صوتی شنوک'}</Text>
    <Text style={styles.playerTitle}>{route.title}</Text>
    <Text style={styles.playerMeta}>{route.pageTitle || 'صدای شنوک · روایت شنیدنی'}</Text>
    <Card style={styles.playerCard}>
      <View style={styles.timeline}><View style={[styles.timelineFill, { width: `${status.duration ? Math.min(100, status.currentTime / status.duration * 100) : 0}%` }]} /></View>
      <View style={styles.timeRow}><Text style={styles.rowMeta}>{formatTime(status.duration || route.duration || 0)}</Text><Text style={styles.rowMeta}>{formatTime(status.currentTime || route.resumeAt)}</Text></View>
      <View style={styles.playerControls}>
        <Pressable onPress={() => seek(15)} style={styles.skip}><Text style={styles.skipText}>+۱۵</Text></Pressable>
        <Pressable onPress={togglePlayback} accessibilityRole="button" accessibilityLabel={status.playing ? 'مکث' : 'پخش'} style={styles.playButton}><Text style={styles.playGlyph}>{status.playing ? 'Ⅱ' : '▶'}</Text></Pressable>
        <Pressable onPress={() => seek(-15)} style={styles.skip}><Text style={styles.skipText}>−۱۵</Text></Pressable>
      </View>
      <View style={styles.playerExtras}>
        <Pressable onPress={() => setRate(speed === 1 ? 1.25 : speed === 1.25 ? 1.5 : 1)} style={styles.pill}><Text style={styles.pillText}>{speed}×</Text></Pressable>
        <Text style={styles.rowMeta}>{isDemo ? 'فایل نمونهٔ داخل برنامه' : 'کیفیت تطبیقی HLS'}</Text>
        {!isDemo ? <Pressable onPress={onDownload} style={styles.pill}><Text style={styles.pillText}>↓ ثبت درخواست</Text></Pressable> : null}
      </View>
    </Card>
    {status.isBuffering ? <InlineMessage message="در حال بارگذاری صدا…" /> : null}
    {status.error ? <InlineMessage message={`پخش انجام نشد: ${status.error}`} error /> : null}
    <InlineMessage message={isDemo ? 'صدای نمونه به‌صورت مصنوعی ساخته شده است. می‌توانید مکث، جابه‌جایی، تغییر سرعت و پخش دوباره را امتحان کنید؛ پیشرفت در سرور ثبت نمی‌شود.' : 'لینک پخش موقت است؛ در صورت انقضا دوباره پخش را از صفحه قسمت آغاز کنید.'} />
    {route.notice ? <Card style={{ marginTop: 13 }}><Text style={styles.rowMeta}>{route.notice}</Text><ActionButton label="مشاهده وضعیت فروشگاه" variant="secondary" onPress={onStore} disabled={!route.pageId} style={{ marginTop: 10 }} /></Card> : null}
    {route.pageId ? <ActionButton label="مشاهده صفحه پادکست" variant="secondary" onPress={onBack} style={{ marginTop: 16 }} /> : null}
    <Text style={styles.footerNote}>گزینه‌های زمان‌سنج و صف پخش با سرور همگام نمی‌شوند.</Text>
  </ScrollView>;
}

function ScanScreen({ onBack, onOpenPage, onPlay }: { onBack: () => void; onOpenPage: (id: string) => void; onPlay: (result: ScanResult) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ScanResult | null>(null);
  async function selectAndScan(camera: boolean) {
    setError(''); setResult(null);
    try {
      if (camera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) { setError('برای گرفتن عکس کارت صوتی، اجازه دوربین لازم است.'); return; }
      }
      const picker = camera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: false })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: false });
      if (picker.canceled || !picker.assets.length) return;
      const asset = picker.assets[0];
      const type = asset.mimeType || (asset.fileName?.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
      if (!['image/jpeg', 'image/png'].includes(type)) { setError('فقط عکس JPEG یا PNG قابل اسکن است.'); return; }
      setBusy(true);
      const found = await api.scan(makeClientId(), { uri: asset.uri, name: asset.fileName || 'waveform.jpg', type });
      setResult(found);
    } catch (e) { setError(messageFor(e)); }
    finally { setBusy(false); }
  }
  async function follow() {
    if (!result) return;
    try { await api.followPage(result.page.id); Alert.alert('دنبال شد', 'این صفحه به فهرست دنبال‌شده‌ها اضافه شد.'); }
    catch (e) { Alert.alert('امکان دنبال‌کردن نیست', messageFor(e)); }
  }
  return <ScrollView style={styles.scroll} contentContainerStyle={styles.pagePad}>
    <ScreenHeader title="اسکن کارت صوتی" onBack={onBack} />
    <Card style={styles.scanPreview}>
      <Text style={styles.scanIcon}>≈♫≈</Text>
      <View style={styles.scanCorners}><Text style={styles.scanBars}>▂ ▅ ▃ ▆ ▄ ▇ ▂ ▅ ▃ ▆</Text></View>
      <Text style={styles.scanHint}>الگوی موج صوتی چاپ‌شده را داخل کادر قرار دهید</Text>
    </Card>
    <Text style={styles.scanDescription}>از کارت صوتی عکس بگیرید یا تصویر آن را از گالری انتخاب کنید. برای خوانایی بهتر نور کافی باشد.</Text>
    {busy ? <Card style={styles.processing}><ActivityIndicator color={theme.colors.coral} /><Text style={styles.rowTitle}>در حال پردازش و تطبیق موج صوتی…</Text></Card> : null}
    {error ? <InlineMessage message={error} error /> : null}
    {result ? <Card style={styles.scanResult}>
      <Text style={styles.eyebrow}>پیدا شد</Text>
      <Text style={styles.rowTitle}>{result.voice.title}</Text>
      <Text style={styles.rowMeta}>{result.page.title} · ادامه از {formatTime(result.resumePositionSeconds)}</Text>
      <View style={styles.inlineActions}>
        <ActionButton label="پخش قسمت" onPress={() => onPlay(result)} style={{ flex: 1 }} />
        {result.promptFollow ? <ActionButton label="دنبال کردن»" variant="secondary" onPress={follow} style={{ flex: 1 }} /> : null}
      </View>
      <Pressable onPress={() => onOpenPage(result.page.id)}><Text style={styles.link}>رفتن به صفحه پادکست</Text></Pressable>
    </Card> : null}
    <ActionButton label="گرفتن عکس با دوربین" onPress={() => selectAndScan(true)} disabled={busy} style={{ marginTop: 14 }} />
    <ActionButton label="انتخاب از گالری" variant="secondary" onPress={() => selectAndScan(false)} disabled={busy} style={{ marginTop: 10 }} />
    <Text style={styles.footerNote}>این الگو QR code نیست؛ تصویر موج صوتی چاپ‌شده را اسکن کنید.</Text>
  </ScrollView>;
}

function SettingsScreen({ onBack, onSignOut }: { onBack: () => void; onSignOut: () => void }) {
  const [notifications, setNotifications] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  async function changePassword() {
    setBusy(true);
    try { await api.changePassword({ currentPassword: currentPassword || null, newPassword }); setCurrentPassword(''); setNewPassword(''); Alert.alert('انجام شد', 'رمز عبور تغییر کرد.'); }
    catch (e) { Alert.alert('تغییر رمز انجام نشد', messageFor(e)); }
    finally { setBusy(false); }
  }
  async function logout() {
    try { await api.logout(); } catch { /* clear local session even if the network is unavailable */ }
    onSignOut();
  }
  return <ScrollView style={styles.scroll} contentContainerStyle={styles.pagePad}>
    <ScreenHeader title="تنظیمات" onBack={onBack} />
    <Card style={styles.settingRow}><View style={styles.rowText}><Text style={styles.rowTitle}>اعلان‌ها</Text><Text style={styles.rowMeta}>ذخیره‌سازی اعلان‌ها در سرور وجود ندارد</Text></View><Switch value={notifications} onValueChange={setNotifications} trackColor={{ true: theme.colors.coral }} /></Card>
    <InlineMessage message="ظاهر، زبان و کیفیت پخش فعلاً در همین دستگاه تنظیم می‌شوند؛ API ترجیحات کاربر و ارسال اعلان ندارد." />
    <SectionTitle title="تغییر رمز عبور" />
    <Card>
      <Field label="رمز فعلی" value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry />
      <Field label="رمز جدید" value={newPassword} onChangeText={setNewPassword} secureTextEntry />
      <ActionButton label={busy ? 'در حال ذخیره…' : 'ذخیره رمز جدید'} onPress={changePassword} disabled={busy || !newPassword} />
    </Card>
    <ActionButton label="خروج از حساب کاربری" variant="secondary" onPress={logout} style={{ marginTop: 18 }} />
  </ScrollView>;
}

function PlaylistScreen({ playlistId, onBack, onPlay }: { playlistId: string; onBack: () => void; onPlay: (voiceId: string, title: string) => void }) {
  const [playlist, setPlaylist] = useState<PlaylistDetail | null>(null);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');
  const load = () => api.getPlaylist(playlistId).then((item) => { setPlaylist(item); setNewName(item.name); }).catch((e) => setError(messageFor(e)));
  useEffect(() => { load(); }, [playlistId]);
  async function rename() {
    if (!newName.trim()) return;
    try { setPlaylist(await api.renamePlaylist(playlistId, newName.trim())); }
    catch (e) { setError(messageFor(e)); }
  }
  function remove() {
    Alert.alert('حذف فهرست', 'این کار برگشت‌پذیر نیست.', [
      { text: 'انصراف', style: 'cancel' },
      { text: 'حذف', style: 'destructive', onPress: () => api.deletePlaylist(playlistId).then(onBack).catch((e) => setError(messageFor(e))) },
    ]);
  }
  return <ScrollView style={styles.scroll} contentContainerStyle={styles.pagePad}>
    <ScreenHeader title="فهرست شخصی" onBack={onBack} />
    {error ? <InlineMessage message={error} error /> : null}
    {playlist ? <>
      <Field label="نام فهرست" value={newName} onChangeText={setNewName} />
      <View style={styles.inlineActions}><ActionButton label="تغییر نام" onPress={rename} style={{ flex: 1 }} /><ActionButton label="حذف" variant="secondary" onPress={remove} style={{ flex: 1 }} /></View>
      <SectionTitle title={`قسمت‌ها · ${playlist.voices.length}`} />
      {!playlist.voices.length ? <EmptyNotice title="فهرست خالی است" detail="از صفحه پادکست، قسمت‌ها را با دکمه افزودن به فهرست اضافه کنید." /> : playlist.voices.map((voice) => <Pressable key={voice.id} onPress={() => onPlay(voice.id, voice.title)} style={styles.listRow}><PageArt title={voice.title} size={56} /><View style={styles.rowText}><Text style={styles.rowTitle}>{voice.title}</Text><Text style={styles.rowMeta}>برای پخش لمس کنید</Text></View><Text style={styles.playInline}>▶</Text></Pressable>)}
    </> : <ActivityIndicator color={theme.colors.coral} />}
  </ScrollView>;
}

function StoreScreen({ pageId, onBack }: { pageId: string; onBack: () => void }) {
  const [product, setProduct] = useState<{ pageId: string; title: string; available: boolean } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api.getStoreProduct(pageId).then(setProduct).catch((e) => setError(messageFor(e))); }, [pageId]);
  return <ScrollView style={styles.scroll} contentContainerStyle={styles.pagePad}>
    <ScreenHeader title="فروشگاه شنوک" onBack={onBack} />
    {error ? <InlineMessage message={error} error /> : null}
    {product ? <Card style={styles.profileCard}><Text style={styles.eyebrow}>محصول</Text><Text style={styles.detailTitle}>{product.title}</Text><Text style={styles.rowMeta}>وضعیت خرید: {product.available ? 'در دسترس' : 'هنوز فعال نشده'}</Text><InlineMessage message="در حال حاضر پرداخت یا ثبت خرید از طریق backend پشتیبانی نمی‌شود." /></Card> : null}
  </ScrollView>;
}

function CreatorScreen({ onBack }: { onBack: () => void }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [pageId, setPageId] = useState('');
  const [voiceTitle, setVoiceTitle] = useState('');
  const [file, setFile] = useState<{ uri: string; name: string; type: string } | null>(null);
  const [waveformId, setWaveformId] = useState('');
  const [voices, setVoices] = useState<PageVoice[]>([]);
  const [existingVoiceId, setExistingVoiceId] = useState('');
  const [existingVoiceTitle, setExistingVoiceTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function create() {
    setBusy(true); setMessage('');
    try {
      const response = await api.createPage({ title: title.trim(), description });
      const data = response as { pageId?: string; id?: string; name?: string };
      const id = data.pageId || data.id || data.name?.split('/').pop();
      if (!id) throw new Error('شناسه صفحه از پاسخ سرور دریافت نشد.');
      setPageId(id); setMessage('پیش‌نویس ساخته شد. فایل صوتی را اضافه کنید.');
      api.getPage(id).then((page) => setVoices(page.voices)).catch(() => undefined);
    } catch (e) { setMessage(messageFor(e)); }
    finally { setBusy(false); }
  }
  async function pickVoice() {
    const picked = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true, multiple: false });
    if (!picked.canceled && picked.assets[0]) {
      const asset = picked.assets[0];
      setFile({ uri: asset.uri, name: asset.name || 'audio.mp3', type: asset.mimeType || 'audio/mpeg' });
    }
  }
  async function upload() {
    if (!pageId || !file) return;
    setBusy(true); setMessage('');
    try { await api.uploadVoice(pageId, voiceTitle.trim() || file.name, file); setMessage('بارگذاری ثبت شد؛ فایل هنوز در حال بسته‌بندی است. وضعیت آماده‌سازی در API فعلی قابل بازیابی نیست.'); }
    catch (e) { setMessage(messageFor(e)); }
    finally { setBusy(false); }
  }
  async function doPublish() {
    setBusy(true);
    try { await api.publishPage(pageId); setMessage('درخواست انتشار انجام شد.'); }
    catch (e) { setMessage(messageFor(e)); }
    finally { setBusy(false); }
  }
  async function updateMetadata() {
    if (!pageId) return;
    setBusy(true);
    try { await api.updatePage(pageId, { title: title.trim(), description }); setMessage('مشخصات صفحه به‌روز شد.'); }
    catch (e) { setMessage(messageFor(e)); }
    finally { setBusy(false); }
  }
  async function addExistingVoice() {
    if (!pageId || !existingVoiceId.trim()) return;
    setBusy(true);
    try {
      await api.addVoiceToPage(pageId, existingVoiceId.trim());
      setVoices((await api.getPage(pageId)).voices);
      setExistingVoiceId(''); setMessage('قسمت به صفحه اضافه شد.');
    } catch (e) { setMessage(messageFor(e)); }
    finally { setBusy(false); }
  }
  async function renameExistingVoice() {
    if (!existingVoiceId.trim() || !existingVoiceTitle.trim()) return;
    setBusy(true);
    try {
      await api.updateVoiceTitle(existingVoiceId.trim(), existingVoiceTitle.trim());
      if (pageId) setVoices((await api.getPage(pageId)).voices);
      setMessage('عنوان قسمت به‌روز شد.');
    } catch (e) { setMessage(messageFor(e)); }
    finally { setBusy(false); }
  }
  async function saveOrder() {
    if (!pageId) return;
    setBusy(true);
    try { await api.reorderPageVoices(pageId, voices.map((voice) => voice.id)); setMessage('ترتیب قسمت‌ها ذخیره شد.'); }
    catch (e) { setMessage(messageFor(e)); }
    finally { setBusy(false); }
  }
  function moveVoice(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= voices.length) return;
    setVoices((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }
  async function archive() {
    if (!pageId) return;
    setBusy(true);
    try { await api.archivePage(pageId); setMessage('صفحه بایگانی شد.'); }
    catch (e) { setMessage(messageFor(e)); }
    finally { setBusy(false); }
  }
  async function registerWaveform() {
    setBusy(true);
    try {
      const result = await api.registerWaveform({ targetType: 'Page', targetId: pageId });
      const data = result as { waveformId?: string; id?: string; name?: string };
      const id = data.waveformId || data.id || data.name?.split('/').pop();
      setWaveformId(id || '');
      setMessage(id ? `موج صوتی ثبت شد: ${id}` : 'موج صوتی ثبت شد؛ پاسخ سرور را برای کد چاپ بررسی کنید.');
    } catch (e) { setMessage(messageFor(e)); }
    finally { setBusy(false); }
  }
  async function revokeWaveform() {
    setBusy(true);
    try { await api.revokeWaveform(waveformId); setMessage('موج صوتی باطل شد.'); setWaveformId(''); }
    catch (e) { setMessage(messageFor(e)); }
    finally { setBusy(false); }
  }
  return <ScrollView style={styles.scroll} contentContainerStyle={styles.pagePad}>
    <ScreenHeader title="استودیو سازنده" onBack={onBack} />
    <InlineMessage message="API فهرست پیش‌نویس‌ها و وضعیت بسته‌بندی را ندارد؛ این صفحه فقط صفحه‌ای را که همین‌جا می‌سازید نگه می‌دارد." />
    <Card>
      <SectionTitle title="ساخت صفحه" />
      <Field label="عنوان" value={title} onChangeText={setTitle} />
      <Field label="توضیحات" value={description} onChangeText={setDescription} multiline />
      <ActionButton label={busy ? 'در حال ذخیره…' : 'ایجاد پیش‌نویس'} onPress={create} disabled={busy || !title.trim()} />
      {pageId ? <Text style={styles.idText}>شناسه صفحه: {pageId}</Text> : null}
    </Card>
    {pageId ? <Card style={{ marginTop: 14 }}>
      <SectionTitle title="مدیریت صفحه" />
      <ActionButton label="ذخیره مشخصات صفحه" variant="secondary" onPress={updateMetadata} disabled={busy} />
      <SectionTitle title={`ترتیب قسمت‌ها · ${voices.length}`} />
      {voices.map((voice, index) => <View key={voice.id} style={styles.creatorVoiceRow}>
        <View style={styles.rowText}><Text style={styles.rowTitle}>{voice.title}</Text><Text style={styles.rowMeta}>{voice.id.slice(0, 8)} · {formatTime(voice.duration || 0)}</Text></View>
        <Pressable onPress={() => moveVoice(index, 1)}><Text style={styles.link}>↓</Text></Pressable>
        <Pressable onPress={() => moveVoice(index, -1)}><Text style={styles.link}>↑</Text></Pressable>
      </View>)}
      {voices.length ? <ActionButton label="ذخیره ترتیب قسمت‌ها" variant="secondary" onPress={saveOrder} disabled={busy} style={{ marginBottom: 12 }} /> : null}
      <Field label="شناسه قسمت موجود" value={existingVoiceId} onChangeText={setExistingVoiceId} placeholder="GUID" rightToLeft={false} />
      <ActionButton label="افزودن قسمت موجود به صفحه" variant="secondary" onPress={addExistingVoice} disabled={busy || !existingVoiceId.trim()} />
      <Field label="عنوان جدید برای قسمت" value={existingVoiceTitle} onChangeText={setExistingVoiceTitle} placeholder="عنوان قسمت" />
      <ActionButton label="به‌روزرسانی عنوان قسمت" variant="secondary" onPress={renameExistingVoice} disabled={busy || !existingVoiceId.trim() || !existingVoiceTitle.trim()} />
      <SectionTitle title="بارگذاری قسمت" />
      <Field label="عنوان قسمت" value={voiceTitle} onChangeText={setVoiceTitle} />
      <ActionButton label={file ? file.name : 'انتخاب فایل صوتی'} variant="secondary" onPress={pickVoice} />
      <ActionButton label="بارگذاری فایل" onPress={upload} disabled={busy || !file} style={{ marginTop: 10 }} />
      <ActionButton label="ثبت موج صوتی برای صفحه" variant="secondary" onPress={registerWaveform} disabled={busy} style={{ marginTop: 10 }} />
      {waveformId ? <ActionButton label="باطل‌کردن موج صوتی" variant="secondary" onPress={revokeWaveform} disabled={busy} style={{ marginTop: 8 }} /> : null}
      <ActionButton label="انتشار صفحه" onPress={doPublish} disabled={busy} style={{ marginTop: 10 }} />
      <ActionButton label="بایگانی صفحه" variant="secondary" onPress={archive} disabled={busy} style={{ marginTop: 9 }} />
    </Card> : null}
    {message ? <InlineMessage message={message} error={message.includes('خطا') || message.includes('دریافت نشد')} /> : null}
  </ScrollView>;
}

function PageCardRow({ page, onPress }: { page: PageCard; onPress: () => void }) {
  return <Pressable onPress={onPress} style={({ pressed }) => [styles.pageCardRow, pressed && { opacity: 0.78 }]}>
    <PageArt cover={page.cover} title={page.title} size={74} />
    <View style={styles.rowText}><Text style={styles.rowTitle} numberOfLines={2}>{page.title}</Text><Text style={styles.rowMeta}>{page.subscriberCount.toLocaleString()} همراه</Text></View>
    <Text style={styles.rowArrow}>‹</Text>
  </Pressable>;
}

function VoiceRow({ voice, onPlay, onQueue, onDownload }: { voice: PageVoice; onPlay: () => void; onQueue: () => void; onDownload: () => void }) {
  return <Card style={styles.voiceCard}>
    <Pressable onPress={onPlay} style={styles.voiceMain}>
      <PageArt title={voice.title} size={62} />
      <View style={styles.rowText}><Text numberOfLines={2} style={styles.rowTitle}>{voice.title}</Text><Text style={styles.rowMeta}>{formatTime(voice.duration || 0)} {voice.isCompleted ? '· تمام‌شده' : voice.positionSeconds ? `· ادامه از ${formatTime(voice.positionSeconds)}` : ''}</Text></View>
      <Text style={styles.playInline}>▶</Text>
    </Pressable>
    <View style={styles.voiceActions}><Pressable onPress={onQueue}><Text style={styles.link}>＋ افزودن به فهرست</Text></Pressable><Pressable onPress={onDownload}><Text style={styles.rowMeta}>↓ ثبت دانلود</Text></Pressable></View>
  </Card>;
}

function ScreenHeader({ title, subtitle, onBack, action, onAction }: { title: string; subtitle?: string; onBack?: () => void; action?: string; onAction?: () => void }) {
  return <View style={styles.screenHeader}>
    <View style={styles.screenHeaderSide}>{onBack ? <IconButton label="›" onPress={onBack} /> : action ? <Pressable onPress={onAction}><Text style={styles.link}>{action}</Text></Pressable> : <BrandMark compact />}</View>
    <View style={{ flex: 1 }}><Text style={styles.screenTitle}>{title}</Text>{subtitle ? <Text style={styles.screenSubtitle}>{subtitle}</Text> : null}</View>
    {onBack && action ? <Pressable onPress={onAction}><Text style={styles.link}>{action}</Text></Pressable> : null}
  </View>;
}

function Segment({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} style={[styles.segment, active && styles.segmentActive]}><Text style={[styles.segmentText, active && styles.segmentTextActive]}>{label}</Text></Pressable>;
}

function messageFor(error: unknown): string {
  if (error instanceof ApiError) {
    const fieldMessages = error.problem.errors ? Object.values(error.problem.errors).flat().join(' · ') : '';
    return fieldMessages || error.message || 'درخواست انجام نشد.';
  }
  return error instanceof Error ? error.message : 'ارتباط با سرور برقرار نشد.';
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '۰:۰۰';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = `${total % 60}`.padStart(2, '0');
  return `${mins}:${secs}`;
}

function makeClientId(): string { return `sn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; }

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  content: { flex: 1 },
  scroll: { flex: 1 },
  pagePad: { paddingHorizontal: 20, paddingTop: 13, paddingBottom: 26 },
  eyebrow: { color: theme.colors.coralDeep, fontSize: 11, fontWeight: '800', textAlign: 'right', marginBottom: 5 },
  pageCardRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: 13, marginBottom: 10, backgroundColor: theme.colors.surface, padding: 10, borderRadius: 21, shadowColor: '#462314', shadowOpacity: 0.05, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 1 },
  rowText: { flex: 1 },
  rowTitle: { color: theme.colors.ink, fontSize: 15, fontWeight: '800', textAlign: 'right' },
  rowMeta: { color: theme.colors.muted, fontSize: 12, textAlign: 'right', marginTop: 5, lineHeight: 18 },
  rowArrow: { color: theme.colors.muted, fontSize: 26, paddingHorizontal: 3 },
  screenHeader: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 8, marginBottom: 12 },
  screenHeaderSide: { minWidth: 45, alignItems: 'flex-start' },
  screenTitle: { color: theme.colors.ink, fontSize: 22, fontWeight: '800', textAlign: 'right' },
  screenSubtitle: { color: theme.colors.muted, fontSize: 12, textAlign: 'right', marginTop: 3 },
  link: { color: theme.colors.teal, fontWeight: '800', fontSize: 13, textAlign: 'right', marginTop: 8 },
  detailHero: { alignItems: 'center', paddingVertical: 23, backgroundColor: theme.colors.surface },
  detailTitle: { color: theme.colors.ink, fontSize: 22, fontWeight: '800', textAlign: 'center', marginTop: 14, lineHeight: 31 },
  detailMeta: { color: theme.colors.muted, fontSize: 13, marginTop: 7 },
  inlineActions: { flexDirection: 'row-reverse', gap: 9, alignItems: 'center', width: '100%', marginTop: 15 },
  voiceCard: { marginBottom: 10, padding: 12 },
  voiceMain: { flexDirection: 'row-reverse', alignItems: 'center', gap: 11 },
  voiceActions: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center', marginTop: 9, paddingTop: 9, borderTopWidth: 1, borderTopColor: '#F1E9E6' },
  playInline: { color: theme.colors.coral, fontSize: 17, fontWeight: '800', paddingHorizontal: 5 },
  segmentRow: { flexDirection: 'row-reverse', gap: 8, paddingVertical: 5 },
  segment: { paddingHorizontal: 15, paddingVertical: 10, borderRadius: 15, backgroundColor: theme.colors.surfaceSoft },
  segmentActive: { backgroundColor: theme.colors.coral },
  segmentText: { color: theme.colors.ink, fontSize: 12, fontWeight: '700' },
  segmentTextActive: { color: theme.colors.white },
  createCard: { marginTop: 13 },
  listRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: 12, backgroundColor: theme.colors.surface, borderRadius: 18, padding: 12, marginBottom: 9 },
  playerPage: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 13, paddingBottom: 30, alignItems: 'stretch' },
  playerArtwork: { height: 300, borderRadius: 30, backgroundColor: theme.colors.teal, alignItems: 'center', justifyContent: 'center', marginVertical: 18 },
  playerWave: { color: theme.colors.tealTint, fontSize: 45, fontWeight: '800' },
  playerOverline: { color: theme.colors.coralDeep, fontSize: 12, textAlign: 'center', fontWeight: '800' },
  playerTitle: { color: theme.colors.ink, fontSize: 24, textAlign: 'center', fontWeight: '800', marginTop: 8 },
  playerMeta: { color: theme.colors.muted, fontSize: 13, textAlign: 'center', marginTop: 6, marginBottom: 16 },
  playerCard: { padding: 17 },
  timeline: { width: '100%', height: 5, backgroundColor: '#E5E0D8', borderRadius: 3, overflow: 'hidden' },
  timelineFill: { height: '100%', backgroundColor: theme.colors.coral, borderRadius: 3 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 7 },
  playerControls: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 27, marginTop: 17 },
  playButton: { width: 68, height: 68, borderRadius: 24, backgroundColor: theme.colors.coral, alignItems: 'center', justifyContent: 'center' },
  playGlyph: { color: theme.colors.white, fontSize: 27, fontWeight: '800' },
  skip: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surfaceSoft, borderRadius: 16 },
  skipText: { color: theme.colors.ink, fontWeight: '700' },
  playerExtras: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center', marginTop: 19 },
  pill: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 14, backgroundColor: theme.colors.surfaceSoft },
  pillText: { color: theme.colors.teal, fontWeight: '800', fontSize: 12 },
  footerNote: { color: theme.colors.muted, fontSize: 11, textAlign: 'center', lineHeight: 18, marginTop: 16 },
  scanPreview: { height: 360, backgroundColor: '#243A3B', alignItems: 'center', justifyContent: 'center', marginTop: 6, overflow: 'hidden' },
  scanIcon: { color: theme.colors.tealTint, fontSize: 32, fontWeight: '800', marginBottom: 20 },
  scanCorners: { width: '90%', height: 145, borderWidth: 2, borderColor: theme.colors.coral, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  scanBars: { color: theme.colors.white, fontSize: 20, letterSpacing: 1 },
  scanHint: { color: theme.colors.white, fontSize: 13, textAlign: 'center', marginTop: 19 },
  scanDescription: { color: theme.colors.muted, textAlign: 'center', fontSize: 13, lineHeight: 21, marginVertical: 14 },
  processing: { flexDirection: 'row-reverse', alignItems: 'center', gap: 10 },
  scanResult: { marginVertical: 12 },
  settingRow: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between' },
  creatorVoiceRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#F1E9E6' },
  profileCard: { alignItems: 'center', paddingVertical: 24 },
  avatar: { width: 84, height: 84, borderRadius: 30, backgroundColor: theme.colors.teal, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: theme.colors.white, fontSize: 34, fontWeight: '800' },
  profileName: { color: theme.colors.ink, fontSize: 22, fontWeight: '800', marginTop: 13 },
  profileHandle: { color: theme.colors.teal, fontSize: 13, marginTop: 4 },
  profileBio: { color: theme.colors.muted, fontSize: 13, textAlign: 'center', lineHeight: 21, marginTop: 9 },
  idText: { color: theme.colors.muted, fontSize: 11, textAlign: 'right', marginTop: 10 },
  busyBar: { position: 'absolute', top: 55, alignSelf: 'center', flexDirection: 'row-reverse', gap: 8, backgroundColor: theme.colors.surface, padding: 10, borderRadius: 14, elevation: 4 },
  busyText: { color: theme.colors.muted, fontSize: 12 },
});
