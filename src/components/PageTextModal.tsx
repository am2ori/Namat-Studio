import React, { useRef, useState } from 'react';
import { X, Copy, Check, FileText } from 'lucide-react';
import type { AppLanguage } from '../types/pdf';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { copyText } from '../services/clipboard';
import { countedPages } from '../services/countedWords';
import { showToast } from '../state/uiStore';

interface PageTextModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentPage: number;
  totalPages: number;
  currentPageText: string;
  allPagesTextMap: Map<number, string>;
  lang: AppLanguage;
}

const TEXT = {
  ar: {
    title: 'استخراج ونسخ النصوص من الملف',
    subtitle: 'حدد أي جزء من النص لنسخه أو انسخ الصفحة بالكامل بضغطة زر',
    close: 'إغلاق',
    pageMarker: (i: number) => `--- [ صفحة ${i} ] ---`,
    currentPageText: (n: number) => `نص الصفحة الحالية (${n})`,
    fullDocText: (n: number) => `نص المستند بالكامل (${countedPages(n, 'ar')})`,
    copied: 'تم النسخ بنجاح ✓',
    copyAll: 'نسخ النص بالكامل',
    copyFailed: 'تعذر نسخ النص',
    noText:
      'لا يوجد نص قابل للاستخراج في هذه الصفحة (قد تكون الصفحة عبارة عن صورة ممسوحة ضوئياً Scanned Image).',
  },
  en: {
    title: 'Extract & Copy Text from the File',
    subtitle: 'Select any part of the text to copy it, or copy the whole page with one click',
    close: 'Close',
    pageMarker: (i: number) => `--- [ Page ${i} ] ---`,
    currentPageText: (n: number) => `Current page text (${n})`,
    fullDocText: (n: number) => `Full document text (${countedPages(n, 'en')})`,
    copied: 'Copied successfully ✓',
    copyAll: 'Copy all text',
    copyFailed: 'Could not copy the text',
    noText: 'No extractable text on this page (the page may be a scanned image).',
  },
};

export const PageTextModal: React.FC<PageTextModalProps> = ({
  isOpen,
  onClose,
  currentPage,
  totalPages,
  currentPageText,
  allPagesTextMap,
  lang,
}) => {
  const tx = TEXT[lang];
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, isOpen, onClose);
  const [scope, setScope] = useState<'page' | 'all'>('page');
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const getFullDocumentText = () => {
    const chunks: string[] = [];
    for (let i = 1; i <= totalPages; i++) {
      const txt = allPagesTextMap.get(i) || '';
      if (txt.trim()) {
        chunks.push(`${tx.pageMarker(i)}\n${txt}`);
      }
    }
    return chunks.join('\n\n');
  };

  const displayedText = scope === 'page' ? currentPageText : getFullDocumentText();

  const handleCopy = async () => {
    if (!displayedText.trim()) return;
    if (!(await copyText(displayedText))) {
      showToast(tx.copyFailed, 'problem');
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 sm:p-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pagetext-modal-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden border border-slate-200 dark:border-slate-700 animate-in fade-in zoom-in-95 duration-150 focus:outline-none"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-slate-50 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="pagetext-modal-title"
                className="font-extrabold text-base text-slate-900 dark:text-white"
              >
                {tx.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">{tx.subtitle}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            title={tx.close}
            aria-label={tx.close}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-700 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3 flex-1 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl">
              <button
                type="button"
                aria-pressed={scope === 'page'}
                onClick={() => setScope('page')}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition ${
                  scope === 'page'
                    ? 'bg-white dark:bg-slate-800 text-blue-600 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tx.currentPageText(currentPage)}
              </button>
              <button
                type="button"
                aria-pressed={scope === 'all'}
                onClick={() => setScope('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition ${
                  scope === 'all'
                    ? 'bg-white dark:bg-slate-800 text-blue-600 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tx.fullDocText(totalPages)}
              </button>
            </div>

            <button
              type="button"
              disabled={!displayedText.trim()}
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-extrabold shadow-sm transition"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? tx.copied : tx.copyAll}</span>
            </button>
          </div>

          <textarea
            readOnly
            dir="auto"
            aria-label={tx.title}
            value={displayedText.trim() ? displayedText : tx.noText}
            className="flex-1 w-full min-h-[260px] p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-sm font-medium leading-relaxed resize-none focus:outline-none select-text"
          />
        </div>
      </div>
    </div>
  );
};

export default PageTextModal;
