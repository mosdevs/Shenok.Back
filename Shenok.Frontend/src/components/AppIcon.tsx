import React from 'react';
import { Platform } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { theme } from '../theme';

export type AppIconName =
  | 'search' | 'bell' | 'sliders' | 'close' | 'arrow-left' | 'chevron-left'
  | 'plus' | 'check' | 'palette' | 'waveform' | 'theater' | 'book' | 'museum'
  | 'psychology' | 'sparkles' | 'sun' | 'flame' | 'headphones' | 'play' | 'pause'
  | 'bookmark' | 'share' | 'compass' | 'bag' | 'scan' | 'user' | 'leaf' | 'mic'
  | 'refresh' | 'info';

type AppIconProps = {
  name: AppIconName;
  size?: number;
  color?: string;
  filled?: boolean;
};

/** A shared, decorative icon; the enclosing control supplies its accessible label. */
export function AppIcon({ name, size = 22, color = theme.colors.ink, filled = false }: AppIconProps) {
  let shape: React.ReactNode;
  switch (name) {
    case 'search':
      shape = <><Circle cx="10.8" cy="10.8" r="6.8" /><Path d="m16 16 4.5 4.5" /></>;
      break;
    case 'bell':
      shape = <><Path d="M18 8a6 6 0 0 0-12 0c0 7-2.5 7-2.5 9h17C20.5 15 18 15 18 8Z" /><Path d="M10 21h4M12 2V1" /></>;
      break;
    case 'sliders':
      shape = <><Path d="M4 7h5m4 0h7M4 17h9m4 0h3" /><Circle cx="11" cy="7" r="2" /><Circle cx="15" cy="17" r="2" /><Path d="M4 12h16" /></>;
      break;
    case 'close':
      shape = <Path d="m6 6 12 12M18 6 6 18" />;
      break;
    case 'arrow-left':
      shape = <Path d="M20 12H4m7-7-7 7 7 7" />;
      break;
    case 'chevron-left':
      shape = <Path d="m15 5-7 7 7 7" />;
      break;
    case 'plus':
      shape = <Path d="M12 5v14M5 12h14" />;
      break;
    case 'check':
      shape = <Path d="m5 12 4 4L19 6" />;
      break;
    case 'palette':
      shape = <><Path d="M21 11.5C21 6.3 17 3 12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.4-3.4l-.3-.3a1.5 1.5 0 0 1 1.1-2.6H17c2.3 0 4-1.2 4-3.2Z" /><Circle cx="7.5" cy="10" r=".7" fill={color} /><Circle cx="11" cy="6.8" r=".7" fill={color} /><Circle cx="16" cy="8" r=".7" fill={color} /><Circle cx="6.8" cy="14.4" r=".7" fill={color} /></>;
      break;
    case 'waveform':
      shape = <Path d="M4 10v4m4-8v12m4-15v18m4-15v12m4-8v4" />;
      break;
    case 'theater':
      shape = <><Path d="M3 5c3 1.5 6 1.5 9 0v7a4.5 4.5 0 0 1-9 0V5ZM12 3c3 1.5 6 1.5 9 0v8a4.5 4.5 0 0 1-7.5 3.3" /><Path d="M5.5 9H6m3 0h.5M6 12.5c1 1.1 2 1.1 3 0M15 7h.5M18 7h.5M15 11c1-1 2-1 3 0" /></>;
      break;
    case 'book':
      shape = <><Path d="M12 5c-3-2-6-2.5-10-1v15c4-1.5 7-1 10 1 3-2 6-2.5 10-1V4c-4-1.5-7-1-10 1Zm0 0v15" /><Path d="M5 7.5c1.5-.3 2.5 0 4 1M15 8.5c1.5-1 2.5-1.3 4-1" /></>;
      break;
    case 'museum':
      shape = <><Path d="m3 8 9-5 9 5H3ZM5 11v7m5-7v7m4-7v7m5-7v7M3 21h18M3 18h18" /></>;
      break;
    case 'psychology':
      shape = <><Path d="M9 21v-4.5C5 15 4.2 11.8 5.3 8a7 7 0 0 1 13.6 3L21 14h-3v4h-4v3" /><Circle cx="11.6" cy="9.7" r="2.2" /><Path d="M11.6 6v1m0 5.5v1m-3.7-3.8h1m5.4 0h1M9 7.1l.8.8m3.8 3.8.8.8m0-5.4-.8.8m-3.8 3.8-.8.8" /></>;
      break;
    case 'sparkles':
      shape = <><Path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z" fill={filled ? color : 'none'} /><Path d="M20 2v4m-2-2h4M3 18v4m-2-2h4" /></>;
      break;
    case 'sun':
      shape = <><Circle cx="12" cy="12" r="4" /><Path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4" /></>;
      break;
    case 'flame':
      shape = <><Path d="M13 2c1 6-4 6-3 10 2-.2 3.2-2 3-4 3 2.5 6 4.6 6 8a7 7 0 0 1-14 0c0-4.2 3.2-5.7 3-9 1.5.7 2 1.8 2 3 2-2 2-4.5 3-8Z" fill={filled ? color : 'none'} /></>;
      break;
    case 'headphones':
      shape = <><Path d="M3 13v-1a9 9 0 0 1 18 0v1M3 13h3v8H5a2 2 0 0 1-2-2v-6Zm18 0h-3v8h1a2 2 0 0 0 2-2v-6Z" /></>;
      break;
    case 'play':
      shape = <Path d="m8 4 12 8-12 8V4Z" fill={filled ? color : 'none'} strokeLinejoin="round" />;
      break;
    case 'pause':
      shape = <><Rect x="6" y="4" width="4" height="16" rx="1" fill={filled ? color : 'none'} /><Rect x="14" y="4" width="4" height="16" rx="1" fill={filled ? color : 'none'} /></>;
      break;
    case 'bookmark':
      shape = <Path d="M6 3h12v18l-6-4-6 4V3Z" fill={filled ? color : 'none'} />;
      break;
    case 'share':
      shape = <><Circle cx="18" cy="5" r="3" /><Circle cx="6" cy="12" r="3" /><Circle cx="18" cy="19" r="3" /><Path d="m8.6 10.5 6.8-4m-6.8 7 6.8 4" /></>;
      break;
    case 'compass':
      shape = <><Circle cx="12" cy="12" r="9" /><Path d="m16.5 7.5-3 6-6 3 3-6 6-3Z" fill={filled ? color : 'none'} /></>;
      break;
    case 'bag':
      shape = <><Path d="M4 7h16l1 14H3L4 7Z" /><Path d="M8 7V6a4 4 0 0 1 8 0v1m0 4a4 4 0 0 1-8 0" /></>;
      break;
    case 'scan':
      shape = <><Path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" /><Rect x="7" y="7" width="3" height="3" rx=".3" /><Rect x="14" y="7" width="3" height="3" rx=".3" /><Rect x="7" y="14" width="3" height="3" rx=".3" /><Path d="M14 13v2h3m-3 2v1m4-5v5m-2 0h-1" /></>;
      break;
    case 'user':
      shape = <><Circle cx="12" cy="12" r="9" /><Circle cx="12" cy="9" r="3" /><Path d="M5.8 18.4a6.5 6.5 0 0 1 12.4 0" /></>;
      break;
    case 'leaf':
      shape = <><Path d="M20 3c-3 2-9-1-13 3-4.5 4.5-1.8 12.2 3.5 12.2C17 18.2 20 12.5 20 3Z" /><Path d="M4 21 15 10" /></>;
      break;
    case 'mic':
      shape = <><Rect x="9" y="2" width="6" height="12" rx="3" /><Path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8" /></>;
      break;
    case 'refresh':
      shape = <><Path d="M20 8a8.5 8.5 0 0 0-14.7-3L3 8m0-5v5h5m-4 8a8.5 8.5 0 0 0 14.7 3l2.3-3m0 5v-5h-5" /></>;
      break;
    case 'info':
      shape = <><Circle cx="12" cy="12" r="9" /><Circle cx="12" cy="7.5" r=".6" fill={color} /><Path d="M12 11v6" /></>;
      break;
  }
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" accessible={Platform.OS === 'web' ? undefined : false}>{shape}</Svg>;
}
