import React, { useState } from 'react';
import { Lock, Scissors } from 'lucide-react';
import type { AppLanguage } from '../types/pdf';

interface DocumentToolsCardProps {
  lang: AppLanguage;
  totalPages: number;
  disabled: boolean;
  onExtractRange: (spec: string) => void;
  onProtect: (password: string) => void;
}

/** Two everyday document jobs: save some pages as a new file, and lock a copy with a password. */
export const DocumentToolsCard: React.FC<DocumentToolsCardProps> = ({
  lang,
  totalPages,
  disabled,
  onExtractRange,
  onProtect,
}) => {
  const ar = lang === 'ar';
  const [range, setRange] = useState('');
  const [password, setPassword] = useState('');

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
            ? `اكتب الأرقام أو النطاقات، مثل 1-3, 5, 8- (من 1 إلى ${totalPages})`
            : `Type pages or ranges, like 1-3, 5, 8- (1 to ${totalPages})`}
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
    </div>
  );
};

export default DocumentToolsCard;
