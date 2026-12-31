/** The only addresses the phone and tablet apps lead to: the product's own pages. */
import type { AppLanguage } from '../types/pdf';

const SITE = 'https://namat.umarali.cc';
const page = (lang: AppLanguage, name: 'privacy' | 'support') =>
  `${SITE}/${lang === 'en' ? 'en/' : ''}${name}/`;

export const privacyUrl = (lang: AppLanguage): string => page(lang, 'privacy');
export const supportUrl = (lang: AppLanguage): string => page(lang, 'support');
