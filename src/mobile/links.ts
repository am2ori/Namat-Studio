/** The only addresses the phone and tablet apps lead to: the pages made for them, in `site/app/`. */
import type { AppLanguage } from '../types/pdf';

const SITE = 'https://namat.umarali.cc';
const page = (lang: AppLanguage, name: 'privacy' | 'support') =>
  `${SITE}/${lang === 'en' ? 'en/' : ''}app/${name}/`;

export const privacyUrl = (lang: AppLanguage): string => page(lang, 'privacy');
export const supportUrl = (lang: AppLanguage): string => page(lang, 'support');
