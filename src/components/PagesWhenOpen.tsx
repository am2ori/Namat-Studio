import { lazy, Suspense, useState, type ComponentProps, type ComponentType } from 'react';
import type { PdfPageWorkspace } from './PdfPageWorkspace';

type Props = ComponentProps<typeof PdfPageWorkspace>;

let pages: ComponentType<Props> | null = null;
const load = async () => {
  pages = (await import('./PdfPageWorkspace')).PdfPageWorkspace;
  return { default: pages };
};
const Later = lazy(load);

/** The start page needs nothing of the pages, so they are fetched as soon as it is there, not before. */
export const fetchPages = (): void => void load().catch(() => undefined); // asked for again when a document opens

/** The pages of the open document (`PdfPageWorkspace`). */
export function PagesWhenOpen(props: Props) {
  // Chosen once: another component in its place would begin anew.
  const [Pages] = useState<ComponentType<Props>>(() => pages ?? Later);
  return (
    <Suspense fallback={null}>
      <Pages {...props} />
    </Suspense>
  );
}
