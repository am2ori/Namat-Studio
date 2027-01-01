import { plainDataUrl } from './cleanPicture';
import { generateStampDataUrl } from './pdfEngine';
import type { AppLanguage } from '../types/pdf';

/** The title and subtitle of the stamps drawn here, by their picture: a mark made of one keeps its words. */
const written = new Map<string, string>();
/** The person's own stamp is drawn anew with each letter typed: only the last one is remembered. */
let ownStamp = '';

export const stampWords = (dataUrl: string): string | undefined => written.get(dataUrl);

/** As they are searched: the stretching and the vowel signs are for the eye. */
const plainWords = (words: string) => words.replace(/\u0640|[\u064B-\u0652]/g, '');

function plainStamp(options: Parameters<typeof generateStampDataUrl>[0]): string {
  const picture = plainDataUrl(generateStampDataUrl(options));
  written.set(picture, plainWords([options.titleAr, options.subtitleText].filter(Boolean).join('\n')));
  return picture;
}

/** The ready-made stamps, and how they and the person's own are drawn: the same in every interface. */
export const STAMP_PRESETS = [
  {
    id: 'approved',
    titleAr: 'مُـعـتـمَـد ✓',
    titleEn: 'APPROVED ✓',
    color: '#15803d',
    bgColor: 'rgba(220, 252, 231, 0.92)',
    borderColor: '#16a34a',
  },
  {
    id: 'confidential',
    titleAr: 'سِـرِّي للـغـايـة',
    titleEn: 'CONFIDENTIAL',
    color: '#b91c1c',
    bgColor: 'rgba(254, 226, 226, 0.92)',
    borderColor: '#dc2626',
  },
  {
    id: 'reviewed',
    titleAr: 'تـمّـت الـمـراجـعـة',
    titleEn: 'REVIEWED',
    color: '#1d4ed8',
    bgColor: 'rgba(219, 234, 254, 0.92)',
    borderColor: '#2563eb',
  },
  {
    id: 'urgent',
    titleAr: 'عــاجِــل جــداً',
    titleEn: 'URGENT',
    color: '#c2410c',
    bgColor: 'rgba(255, 237, 213, 0.92)',
    borderColor: '#ea580c',
  },
  {
    id: 'paid',
    titleAr: 'مَـدفـوع بالكـامـل',
    titleEn: 'PAID IN FULL',
    color: '#0f766e',
    bgColor: 'rgba(204, 251, 241, 0.92)',
    borderColor: '#0d9488',
  },
  {
    id: 'draft',
    titleAr: 'مُـسـوَّدة أولـيـة',
    titleEn: 'DRAFT COPY',
    color: '#475569',
    bgColor: 'rgba(241, 245, 249, 0.92)',
    borderColor: '#64748b',
  },
];

export type StampPreset = (typeof STAMP_PRESETS)[number];

/** An Arabic stamp says it in English below, for those who do not read Arabic. An English one has it above already. */
export const secondLineOf = (preset: StampPreset, lang: AppLanguage): string =>
  lang === 'ar' ? preset.titleEn.replace(' ✓', '') : '';

/** The digits of a stamp's date follow the language of the interface, as the date put on a page does. */
const localeOf = (lang: AppLanguage) => (lang === 'ar' ? 'ar-SA' : 'en-US');

export const presetStampDataUrl = (preset: StampPreset, lang: AppLanguage, includeDate: boolean): string =>
  plainStamp({
    titleAr: lang === 'ar' ? preset.titleAr : preset.titleEn,
    subtitleText: secondLineOf(preset, lang),
    color: preset.color,
    bgColor: preset.bgColor,
    borderColor: preset.borderColor,
    includeDate,
    locale: localeOf(lang),
  });

/** Null when there is nothing to write on it. */
export function customStampDataUrl(
  title: string,
  subtitle: string,
  includeDate: boolean,
  lang: AppLanguage
): string | null {
  if (!title.trim()) return null;
  written.delete(ownStamp);
  ownStamp = plainStamp({
    titleAr: title.trim(),
    subtitleText: subtitle.trim(),
    color: '#1e40af',
    bgColor: 'rgba(239, 246, 255, 0.94)',
    borderColor: '#2563eb',
    includeDate,
    locale: localeOf(lang),
  });
  return ownStamp;
}
