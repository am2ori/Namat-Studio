import { useRef, useState } from 'react';
import { Check, Edit3 } from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import type { AppLanguage } from '../types/pdf';

const TEXT = {
  ar: {
    title: 'كتابة وتعديل النص',
    close: 'إغلاق',
    placeholder: 'اكتب النص هنا بالعربية أو الإنجليزية...',
    save: 'حفظ النص على الورقة',
  },
  en: {
    title: 'Write & Edit Text',
    close: 'Close',
    placeholder: 'Type your text here...',
    save: 'Save Text on Page',
  },
};

interface TextEditDialogProps {
  initialText: string;
  onSave: (text: string) => void;
  onClose: () => void;
  lang: AppLanguage;
}

/** A large box for the text of a text or note on the page, easier to type in than the box on the page itself. */
export function TextEditDialog({ initialText, onSave, onClose, lang }: TextEditDialogProps) {
  const tx = TEXT[lang];
  const [value, setValue] = useState(initialText);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, true, onClose);

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="text-edit-title"
        className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4 border border-slate-200 dark:border-slate-700 animate-in zoom-in-95 duration-150"
      >
        <div className="flex items-center justify-between">
          <h3
            id="text-edit-title"
            className="font-extrabold text-base text-slate-900 dark:text-white flex items-center gap-2"
          >
            <Edit3 className="w-4 h-4 text-blue-600" />
            {tx.title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-700"
          >
            {tx.close}
          </button>
        </div>
        <textarea
          autoFocus
          rows={4}
          dir="auto"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={tx.placeholder}
          className="w-full p-3.5 rounded-xl border-2 border-blue-500 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white font-bold text-base focus:outline-none"
        />
        <button
          type="button"
          onClick={() => onSave(value)}
          className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm flex items-center justify-center gap-1.5 shadow-md"
        >
          <Check className="w-4 h-4" />
          {tx.save}
        </button>
      </div>
    </div>
  );
}
