import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type {
  ApiProblem,
  AuthTokens,
  CatalogCategory,
  DiscoveryPageCard,
  DownloadItem,
  Favorite,
  HomeFeed,
  PageCard,
  PageDetail,
  Playback,
  PlaylistDetail,
  PlaylistSummary,
  RegisterBody,
  ScanResult,
  UserProfile,
} from './types';

const ACCESS_KEY = 'shenok.access-token';
const REFRESH_KEY = 'shenok.refresh-token';
const EXPIRES_KEY = 'shenok.access-token-expires';
export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL ||
  (Platform.OS === 'android' ? 'http://10.0.2.2:5080' : 'http://localhost:5080')).replace(/\/$/, '');

export class ApiError extends Error {
  status: number;
  problem: ApiProblem;

  constructor(status: number, problem: ApiProblem) {
    super(problem.detail || problem.title || `Request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem;
  }
}

let accessToken: string | null = null;
let refreshToken: string | null = null;
let expiresAt: string | null = null;
let refreshInFlight: Promise<boolean> | null = null;

export async function loadStoredSession(): Promise<AuthTokens | null> {
  const [access, refresh, expiry] = await Promise.all([
    SecureStore.getItemAsync(ACCESS_KEY),
    SecureStore.getItemAsync(REFRESH_KEY),
    SecureStore.getItemAsync(EXPIRES_KEY),
  ]);
  accessToken = access;
  refreshToken = refresh;
  expiresAt = expiry;
  return access && refresh && expiry
    ? { accessToken: access, refreshToken: refresh, accessTokenExpiresAt: expiry }
    : null;
}

export async function saveSession(tokens: AuthTokens): Promise<void> {
  accessToken = tokens.accessToken;
  refreshToken = tokens.refreshToken;
  expiresAt = tokens.accessTokenExpiresAt;
  await Promise.all([
    SecureStore.setItemAsync(ACCESS_KEY, tokens.accessToken),
    SecureStore.setItemAsync(REFRESH_KEY, tokens.refreshToken),
    SecureStore.setItemAsync(EXPIRES_KEY, tokens.accessTokenExpiresAt),
  ]);
}

export async function clearSession(): Promise<void> {
  accessToken = null;
  refreshToken = null;
  expiresAt = null;
  await Promise.all([
    SecureStore.deleteItemAsync(ACCESS_KEY),
    SecureStore.deleteItemAsync(REFRESH_KEY),
    SecureStore.deleteItemAsync(EXPIRES_KEY),
  ]);
}

function toQuery(values: Record<string, string | number | undefined | null>): string {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  });
  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}

async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let payload: unknown = undefined;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  if (!response.ok) throw new ApiError(response.status, (payload || {}) as ApiProblem);
  return payload as T;
}

async function refreshTokens(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  if (!accessToken || !refreshToken) return false;
  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ refreshToken }),
      });
      if (!response.ok) return false;
      const tokens = (await response.json()) as AuthTokens;
      await saveSession(tokens);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  formData?: FormData;
  anonymous?: boolean;
  retryAfterRefresh?: boolean;
};

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (!options.anonymous && accessToken) headers.Authorization = `Bearer ${accessToken}`;
  let body: BodyInit | undefined;
  if (options.formData) body = options.formData;
  else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method || 'GET',
    headers,
    body,
  });
  if (response.status === 401 && options.retryAfterRefresh !== false && !options.anonymous && path !== '/refresh') {
    if (await refreshTokens()) return request<T>(path, { ...options, retryAfterRefresh: false });
    await clearSession();
  }
  return parseResponse<T>(response);
}

export const api = {
  health: () => request<{ status?: string }>('/health', { anonymous: true }),

  register: (body: RegisterBody) => request<{ userId: string; username: string; verificationStatus: string }>('/register', { method: 'POST', body, anonymous: true }),
  requestOtp: (body: { email?: string | null; phoneNumber?: string | null; purpose: 'register' | 'login' }) => request<void>('/otp/request', { method: 'POST', body, anonymous: true }),
  confirmOtp: (body: { email?: string | null; phoneNumber?: string | null; code: string; purpose: 'register' | 'login' }) => request<AuthTokens>('/otp/confirm', { method: 'POST', body, anonymous: true }),
  login: (body: { email?: string | null; phoneNumber?: string | null; password: string }) => request<AuthTokens>('/login', { method: 'POST', body, anonymous: true }),
  refresh: async () => {
    if (!refreshToken || !accessToken) throw new ApiError(401, { detail: 'ورود شما منقضی شده است.' });
    const ok = await refreshTokens();
    if (!ok) throw new ApiError(401, { detail: 'برای ادامه دوباره وارد شوید.' });
  },
  logout: async () => {
    if (refreshToken) await request<void>('/logout', { method: 'POST', body: { refreshToken } });
    await clearSession();
  },
  me: () => request<UserProfile>('/users/me'),
  updateMe: (body: { username: string; displayName: string; avatarUrl?: string | null; bio?: string | null }) => request<UserProfile>('/users/me', { method: 'PATCH', body }),
  changePassword: (body: { currentPassword?: string | null; newPassword: string }) => request<void>('/users/me/password', { method: 'POST', body }),
  publicProfile: (username: string) => request<{ username: string; displayName: string; avatarUrl: string | null; bio: string | null }>(`/users/${encodeURIComponent(username)}`),

  listPages: (query?: string, limit = 20, offset = 0) => request<PageCard[]>(`/pages${toQuery({ query, limit, offset })}`),
  getHomeFeed: (limit = 12, offset = 0) => request<HomeFeed>(`/home/feed${toQuery({ limit, offset })}`),
  listCategories: (limit = 50, offset = 0) => request<CatalogCategory[]>(`/categories${toQuery({ limit, offset })}`),
  listCategoryPages: (categoryId: string, limit = 12, offset = 0) => request<DiscoveryPageCard[]>(`/categories/${encodeURIComponent(categoryId)}/pages${toQuery({ limit, offset })}`),
  getPage: (pageId: string) => request<PageDetail>(`/pages/${pageId}`),
  followPage: (pageId: string) => request<void>(`/pages/${pageId}/follow`, { method: 'POST' }),
  unfollowPage: (pageId: string) => request<void>(`/pages/${pageId}/follow`, { method: 'DELETE' }),
  createPage: (body: { title: string; description?: string | null; coverImageUrl?: string | null }) => request<unknown>('/pages', { method: 'POST', body }),
  updatePage: (pageId: string, body: { title: string; description?: string | null; coverImageUrl?: string | null }) => request<unknown>(`/pages/${pageId}`, { method: 'PUT', body }),
  publishPage: (pageId: string) => request<unknown>(`/pages/${pageId}/publish`, { method: 'POST' }),
  archivePage: (pageId: string) => request<unknown>(`/pages/${pageId}/archive`, { method: 'POST' }),
  reorderPageVoices: (pageId: string, voiceIds: string[]) => request<unknown>(`/pages/${pageId}/voices/order`, { method: 'PUT', body: { voiceIds } }),
  addVoiceToPage: (pageId: string, voiceId: string) => request<unknown>(`/pages/${pageId}/voices/${voiceId}`, { method: 'POST' }),
  uploadVoice: (pageId: string, title: string, file: { uri: string; name: string; type: string }) => {
    const form = new FormData();
    form.append('title', title);
    form.append('file', file as unknown as Blob);
    return request<unknown>(`/pages/${pageId}/voices`, { method: 'POST', formData: form });
  },
  updateVoiceTitle: (voiceId: string, title: string) => request<unknown>(`/voices/${voiceId}`, { method: 'PUT', body: { title } }),
  registerWaveform: (body: { targetType: 'Page' | 'Voice'; targetId: string }) => request<unknown>('/waveforms', { method: 'POST', body }),
  revokeWaveform: (waveformId: string) => request<unknown>(`/waveforms/${waveformId}/revoke`, { method: 'POST' }),

  scan: (scanId: string, file: { uri: string; name: string; type: string }) => {
    const form = new FormData();
    form.append('scanId', scanId);
    form.append('image', file as unknown as Blob);
    return request<ScanResult>('/scans', { method: 'POST', formData: form });
  },
  startPlayback: (voiceId: string) => request<Playback>(`/voices/${voiceId}/playback`, { method: 'POST' }),
  reportProgress: (voiceId: string, body: { playSessionId: string; positionSeconds: number; completed: boolean; isSeek: boolean }) => request<void>(`/voices/${voiceId}/progress`, { method: 'POST', body }),

  getStoreProduct: (pageId: string) => request<{ pageId: string; title: string; available: boolean }>(`/store/products/${pageId}`),
  listFollowing: (query?: string, limit = 20, offset = 0) => request<PageCard[]>(`/library/following${toQuery({ query, limit, offset })}`),
  listFavorites: (query?: string, limit = 20, offset = 0) => request<PageCard[]>(`/favorites${toQuery({ query, limit, offset })}`),
  addFavorite: (pageId: string) => request<Favorite>('/favorites', { method: 'POST', body: { pageId } }),
  removeFavorite: (pageId: string) => request<void>(`/favorites/${pageId}`, { method: 'DELETE' }),
  listPlaylists: (query?: string, limit = 20, offset = 0) => request<PlaylistSummary[]>(`/playlists${toQuery({ query, limit, offset })}`),
  createPlaylist: (name: string, voiceIds: string[] = []) => request<PlaylistDetail>('/playlists', { method: 'POST', body: { name, voiceIds } }),
  getPlaylist: (playlistId: string) => request<PlaylistDetail>(`/playlists/${playlistId}`),
  renamePlaylist: (playlistId: string, name: string) => request<PlaylistDetail>(`/playlists/${playlistId}`, { method: 'PUT', body: { name } }),
  replacePlaylistVoices: (playlistId: string, voiceIds: string[]) => request<PlaylistDetail>(`/playlists/${playlistId}/voices`, { method: 'PUT', body: { voiceIds } }),
  deletePlaylist: (playlistId: string) => request<void>(`/playlists/${playlistId}`, { method: 'DELETE' }),
  listDownloads: (status?: 'Pending' | 'Completed', limit = 20, offset = 0) => request<DownloadItem[]>(`/downloads${toQuery({ status, limit, offset })}`),
  requestDownload: (voiceId: string) => request<DownloadItem>('/downloads', { method: 'POST', body: { voiceId } }),
  completeDownload: (voiceId: string) => request<DownloadItem>(`/downloads/${voiceId}/complete`, { method: 'POST' }),
};

export function expiryIsNear(): boolean {
  return !expiresAt || Date.parse(expiresAt) < Date.now() + 60_000;
}
