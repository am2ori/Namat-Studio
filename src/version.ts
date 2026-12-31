// ============================================================================
// Namat Studio (ستوديو نمط) — Version & Copyright information
// Single source of truth for the version number is package.json ("version").
// It is injected at build time by vite.config.ts and also stamped into desktop builds.
// ============================================================================

export const APP_NAME = 'Namat Studio';
export const APP_NAME_AR = 'ستوديو نمط';
export const APP_NAME_EN = 'Namat Studio';
export const APP_PRODUCT_AR = 'نمط PDF';
export const APP_PRODUCT_EN = 'Namat PDF';
export const getAppName = (lang: 'ar' | 'en'): string => (lang === 'ar' ? APP_NAME_AR : APP_NAME_EN);
export const APP_VERSION: string = __APP_VERSION__;
export const BUILD_DATE: string = __BUILD_DATE__;

// Who is named in the phone and tablet apps is not decided yet, so none of this is part of their build.
export const APP_AUTHOR = __MOBILE__ ? '' : 'Umar Ali';
export const APP_WEBSITE = __MOBILE__ ? '' : 'https://umarali.cc';
export const APP_WEBSITE_LABEL = __MOBILE__ ? '' : 'umarali.cc';
/** What a document without an author of its own is given. */
export const DOCUMENT_AUTHOR = __MOBILE__ ? '' : `${APP_AUTHOR} (${APP_WEBSITE_LABEL})`;
export const COPYRIGHT_YEAR = new Date(BUILD_DATE).getFullYear() || 2026;
export const COPYRIGHT_TEXT = `© ${COPYRIGHT_YEAR} ${APP_AUTHOR} — ${APP_WEBSITE_LABEL}`;
