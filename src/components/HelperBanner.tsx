import { AppLanguage } from '../types/pdf';

interface HelperBannerProps {
  lang: AppLanguage;
  /** What to do with the selected tool, e.g. "click on the page to place text". */
  text: string;
  onCancel: () => void;
}

/** Blue strip that explains the selected tool and lets the user back out of it. */
export function HelperBanner({ lang, text, onCancel }: HelperBannerProps) {
  return (
    <div className="bg-blue-600 text-white px-3 py-1 text-xs font-bold flex items-center justify-center gap-2 z-20 shadow-sm shrink-0">
      <span className="truncate">💡 {text}</span>
      <button
        type="button"
        onClick={onCancel}
        className="px-2 py-0.5 rounded-lg bg-white/20 hover:bg-white/30 text-[11px] font-extrabold transition shrink-0"
      >
        {lang === 'ar' ? 'إلغاء' : 'Cancel'}
      </button>
    </div>
  );
}
