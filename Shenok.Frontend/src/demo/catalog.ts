import type { ImageSourcePropType } from 'react-native';

export type DemoEpisode = {
  id: string;
  title: string;
  description: string;
  duration: number;
  audioSource: number;
};

export type DemoPage = {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  creator: string;
  description: string;
  cover: ImageSourcePropType;
  episodes: readonly DemoEpisode[];
};

// Demo content is bundled for local UI testing, never a fallback for API data.
// Release builds require an explicit opt-in; local development shows it by default.
export const DEMO_CONTENT_ENABLED = process.env.EXPO_PUBLIC_ENABLE_DEMO_CONTENT === 'true'
  || (__DEV__ && process.env.EXPO_PUBLIC_ENABLE_DEMO_CONTENT !== 'false');

export const demoPages: readonly DemoPage[] = [
  {
    id: 'demo-quiet-beginning',
    title: 'آغاز آرام',
    subtitle: 'یک مکث کوتاه در میان شلوغی روز',
    category: 'آرامش و تمرکز',
    creator: 'استودیو نمونه شنوک',
    description: 'مجموعه‌ای کوتاه از نغمه‌های آرام و صداهای مینیمال برای یک شروع آهسته. این صفحهٔ نمونه دو قطعهٔ بی‌کلام دارد؛ هدف آن تجربهٔ پخش، مکث، تغییر سرعت و جابه‌جایی در صداست.',
    cover: require('../../assets/demo/quiet-beginning.png'),
    episodes: [
      { id: 'demo-quiet-beginning-1', title: 'نور پشت پنجره', description: 'آکوردهای نرم و کشیده با بافتی سبک؛ یک شروع آرام و بی‌کلام.', duration: 30, audioSource: require('../../assets/demo/quiet-beginning.mp3') },
      { id: 'demo-quiet-beginning-2', title: 'فاصلهٔ دو نفس', description: 'بافت صوتی آرام با فراز و فرود آهسته برای آزمایش تکرار و کنترل سرعت.', duration: 24, audioSource: require('../../assets/demo/slow-breath.mp3') },
    ],
  },
  {
    id: 'demo-city-after-rain',
    title: 'شهر بعد از باران',
    subtitle: 'قدم‌زدن در کوچه‌های خیس و روشن',
    category: 'صداهای محیط',
    creator: 'استودیو نمونه شنوک',
    description: 'یک سفر صوتی خیالی در شهر، از قطره‌های باران تا صدای دور یک ایستگاه. صداها به‌صورت مصنوعی برای این نسخه ساخته شده‌اند و ضبط میدانی یا روایت گفتاری نیستند.',
    cover: require('../../assets/demo/city-after-rain.png'),
    episodes: [
      { id: 'demo-city-after-rain-1', title: 'باران روی سنگفرش', description: 'قطره‌های پراکنده، باران ملایم و زمزمه‌ای دور در پس‌زمینه.', duration: 32, audioSource: require('../../assets/demo/city-after-rain.mp3') },
      { id: 'demo-city-after-rain-2', title: 'ایستگاه عصر', description: 'بافت صوتی شهری با حرکت آهسته و زمزمه‌ای دور؛ یک نمونهٔ کوتاه محیطی.', duration: 26, audioSource: require('../../assets/demo/evening-platform.mp3') },
    ],
  },
  {
    id: 'demo-garden-notes',
    title: 'یادداشت‌های باغ',
    subtitle: 'چند لحظه کنار برگ‌ها و نسیم',
    category: 'طبیعت و استراحت',
    creator: 'استودیو نمونه شنوک',
    description: 'چند لحظه خیال‌پردازی در یک باغ کوچک؛ خش‌خش نرم برگ‌ها و آواهای کوتاه پرنده‌مانند. هر دو قطعهٔ این صفحه با ترکیب صدا تولید شده‌اند و برای تست تجربهٔ شنیدن در برنامه هستند.',
    cover: require('../../assets/demo/garden-notes.png'),
    episodes: [
      { id: 'demo-garden-notes-1', title: 'نسیم لابه‌لای برگ‌ها', description: 'نسیمی نرم با آواهای کوتاه و روشن، مناسب آزمایش هدفون و بلندگو.', duration: 28, audioSource: require('../../assets/demo/garden-notes.mp3') },
      { id: 'demo-garden-notes-2', title: 'صبح زیر سایه‌بان', description: 'ترکیبی سبک از صدای برگ و آوازهای مصنوعی پرنده‌مانند.', duration: 22, audioSource: require('../../assets/demo/morning-canopy.mp3') },
    ],
  },
];

export function findDemoPage(id: string): DemoPage | undefined {
  return DEMO_CONTENT_ENABLED ? demoPages.find((page) => page.id === id) : undefined;
}
