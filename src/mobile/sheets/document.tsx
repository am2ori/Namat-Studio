/** Sheets that change the document or write a file of it. */
import { useState } from 'react';
import { Download, FileCheck, FileImage, Printer, Save } from 'lucide-react';
import type { PageNumberSettings } from '../../types/pdf';
import { type CompressionLevel, type CompressionSummary } from '../../services/compressPdf';
import { formatFileSize, percentSaved } from '../../services/fileSize';
import { formatAtFirst, pageNumberText } from '../../services/pageNumberText';
import { useUiStore } from '../../state/uiStore';
import { closeAllSheets } from '../mobileStore';
import { Choices, FIELD, PRIMARY, Row, Sheet, Toggle } from '../ui';
import { useStrings } from '../strings';
import type { SheetContext } from './context';

const useWords = () => {
  const lang = useUiStore((s) => s.lang);
  return (arabic: string, english: string) => (lang === 'ar' ? arabic : english);
};

const WATERMARK_WORDS = {
  ar: ['نسخة أصلية', 'سري للغاية', 'مسودة للمراجعة', 'نموذج غير قابل للتداول'],
  en: ['ORIGINAL COPY', 'CONFIDENTIAL', 'DRAFT FOR REVIEW', 'DO NOT DISTRIBUTE'],
};

export function WatermarkSheet({ session }: SheetContext) {
  const t = useStrings();
  const w = useWords();
  const lang = useUiStore((s) => s.lang);
  const { watermark, setWatermark } = session;
  return (
    <Sheet name="watermark" title={t.watermark}>
      <Toggle
        label={t.watermark}
        checked={watermark.enabled}
        onChange={(enabled) => setWatermark({ ...watermark, enabled })}
      />
      <label className="flex flex-col gap-[4px] font-bold">
        {w('نص العلامة', 'Watermark text')}
        <input
          className={FIELD}
          dir="auto"
          value={watermark.text}
          onChange={(e) => setWatermark({ ...watermark, text: e.target.value, enabled: true })}
        />
      </label>
      <div className="flex flex-wrap gap-[8px]">
        {WATERMARK_WORDS[lang].map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => setWatermark({ ...watermark, text: preset, enabled: true })}
            className="min-h-[48px] rounded-xl border border-stone-300 dark:border-white/20 px-[12px] font-bold"
          >
            {preset}
          </button>
        ))}
      </div>
      <label className="flex flex-col font-bold">
        {w('الشفافية', 'Opacity')} {Math.round(watermark.opacity * 100)}%
        <input
          type="range"
          className="w-full h-[48px] accent-rose-600"
          min="0.08"
          max="0.5"
          step="0.02"
          value={watermark.opacity}
          onChange={(e) => setWatermark({ ...watermark, opacity: Number(e.target.value), enabled: true })}
        />
      </label>
      <label className="flex flex-col font-bold">
        {w('حجم الخط', 'Font size')} {watermark.fontSize}
        <input
          type="range"
          className="w-full h-[48px] accent-rose-600"
          min="28"
          max="80"
          step="4"
          value={watermark.fontSize}
          onChange={(e) => setWatermark({ ...watermark, fontSize: Number(e.target.value), enabled: true })}
        />
      </label>
      <Toggle
        label={w('مائلة', 'Diagonal')}
        checked={watermark.diagonal}
        onChange={(diagonal) => setWatermark({ ...watermark, diagonal })}
      />
    </Sheet>
  );
}

export function NumbersSheet({ session }: SheetContext) {
  const t = useStrings();
  const w = useWords();
  const { pageNumbers, setPageNumbers } = session;
  const lang = useUiStore((s) => s.lang);
  const format = pageNumbers.enabled ? pageNumbers.format : formatAtFirst(pageNumbers.format, lang);
  const change = (patch: Partial<PageNumberSettings>) =>
    setPageNumbers({ ...pageNumbers, format, enabled: true, ...patch });
  return (
    <Sheet name="numbers" title={t.numbers}>
      <Toggle label={t.numbers} checked={pageNumbers.enabled} onChange={(enabled) => change({ enabled })} />
      <Choices
        label={w('الصيغة', 'Format')}
        value={format}
        onChange={(chosen) => change({ format: chosen })}
        options={[
          { id: 'arabic', label: pageNumberText('arabic', 1, 5) },
          { id: 'english', label: pageNumberText('english', 1, 5) },
          { id: 'numeric', label: pageNumberText('numeric', 1, 5) },
        ]}
      />
      <Choices
        label={w('المكان', 'Position')}
        value={pageNumbers.position}
        onChange={(position) => change({ position })}
        options={[
          { id: 'bottom-center', label: w('أسفل الوسط', 'Bottom centre') },
          { id: 'bottom-right', label: w('أسفل اليمين', 'Bottom right') },
          { id: 'bottom-left', label: w('أسفل اليسار', 'Bottom left') },
          { id: 'top-center', label: w('أعلى الوسط', 'Top centre') },
        ]}
      />
    </Sheet>
  );
}

export function DetailsSheet({ session }: SheetContext) {
  const t = useStrings();
  const w = useWords();
  const { metadata, setMetadata } = session;
  const fields = [
    ['title', w('العنوان', 'Title')],
    ['author', w('المؤلف', 'Author')],
    ['subject', w('الموضوع', 'Subject')],
    ['keywords', w('كلمات مفتاحية', 'Keywords')],
  ] as const;
  return (
    <Sheet name="details" title={t.details}>
      {fields.map(([key, label]) => (
        <label key={key} className="flex flex-col gap-[4px] font-bold">
          {label}
          <input
            className={FIELD}
            dir="auto"
            value={metadata[key]}
            onChange={(e) => setMetadata({ ...metadata, [key]: e.target.value })}
          />
        </label>
      ))}
      <p className="text-sm text-stone-600 dark:text-stone-400">
        {w('تُكتب هذه داخل الملف عند حفظه.', 'These are written into the file when it is saved.')}
      </p>
    </Sheet>
  );
}

export function CompressSheet({ saveOps }: SheetContext) {
  const t = useStrings();
  const w = useWords();
  const [level, setLevel] = useState<CompressionLevel>('balanced');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<CompressionSummary | null>(null);
  const run = async () => {
    setOutcome(null);
    setProgress({ done: 0, total: 0 });
    try {
      setOutcome(
        await saveOps.handleExportCompressedPdf(level, (done, total) => setProgress({ done, total }))
      );
    } finally {
      setProgress(null);
    }
  };
  return (
    <Sheet name="compress" title={t.compress}>
      <p>
        {w(
          'تُصغَّر الصور الكبيرة وتُحفظ نسخة أخف. النصوص والرسوم لا تتأثر.',
          'Large pictures are shrunk and a lighter copy is saved. Text and drawings are not touched.'
        )}
      </p>
      <Choices
        label={w('الجودة', 'Quality')}
        value={level}
        onChange={setLevel}
        options={[
          { id: 'high', label: w('جودة عالية', 'High quality') },
          { id: 'balanced', label: w('متوازن', 'Balanced') },
          { id: 'small', label: w('أخف حجم', 'Smallest') },
        ]}
      />
      <button
        type="button"
        className={PRIMARY}
        disabled={progress !== null || saveOps.isExporting}
        onClick={() => void run()}
      >
        {w('ضغط وحفظ', 'Compress and save')}
      </button>
      <p role="status" data-testid="compress-status" className="font-bold">
        {progress
          ? progress.total > 0
            ? w(
                `جارٍ تصغير الصور… ${progress.done} من ${progress.total}`,
                `Shrinking pictures… ${progress.done} of ${progress.total}`
              )
            : w('جارٍ التحضير…', 'Preparing…')
          : outcome
            ? outcome.saved
              ? w(
                  `من ${formatFileSize(outcome.before)} إلى ${formatFileSize(outcome.after)} (أخف بنسبة ${percentSaved(outcome.before, outcome.after)}%)`,
                  `${formatFileSize(outcome.before)} → ${formatFileSize(outcome.after)} (${percentSaved(outcome.before, outcome.after)}% lighter)`
                )
              : outcome.imagesShrunk === 0 || percentSaved(outcome.before, outcome.after) < 3
                ? w(
                    `لا صور كبيرة يمكن تصغيرها، الملف خفيف أصلاً (${formatFileSize(outcome.before)})`,
                    `No large pictures to shrink: the file is already light (${formatFileSize(outcome.before)})`
                  )
                : ''
            : ''}
      </p>
    </Sheet>
  );
}

export function ProtectSheet({ saveOps }: SheetContext) {
  const t = useStrings();
  const w = useWords();
  const [password, setPassword] = useState('');
  return (
    <Sheet name="protect" title={t.protect}>
      <p>
        {w(
          'تشفير على جهازك. لا تُحفظ كلمة السر، وإذا نسيتها لا يمكن استرجاعها.',
          'Encrypted on your device. The password is not stored; if you forget it, it cannot be recovered.'
        )}
      </p>
      <form
        className="flex flex-col gap-[12px]"
        onSubmit={(e) => {
          e.preventDefault();
          void saveOps.handleExportProtectedPdf(password);
        }}
      >
        <label className="flex flex-col gap-[4px] font-bold">
          {w('كلمة السر (4 أحرف على الأقل)', 'Password (4 characters or more)')}
          <input
            className={FIELD}
            type="password"
            autoComplete="new-password"
            dir="ltr"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button type="submit" className={PRIMARY} disabled={password.length < 4 || saveOps.isExporting}>
          {w('حفظ نسخة محمية', 'Save protected copy')}
        </button>
      </form>
    </Sheet>
  );
}

export function ExtractSheet({ session, saveOps }: SheetContext) {
  const t = useStrings();
  const w = useWords();
  const [range, setRange] = useState('');
  return (
    <Sheet name="extract" title={t.extract}>
      <form
        className="flex flex-col gap-[12px]"
        onSubmit={(e) => {
          e.preventDefault();
          void saveOps.handleExtractRange(range);
        }}
      >
        <label className="flex flex-col gap-[4px] font-bold">
          {w(
            `أرقام أو نطاقات بالترتيب المطلوب، مثل 5, 1-3 (من 1 إلى ${session.totalPages})`,
            `Pages or ranges in the order you want, like 5, 1-3 (1 to ${session.totalPages})`
          )}
          <input
            className={FIELD}
            dir="ltr"
            inputMode="text"
            value={range}
            onChange={(e) => setRange(e.target.value)}
          />
        </label>
        <button type="submit" className={PRIMARY} disabled={!range.trim() || saveOps.isExporting}>
          {w('استخراج إلى ملف جديد', 'Extract into a new file')}
        </button>
      </form>
    </Sheet>
  );
}

export function ExportSheet({ saveOps }: SheetContext) {
  const t = useStrings();
  const then = (run: () => void) => () => {
    closeAllSheets();
    run();
  };
  return (
    <Sheet name="export" title={t.export}>
      <Row
        icon={Save}
        label={t.saveAs}
        disabled={saveOps.isExporting}
        onClick={then(() => void saveOps.handleSaveAsNewFile())}
      />
      <Row
        icon={Download}
        label={t.saveCopy}
        disabled={saveOps.isExporting}
        onClick={then(() => void saveOps.handleSaveAndDownloadPdf())}
      />
      <Row
        icon={FileCheck}
        label={t.exportFlat}
        disabled={saveOps.isExporting}
        onClick={then(() => void saveOps.handleExportFlattenedPdf())}
      />
      <Row
        icon={FileImage}
        label={t.exportPng}
        disabled={saveOps.isExporting}
        onClick={then(() => void saveOps.handleExportCurrentPagePng())}
      />
      <Row
        icon={Printer}
        label={t.print}
        disabled={saveOps.isExporting}
        onClick={then(() => void saveOps.handlePrintPdf())}
      />
    </Sheet>
  );
}
