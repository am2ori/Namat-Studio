/** Wide windows: the page pictures at the side of the page. */
import { LazyThumbFrame } from '../components/LazyThumbFrame';
import { PageThumb } from '../components/PageThumb';
import type { DocumentSession } from '../hooks/useDocumentSession';
import { FOCUS } from './ui';
import { useStrings } from './strings';

export function PageStrip({ session }: { session: DocumentSession }) {
  const t = useStrings();
  return (
    <nav
      aria-label={t.thumbnails}
      className="w-[128px] shrink-0 overflow-y-auto border-e border-stone-200 dark:border-white/10 bg-white dark:bg-[#14161D] p-[8px] ps-[max(8px,var(--safe-start))] flex flex-col gap-[8px] box-content"
    >
      {Array.from({ length: session.totalPages }, (_, i) => {
        const page = i + 1;
        const picture = session.thumbnails[i];
        const current = session.currentPage === page;
        return (
          <button
            key={page}
            type="button"
            aria-current={current ? 'page' : undefined}
            aria-label={t.page(page)}
            onClick={() => session.jumpToPage(page)}
            className={`rounded-xl border-2 p-[6px] flex flex-col items-center gap-[4px] ${current ? 'border-rose-600' : 'border-transparent'} ${FOCUS}`}
          >
            <LazyThumbFrame
              pageNumber={page}
              hasThumb={!!picture}
              requestThumbnail={session.requestThumbnail}
              cancelThumbnail={session.cancelThumbnail}
              className="w-full min-h-[120px] flex items-center justify-center"
            >
              {picture && (
                <PageThumb
                  pageNumber={page}
                  src={picture}
                  alt=""
                  className="max-w-full max-h-[150px] shadow border border-stone-200"
                />
              )}
            </LazyThumbFrame>
            <span aria-hidden="true" className="text-xs font-bold tabular-nums">
              {page}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
