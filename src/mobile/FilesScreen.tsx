/** The start: open a file, a blank document, and the files used lately. */
import { FilePlus2, FolderOpen, LoaderCircle, MoreVertical, Settings, FileText } from 'lucide-react';
import type { RecentPdfFileMeta } from '../types/pdf';
import { useUiStore } from '../state/uiStore';
import { openSheet } from './mobileStore';
import { FOCUS, IconButton, PRIMARY } from './ui';
import { useStrings } from './strings';
import { formatFileSize } from '../services/fileSize';
import { tellApart } from '../services/sameName';
import { useOpening } from './useOpening';

export interface FilesScreenProps {
  recentFiles: RecentPdfFileMeta[];
  /** Keys of the recent files whose document is open with changes that are not saved. */
  unsavedIds: ReadonlySet<string>;
  onOpen: () => void;
  onNew: () => void;
  onOpenRecent: (file: RecentPdfFileMeta) => void;
}

export function FilesScreen({ recentFiles, unsavedIds, onOpen, onNew, onOpenRecent }: FilesScreenProps) {
  const t = useStrings();
  const lang = useUiStore((s) => s.lang);
  const opening = useOpening();
  const when = (at: number) =>
    new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium' }).format(at);
  // Files of one name say their size, and the time they were opened where the sizes are alike.
  const apart = tellApart(recentFiles, (file) => file.fileName, [
    (file) => formatFileSize(file.fileSize),
    (file) =>
      new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', { timeStyle: 'short' }).format(file.lastOpenedAt),
  ]);

  return (
    <main className="h-full flex flex-col ps-[var(--safe-start)] pe-[var(--safe-end)]">
      <header className="flex items-center gap-[8px] ps-[16px] pe-[8px] pt-[max(8px,var(--safe-top))] pb-[8px] shrink-0 dark:bg-[#14161D]">
        <h1 className="flex-1 min-w-0 min-h-[48px] flex items-center text-2xl leading-none font-extrabold break-words">
          {t.appName}
        </h1>
        <IconButton icon={Settings} label={t.settings} onClick={() => openSheet('settings')} />
      </header>

      <section
        aria-labelledby="recent-title"
        // With no file yet nothing in it can be reached, and with large letters it scrolls.
        tabIndex={recentFiles.length === 0 ? 0 : undefined}
        className={`flex-1 min-h-0 overflow-y-auto px-[12px] flex flex-col ${FOCUS}`}
      >
        <h2
          id="recent-title"
          className={`px-[8px] pb-[8px] text-sm font-bold text-stone-600 dark:text-stone-400 ${recentFiles.length === 0 ? 'sr-only !m-0' : ''}`}
        >
          {t.recent}
        </h2>
        {opening !== null && (
          <div
            data-testid="opening-card"
            className="shrink-0 min-h-[80px] mb-[8px] rounded-2xl flex items-center gap-[12px] p-[8px] bg-white dark:bg-[#14161D] border border-stone-200 dark:border-white/10"
          >
            <span className="shrink-0 w-[52px] flex justify-center">
              <LoaderCircle aria-hidden="true" className="w-8 h-8 animate-spin" />
            </span>
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block w-fit max-w-full font-bold break-words line-clamp-2">
                {opening}
              </span>
              <span className="block text-sm text-stone-600 dark:text-stone-400">{t.opening}</span>
            </span>
          </div>
        )}
        {recentFiles.length === 0 ? (
          opening !== null ? null : (
            <div className="m-auto max-w-sm px-[8px] py-[24px] flex flex-col items-center gap-[8px] text-center text-stone-600 dark:text-stone-400">
              <FileText aria-hidden="true" className="w-[48px] h-[48px]" />
              <p className="text-lg font-extrabold">{t.noRecent}</p>
              <p>{t.noRecentHow}</p>
            </div>
          )
        ) : (
          <ul className="grid gap-[8px] pb-[16px] grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))]">
            {recentFiles.map((file) => {
              const unsaved = file.hasUnsavedEdits || unsavedIds.has(file.id);
              return (
                <li
                  key={file.id}
                  className="flex items-center gap-[8px] rounded-2xl bg-white dark:bg-[#14161D] border border-stone-200 dark:border-white/10"
                >
                  <button
                    type="button"
                    onClick={() => onOpenRecent(file)}
                    className={`flex-1 min-w-0 min-h-[80px] rounded-2xl flex items-center gap-[12px] p-[8px] text-start active:bg-black/5 dark:active:bg-white/10 ${FOCUS}`}
                  >
                    <span className="shrink-0 w-[52px] h-[68px] rounded-md overflow-hidden border border-stone-300 dark:border-white/15 bg-white flex items-center justify-center">
                      {file.thumbnailDataUrl ? (
                        <img
                          src={file.thumbnailDataUrl}
                          alt=""
                          className="w-full h-full object-cover object-top"
                        />
                      ) : (
                        <FileText aria-hidden="true" className="w-6 h-6 text-stone-500" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span dir="auto" className="block w-fit max-w-full font-bold break-words line-clamp-2">
                        {file.fileName}
                      </span>
                      <span className="block text-sm text-stone-600 dark:text-stone-400">
                        {when(file.lastOpenedAt)} · {t.pages(file.totalPages)}
                        {apart.has(file.id) && (
                          <span data-testid="told-apart">
                            {' · '}
                            <bdi>{apart.get(file.id)}</bdi>
                          </span>
                        )}
                      </span>
                      {unsaved && (
                        <span className="block text-sm font-bold text-rose-700 dark:text-rose-300">
                          {t.unsaved}
                        </span>
                      )}
                    </span>
                  </button>
                  <IconButton
                    icon={MoreVertical}
                    label={t.fileActions([file.fileName, apart.get(file.id)].filter(Boolean).join(' '))}
                    onClick={() => openSheet('recent', file.id)}
                    className="me-[4px]"
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="shrink-0 flex flex-wrap gap-[8px] p-[12px] pb-[max(12px,var(--safe-bottom))] border-t border-stone-200 dark:border-white/10 md:justify-center dark:bg-[#14161D]">
        <button type="button" onClick={onOpen} className={`${PRIMARY} !w-auto flex-[2_1_10rem] max-w-md`}>
          <FolderOpen aria-hidden="true" className="w-6 h-6" />
          {t.openFile}
        </button>
        <button
          type="button"
          onClick={onNew}
          aria-label={t.newFull}
          className={`flex-[1_1_8rem] max-w-md min-h-[52px] rounded-xl border-2 border-stone-300 dark:border-white/20 font-extrabold px-[12px] py-[8px] flex items-center justify-center gap-[8px] ${FOCUS}`}
        >
          <FilePlus2 aria-hidden="true" className="w-6 h-6" />
          <span data-tile-label className="whitespace-nowrap">
            {t.newShort}
          </span>
        </button>
      </div>
    </main>
  );
}
