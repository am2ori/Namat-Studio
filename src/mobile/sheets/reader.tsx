/** Sheets about reading a document: more, tools, go to page, open documents, outline, fields, copy text, results. */
import { useEffect, useState } from 'react';
import {
  Copy,
  File as FileIcon,
  FilePlus2,
  FileText,
  Hash,
  Info,
  List,
  ListTree,
  Lock,
  Printer,
  Presentation,
  RotateCw,
  Settings,
  Shrink,
  SquarePen,
  Droplets,
  Scissors,
  Download,
  X,
} from 'lucide-react';
import { OutlineList } from './OutlineList';
import { oncePerField } from '../../services/formFields';
import { splitSnippet } from '../../services/searchSummary';
import { formatFileSize } from '../../services/fileSize';
import { tellApart } from '../../services/sameName';
import { copyText } from '../../services/clipboard';
import { showToast, uiActions, useUiStore } from '../../state/uiStore';
import type { SheetContext } from './context';
import { closeAllSheets, closeSheet, openSheet, useMobileStore } from '../mobileStore';
import { useWideLayout } from '../useLayout';
import { Choices, FIELD, FOCUS, IconButton, PRIMARY, Row, Sheet, Toggle } from '../ui';
import { useStrings } from '../strings';

export function MoreSheet({ session, pageOps, saveOps }: SheetContext) {
  const t = useStrings();
  const pageViewMode = useUiStore((s) => s.pageViewMode);
  const nightPaperMode = useUiStore((s) => s.nightPaperMode);
  const locked = useUiStore((s) => s.isViewOnlyLocked);
  const thumbsOpen = useMobileStore((s) => s.thumbsOpen);
  const wide = useWideLayout();
  const then = (run: () => void) => () => {
    closeAllSheets();
    run();
  };
  return (
    <Sheet name="more" title={t.moreTitle}>
      <Choices
        label={t.view}
        value={pageViewMode}
        onChange={uiActions.setPageViewMode}
        options={[
          { id: 'continuous', label: t.continuous },
          { id: 'single', label: t.single },
          { id: 'two-page', label: t.twoPage },
        ]}
      />
      <div className="flex flex-wrap gap-[8px]">
        {(
          [
            [t.fitWidth, session.fitWidth],
            [t.fitPage, session.fitPage],
          ] as const
        ).map(([label, fit]) => (
          <button
            key={label}
            type="button"
            onClick={then(fit)}
            className={`flex-1 basis-[7rem] min-h-[48px] rounded-xl border border-stone-300 dark:border-white/20 px-[8px] font-bold ${FOCUS}`}
          >
            {label}
          </button>
        ))}
        {/* Two fingers do this on a touch screen; a keyboard and a screen reader find the buttons here. */}
        {(
          [
            [t.zoomIn, 0.2],
            [t.zoomOut, -0.2],
          ] as const
        ).map(([label, step]) => (
          <button
            key={label}
            type="button"
            onClick={() => session.zoomBy(step)}
            className={`sr-only focus-visible:not-sr-only focus-visible:min-h-[48px] focus-visible:flex-1 font-bold ${FOCUS}`}
          >
            {label}
          </button>
        ))}
      </div>
      <Toggle
        label={t.nightPaper}
        checked={nightPaperMode}
        onChange={(on) => uiActions.setNightPaperMode(on)}
      />
      <Toggle
        label={t.lock}
        checked={locked}
        onChange={(on) => {
          uiActions.setIsViewOnlyLocked(on);
          if (on) {
            uiActions.setActiveTab('read');
            session.setSelectedAnnotationId(null);
          }
        }}
      />
      {wide && (
        <Toggle
          label={t.showThumbs}
          checked={thumbsOpen}
          onChange={(on) => useMobileStore.setState({ thumbsOpen: on })}
        />
      )}
      <hr className="border-stone-200 dark:border-white/10" />
      <Row icon={ListTree} label={t.outline} onClick={() => openSheet('outline')} />
      {session.formFields.length > 0 && (
        <Row icon={SquarePen} label={t.forms} onClick={() => openSheet('forms')} />
      )}
      <Row icon={Copy} label={t.pageText} onClick={() => openSheet('pageText')} />
      <Row
        icon={Presentation}
        label={t.present}
        onClick={then(() => useMobileStore.setState({ presenting: true }))}
      />
      <Row icon={Printer} label={t.print} onClick={then(() => void saveOps.handlePrintPdf())} />
      <Row
        icon={RotateCw}
        label={t.rotatePage}
        disabled={locked}
        onClick={then(() => void pageOps.handleRotatePage(session.currentPage, 90))}
      />
      <Row icon={Info} label={t.details} onClick={() => openSheet('details')} />
      <Row icon={Settings} label={t.settings} onClick={() => openSheet('settings')} />
    </Sheet>
  );
}

export function ToolsSheet({ saveOps }: SheetContext) {
  const t = useStrings();
  return (
    <Sheet name="tools" title={t.toolsTitle}>
      <Row icon={Droplets} label={t.watermark} onClick={() => openSheet('watermark')} />
      <Row icon={Hash} label={t.numbers} onClick={() => openSheet('numbers')} />
      <Row icon={Shrink} label={t.compress} onClick={() => openSheet('compress')} />
      <Row icon={Lock} label={t.protect} onClick={() => openSheet('protect')} />
      <Row icon={Scissors} label={t.extract} onClick={() => openSheet('extract')} />
      <Row icon={Download} label={t.export} onClick={() => openSheet('export')} />
      <Row
        icon={Printer}
        label={t.print}
        onClick={() => {
          closeAllSheets();
          void saveOps.handlePrintPdf();
        }}
      />
      <Row icon={Info} label={t.details} onClick={() => openSheet('details')} />
    </Sheet>
  );
}

export function GoToSheet({ session }: SheetContext) {
  const t = useStrings();
  const [text, setText] = useState(String(session.currentPage));
  const go = () => {
    const page = Number(text);
    if (page >= 1) session.jumpToPage(page);
    closeSheet('goto');
  };
  return (
    <Sheet name="goto" title={t.goToPage}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
        className="flex flex-col gap-[12px]"
      >
        <label className="flex flex-col gap-[4px] font-bold">
          {t.pageNumber} (1–{session.totalPages})
          <input
            className={FIELD}
            inputMode="numeric"
            enterKeyHint="go"
            dir="ltr"
            value={text}
            onFocus={(e) => e.target.select()}
            onChange={(e) =>
              setText(
                e.target.value.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, '')
              )
            }
          />
        </label>
        <button type="submit" className={PRIMARY}>
          {t.go}
        </button>
      </form>
    </Sheet>
  );
}

export function DocumentsSheet({ session, closeOps }: SheetContext) {
  const t = useStrings();
  const apart = tellApart(session.openDocs, (doc) => doc.fileName, [
    (doc) => formatFileSize(doc.pdfBytes.byteLength),
    (doc) => t.pages(doc.totalPages),
  ]);
  return (
    <Sheet name="documents" title={t.documentsTitle}>
      <ul className="flex flex-col gap-[8px]">
        {session.openDocs.map((doc) => (
          <li key={doc.id} className="flex items-center gap-[8px]">
            <Row
              icon={FileIcon}
              label={doc.fileName}
              detail={[
                session.unsavedTabIds.has(doc.id)
                  ? t.unsaved
                  : apart.has(doc.id)
                    ? ''
                    : t.pages(doc.totalPages),
                apart.get(doc.id),
              ]
                .filter(Boolean)
                .join(' · ')}
              aria-current={doc.id === session.activeDocId ? 'true' : undefined}
              aria-pressed={doc.id === session.activeDocId}
              className="flex-1 min-w-0 !w-auto !mx-0"
              onClick={() => {
                closeAllSheets();
                void session.handleSwitchDocumentTab(doc.id);
              }}
            />
            <IconButton
              icon={X}
              label={t.closeDoc([doc.fileName, apart.get(doc.id)].filter(Boolean).join(' '))}
              onClick={() => void closeOps.closeTab(doc.id)}
            />
          </li>
        ))}
      </ul>
      {session.openDocs.length > 1 && (
        <Row
          icon={List}
          label={t.closeOthers}
          onClick={() => void closeOps.closeOtherTabs(session.activeDocId)}
        />
      )}
      <Row
        icon={FilePlus2}
        label={t.openAnother}
        onClick={() => {
          closeAllSheets();
          void session.handleTriggerOpenFilePicker();
        }}
      />
      <Row
        icon={X}
        label={t.closeThis}
        onClick={() => {
          closeAllSheets();
          void closeOps.closeActiveTab();
        }}
      />
    </Sheet>
  );
}

export function OutlineSheet({ session }: SheetContext) {
  const t = useStrings();
  return (
    <Sheet name="outline" title={t.outline}>
      <OutlineList
        doc={session.pdfDoc}
        currentPage={session.currentPage}
        onJump={(page) => {
          session.jumpToPage(page);
          closeAllSheets();
        }}
      />
    </Sheet>
  );
}

export function FormsSheet({ session, annotationOps }: SheetContext) {
  const t = useStrings();
  const highlight = useUiStore((s) => s.highlightFormFields);
  const locked = useUiStore((s) => s.isViewOnlyLocked);
  const change = annotationOps.handleUpdateFormField;
  return (
    <Sheet name="forms" title={t.forms}>
      <Toggle
        label={t.highlightFields}
        checked={highlight}
        onChange={(on) => uiActions.setHighlightFormFields(on)}
      />
      {session.formFields.length === 0 && <p>{t.noFields}</p>}
      {oncePerField(session.formFields).map((field) => {
        const name = field.label || field.fieldName;
        const off = locked || field.readOnly;
        // The buttons of one choice share the field's name: each says which of them it is, by its own value
        // ("red"), or by its place in the form's own order.
        const group =
          field.fieldType === 'radio'
            ? session.formFields.filter((f) => f.fieldType === 'radio' && f.fieldName === field.fieldName)
            : [];
        // Values that only count them (0, 1, 2) say nothing by themselves; others, also numbers, do.
        const values = group.map((f) => f.radioButtonValue ?? '');
        const isCounted = group.every((_, i) => values.includes(String(i)));
        const value = field.radioButtonValue ?? '';
        const which =
          group.length < 2
            ? name
            : isCounted
              ? t.choice(name, Number(value) + 1, group.length)
              : value
                ? `${name}${t.comma}${value}`
                : t.choice(name, group.indexOf(field) + 1, group.length);
        const caption = `${which} · ${t.page(field.pageNumber)}`;
        if (field.fieldType === 'checkbox' || field.fieldType === 'radio') {
          return (
            <Toggle
              key={field.id}
              label={caption}
              checked={Boolean(field.value)}
              disabled={off}
              onChange={(on) => change(field.id, on)}
            />
          );
        }
        return (
          <label key={field.id} className="flex flex-col gap-[4px] font-bold">
            {caption}
            {field.fieldType === 'select' ? (
              <select
                className={FIELD}
                disabled={off}
                multiple={field.multiple}
                value={field.multiple ? String(field.value ?? '').split('\n') : String(field.value ?? '')}
                onChange={(e) =>
                  change(
                    field.id,
                    field.multiple
                      ? Array.from(e.target.selectedOptions, (o) => o.value).join('\n')
                      : e.target.value
                  )
                }
              >
                {!field.multiple && <option value="">—</option>}
                {(field.options ?? []).map((o, i) => (
                  <option key={i} value={o.exportValue}>
                    {o.displayValue || o.exportValue}
                  </option>
                ))}
              </select>
            ) : field.multiline ? (
              <textarea
                className={FIELD}
                rows={3}
                dir="auto"
                readOnly={off}
                maxLength={field.maxLen}
                value={String(field.value ?? '')}
                onChange={(e) => change(field.id, e.target.value)}
              />
            ) : (
              <input
                className={FIELD}
                dir="auto"
                readOnly={off}
                maxLength={field.maxLen}
                value={String(field.value ?? '')}
                onChange={(e) => change(field.id, e.target.value)}
              />
            )}
          </label>
        );
      })}
      {!locked && session.formFields.length > 0 && (
        <Row icon={X} label={t.clearFields} danger onClick={annotationOps.handleClearAllFormFields} />
      )}
    </Sheet>
  );
}

export function PageTextSheet({ session }: SheetContext) {
  const t = useStrings();
  const lang = useUiStore((s) => s.lang);
  const [scope, setScope] = useState<'page' | 'all'>('page');
  const { pagesTextMap, currentPage, totalPages, readTextNow } = session;
  useEffect(() => readTextNow(), [readTextNow]);
  const all = Array.from({ length: totalPages }, (_, i) => pagesTextMap.get(i + 1) ?? '')
    .filter((s) => s.trim())
    .join('\n\n');
  const text = (scope === 'page' ? (pagesTextMap.get(currentPage) ?? '') : all).trim();
  const copy = async () => {
    const ok = await copyText(text);
    showToast(
      ok
        ? lang === 'ar'
          ? 'تم النسخ'
          : 'Copied'
        : lang === 'ar'
          ? 'تعذر نسخ النص'
          : 'Could not copy the text',
      ok ? 'done' : 'problem'
    );
  };
  return (
    <Sheet name="pageText" title={t.pageText}>
      <Choices
        label={t.whichPages}
        value={scope}
        onChange={setScope}
        options={[
          { id: 'page', label: t.page(currentPage) },
          { id: 'all', label: t.pages(totalPages) },
        ]}
      />
      <textarea
        readOnly
        dir="auto"
        aria-label={t.pageText}
        value={
          text ||
          (lang === 'ar'
            ? 'لا نص يمكن نسخه هنا (قد تكون الصفحة صورة).'
            : 'There is no text to copy here (the page may be a picture).')
        }
        className={`${FIELD} min-h-[220px] font-medium`}
      />
      <button type="button" className={PRIMARY} disabled={!text} onClick={() => void copy()}>
        <Copy aria-hidden="true" className="w-5 h-5" />
        {lang === 'ar' ? 'نسخ النص' : 'Copy text'}
      </button>
    </Sheet>
  );
}

export function ResultsSheet({ session }: SheetContext) {
  const t = useStrings();
  const [limit, setLimit] = useState(100);
  useEffect(() => setLimit(100), [session.searchQuery]);
  const more = useUiStore((s) => s.lang) === 'ar' ? 'المزيد من النتائج' : 'More results';
  return (
    <Sheet name="results" title={t.allResults}>
      <ul className="flex flex-col gap-[8px]">
        {session.searchMatches.slice(0, limit).map((m, i) => {
          const parts = splitSnippet(m);
          return (
            <li key={i}>
              <button
                type="button"
                aria-pressed={i === session.activeMatchIndex}
                onClick={() => {
                  session.selectMatch(i);
                  closeSheet('results');
                }}
                className="w-full min-h-[52px] rounded-xl border border-stone-200 dark:border-white/10 px-[12px] py-[8px] text-start aria-pressed:bg-rose-100 dark:aria-pressed:bg-rose-950"
              >
                <span className="block text-sm font-extrabold">{t.page(m.pageNumber)}</span>
                <span dir="auto" className="block w-fit max-w-full break-words">
                  {parts.before}
                  <mark>{parts.hit}</mark>
                  {parts.after}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {session.searchMatches.length > limit && (
        <Row icon={FileText} label={more} onClick={() => setLimit(limit + 200)} />
      )}
    </Sheet>
  );
}
