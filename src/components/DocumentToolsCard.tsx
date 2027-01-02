import React, { useState } from 'react';
import { Lock, Scissors, Shrink } from 'lucide-react';
import type { AppLanguage } from '../types/pdf';
import { type CompressionLevel, type CompressionSummary } from '../services/compressPdf';
import { formatFileSize, percentSaved } from '../services/fileSize';

interface DocumentToolsCardProps {
  lang: AppLanguage;
  totalPages: number;
  disabled: boolean;
  onExtractRange: (spec: string) => void;
  onProtect: (password: string) => void;
  onCompress: (
    level: CompressionLevel,
    onProgress?: (done: number, total: number) => void
  ) => Promise<CompressionSummary | null>;
}

/** Everyday document jobs: save some pages as a new file, lock a copy with a password, make the file lighter. */
export const DocumentToolsCard: React.FC<DocumentToolsCardProps> = ({
  lang,
  totalPages,
  disabled,
  onExtractRange,
  onProtect,
  onCompress,
}) => {
  const ar = lang === 'ar';
  const [range, setRange] = useState('');
  const [password, setPassword] = useState('');
  const [level, setLevel] = useState<CompressionLevel>('balanced');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<CompressionSummary | null>(null);

  const runCompress = async () => {
    setOutcome(null);
    setProgress({ done: 0, total: 0 });
    try {
      setOutcome(await onCompress(level, (done, total) => setProgress({ done, total })));
    } finally {
      setProgress(null);
    }
  };

  const levels: { id: CompressionLevel; label: string; hint: string }[] = [
    {
      id: 'high',
      label: ar ? 'جودة عالية' : 'High quality',
      hint: ar ? 'أقل تغيير في الصور' : 'Least change to pictures',
    },
    {
      id: 'balanced',
      label: ar ? 'متوازن' : 'Balanced',
      hint: ar ? 'موصى به' : 'Recommended',
    },
    {
      id: 'small',
      label: ar ? 'أخف حجم' : 'Smallest',
      hint: ar ? 'للإرسال بالبريد' : 'For sending by email',
    },
  ];

  const field =
    'w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white';
  const action =
    'w-full sm:w-auto px-4 py-2 rounded-xl bg-[#E11D48] hover:bg-[#BE123C] text-white font-bold text-sm disabled:opacity-50 transition';

  return (
    <div
      data-testid="document-tools-card"
      className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5"
    >
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          onExtractRange(range);
        }}
      >
        <div className="flex items-center gap-2 font-extrabold text-base text-slate-900 dark:text-white">
          <Scissors className="w-4 h-4 text-rose-600" />
          {ar ? 'استخراج صفحات في ملف جديد' : 'Extract pages into a new file'}
        </div>
        <p className="text-xs text-slate-500">
          {ar
            ? `اكتب الأرقام أو النطاقات بالترتيب المطلوب، مثل 5, 1-3, 8- (من 1 إلى ${totalPages})`
            : `Type pages or ranges in the order you want, like 5, 1-3, 8- (1 to ${totalPages})`}
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            dir="ltr"
            value={range}
            onChange={(e) => setRange(e.target.value)}
            placeholder="1-3, 5"
            aria-label={ar ? 'نطاق الصفحات' : 'Page range'}
            className={field}
          />
          <button type="submit" disabled={disabled || !range.trim()} className={action}>
            {ar ? 'استخراج' : 'Extract'}
          </button>
        </div>
      </form>

      <form
        className="space-y-2 pt-4 border-t border-slate-200 dark:border-slate-800"
        onSubmit={(e) => {
          e.preventDefault();
          onProtect(password);
        }}
      >
        <div className="flex items-center gap-2 font-extrabold text-base text-slate-900 dark:text-white">
          <Lock className="w-4 h-4 text-rose-600" />
          {ar ? 'حفظ نسخة محمية بكلمة سر' : 'Save a password-protected copy'}
        </div>
        <p className="text-xs text-slate-500">
          {ar
            ? 'تشفير AES-256 على جهازك. لا نرسل ولا نحفظ كلمة السر، وإذا نسيتها لا يمكن استرجاعها.'
            : 'AES-256 encryption on your device. We never send or store the password; if you forget it, it cannot be recovered.'}
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="password"
            autoComplete="new-password"
            dir="ltr"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={ar ? 'كلمة السر' : 'Password'}
            aria-label={ar ? 'كلمة السر' : 'Password'}
            className={field}
          />
          <button type="submit" disabled={disabled || password.length < 4} className={action}>
            {ar ? 'حفظ محمي' : 'Save protected'}
          </button>
        </div>
      </form>

      <form
        className="space-y-2 pt-4 border-t border-slate-200 dark:border-slate-800"
        onSubmit={(e) => {
          e.preventDefault();
          void runCompress();
        }}
      >
        <div className="flex items-center gap-2 font-extrabold text-base text-slate-900 dark:text-white">
          <Shrink className="w-4 h-4 text-rose-600" />
          {ar ? 'ضغط الملف (تصغير الصور)' : 'Compress file (shrink pictures)'}
        </div>
        <p className="text-xs text-slate-500">
          {ar
            ? 'يصغّر الصور الكبيرة ويحفظ نسخة أخف، والنصوص والرسوم لا تتأثر. تُدمج تعديلاتك في النسخة. كل شيء على جهازك.'
            : 'Shrinks large pictures and saves a lighter copy; text and drawings are not touched. Your edits are merged into the copy. Everything stays on your device.'}
        </p>
        <fieldset className="grid grid-cols-3 gap-2" disabled={disabled}>
          <legend className="sr-only">{ar ? 'مستوى الضغط' : 'Compression level'}</legend>
          {levels.map((item) => (
            <label
              key={item.id}
              className={`cursor-pointer rounded-xl border px-2 py-2 text-center transition ${
                level === item.id
                  ? 'border-[#E11D48] bg-rose-50 dark:bg-rose-950/40'
                  : 'border-slate-300 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-white/5'
              }`}
            >
              <input
                type="radio"
                name="compression-level"
                value={item.id}
                checked={level === item.id}
                onChange={() => setLevel(item.id)}
                className="sr-only"
              />
              <span className="block text-sm font-extrabold text-slate-900 dark:text-white">
                {item.label}
              </span>
              <span className="block text-[11px] text-slate-500">{item.hint}</span>
            </label>
          ))}
        </fieldset>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <button type="submit" disabled={disabled || progress !== null} className={action}>
            {ar ? 'ضغط وحفظ' : 'Compress and save'}
          </button>
          <p role="status" aria-live="polite" data-testid="compress-status" className="text-xs font-bold">
            {progress !== null ? (
              <span className="text-slate-500">
                {progress.total > 0
                  ? ar
                    ? `جارٍ تصغير الصور… ${progress.done} من ${progress.total}`
                    : `Shrinking pictures… ${progress.done} of ${progress.total}`
                  : ar
                    ? 'جارٍ التحضير…'
                    : 'Preparing…'}
              </span>
            ) : outcome ? (
              outcome.saved ? (
                <span className="text-emerald-700 dark:text-emerald-400">
                  {ar
                    ? `من ${formatFileSize(outcome.before)} إلى ${formatFileSize(outcome.after)} (أخف بنسبة ${percentSaved(outcome.before, outcome.after)}%)`
                    : `${formatFileSize(outcome.before)} → ${formatFileSize(outcome.after)} (${percentSaved(outcome.before, outcome.after)}% lighter)`}
                </span>
              ) : outcome.imagesShrunk === 0 || percentSaved(outcome.before, outcome.after) < 3 ? (
                <span className="text-slate-500">
                  {ar
                    ? `لا توجد صور كبيرة يمكن تصغيرها، الملف خفيف أصلاً (${formatFileSize(outcome.before)})`
                    : `No large pictures to shrink: the file is already light (${formatFileSize(outcome.before)})`}
                </span>
              ) : null
            ) : null}
          </p>
        </div>
      </form>
    </div>
  );
};

export default DocumentToolsCard;
