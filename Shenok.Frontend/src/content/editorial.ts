import type { ImageSourcePropType } from 'react-native';
import type { AppIconName } from '../components/AppIcon';

export type CategoryId = 'art' | 'music' | 'cinema' | 'literature' | 'history' | 'philosophy';
export type HomeCategory = { id: string; title: string; detail: string; icon: AppIconName; color: string; tint: string };
export type EditorialItem = {
  id: string; title: string; subtitle: string; category: CategoryId;
  image: ImageSourcePropType; description: string;
};

export const homeCategories: readonly HomeCategory[] = [
  { id: 'art', title: 'تصویرگری و هنر', detail: 'نقاشی، گرافیک، موزه', icon: 'palette', color: '#B42901', tint: '#FFF0EB' },
  { id: 'music', title: 'موسیقی و آوا', detail: 'مقامی، سنتی، تجربی', icon: 'waveform', color: '#366572', tint: '#B8E7F7' },
  { id: 'cinema', title: 'سینما و تئاتر', detail: 'فیلم‌نامه، نقد، پشت صحنه', icon: 'theater', color: '#1D4E5B', tint: '#D8EDF0' },
  { id: 'literature', title: 'ادبیات و روایت', detail: 'شعر، داستان کوتاه، اساطیر', icon: 'book', color: '#FF5E36', tint: '#FFE7DF' },
  { id: 'history', title: 'تاریخ و تمدن', detail: 'آثار باستانی، کهن‌الگوها', icon: 'museum', color: '#5B5F5D', tint: '#EAE7E7' },
  { id: 'philosophy', title: 'فلسفه و حکمت', detail: 'اندیشه، مکاتب فکری، تأمل', icon: 'psychology', color: '#434846', tint: '#DFE3E0' },
];

// Editorial previews imported from the user's Stitch project. These are not
// published API Pages, playable episodes, ratings, or personalized suggestions.
export const editorialItems: readonly EditorialItem[] = [
  { id: 'gallery', title: 'نگارخانه خیال: نقاشی‌های ماندگار', subtitle: 'سفری میان رنگ، خیال و روایت', category: 'art', image: require('../../assets/stitch/hero-gallery.jpg'), description: 'گاهی یک تصویر، هزار روایت شنیدنی دارد. در این ویترین، دنیای تصویرگری و نقاشی را از دریچه‌ای تازه تماشا کنید.' },
  { id: 'color', title: 'هزارتوی فرم و رنگ', subtitle: 'نقاشی، تصویرگری و جهان رنگ‌ها', category: 'art', image: require('../../assets/stitch/latest-art.jpg'), description: 'از خط‌های ساده تا نقش‌های خیال‌انگیز؛ نگاهی به زبان تصویر و قصه‌هایی که رنگ‌ها برای ما تعریف می‌کنند.' },
  { id: 'myth', title: 'راویان شاهنامه', subtitle: 'بازخوانی جهان داستان و اسطوره', category: 'literature', image: require('../../assets/stitch/latest-myth.jpg'), description: 'راهی به جهان اسطوره‌های ایرانی، روایت‌های کهن و شخصیت‌هایی که هنوز در حافظه جمعی ما زنده‌اند.' },
  { id: 'sound', title: 'طنین سکوت', subtitle: 'کاوش در منظره‌های صوتی', category: 'music', image: require('../../assets/stitch/latest-sound.jpg'), description: 'صدای شهر، سکوت طبیعت و موسیقیِ پنهان در لحظه‌های روزمره؛ دعوتی برای دقیق‌تر شنیدن.' },
  { id: 'architecture', title: 'مکالمه با سنگ', subtitle: 'معماری خانه‌های کویری', category: 'history', image: require('../../assets/stitch/latest-architecture.jpg'), description: 'نور و سایه بر دیوارهای کاهگلی؛ تماشای معماری بومی و داستان خانه‌هایی که با باد و آفتاب ساخته شده‌اند.' },
  { id: 'calligraphy', title: 'رد پای قلم', subtitle: 'خوشنویسی مدرن و روایت حروف', category: 'art', image: require('../../assets/stitch/publisher-calligraphy.jpg'), description: 'وقتی حروف از صفحه بیرون می‌آیند و به تصویر تبدیل می‌شوند؛ دیداری با هنر خط و فرم‌های معاصر آن.' },
  { id: 'photography', title: 'روایت‌های نقره‌فام', subtitle: 'تاریخ عکاسی و ثبت خاطره‌ها', category: 'cinema', image: require('../../assets/stitch/publisher-photography.jpg'), description: 'از تاریکخانه تا قاب تصویر؛ تأملی در ثبت لحظه‌ها و نسبت میان دیدن، خاطره و روایت.' },
  { id: 'reflection', title: 'سکوت و ساز در تاریکی', subtitle: 'تأملی در شنیدن و اندیشیدن', category: 'philosophy', image: require('../../assets/stitch/publisher-music.jpg'), description: 'یک مکث کوتاه در شتاب روزمره؛ فرصتی برای اندیشیدن به تجربه شنیدن و معنای سکوت.' },
];

export function persianNumber(value: number | string): string {
  return String(value).replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
}
