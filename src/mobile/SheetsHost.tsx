/** The open sheets, each loaded the first time it is used. */
import { lazy, Suspense, type ComponentType } from 'react';
import { closeSheet, useMobileStore, type SheetName } from './mobileStore';
import { useLayer } from './back';
import type { SheetContext } from './sheets/context';

type SheetComponent = ComponentType<SheetContext & { id: string }>;

const from = <M,>(load: () => Promise<M>, name: keyof M) =>
  lazy(async () => ({ default: (await load())[name] as SheetComponent }));

const reader = () => import('./sheets/reader');
const doc = () => import('./sheets/document');
const marks = () => import('./sheets/marks');
const app = () => import('./sheets/app');

const SHEETS: Record<SheetName, ReturnType<typeof from>> = {
  more: from(reader, 'MoreSheet'),
  tools: from(reader, 'ToolsSheet'),
  goto: from(reader, 'GoToSheet'),
  documents: from(reader, 'DocumentsSheet'),
  outline: from(reader, 'OutlineSheet'),
  forms: from(reader, 'FormsSheet'),
  pageText: from(reader, 'PageTextSheet'),
  results: from(reader, 'ResultsSheet'),
  watermark: from(doc, 'WatermarkSheet'),
  numbers: from(doc, 'NumbersSheet'),
  details: from(doc, 'DetailsSheet'),
  compress: from(doc, 'CompressSheet'),
  protect: from(doc, 'ProtectSheet'),
  extract: from(doc, 'ExtractSheet'),
  export: from(doc, 'ExportSheet'),
  text: from(marks, 'TextSheet'),
  stamps: from(marks, 'StampsSheet'),
  signature: from(marks, 'SignatureSheet'),
  context: from(marks, 'ContextSheet'),
  recent: from(app, 'RecentSheet'),
  settings: from(app, 'SettingsSheet'),
  about: from(app, 'AboutSheet'),
  privacy: from(app, 'PrivacySheet'),
  support: from(app, 'SupportSheet'),
  licences: lazy(() => import('./sheets/Licences')) as unknown as ReturnType<typeof from>,
};

/** Outside the lazy part: a sheet can be gone back from as soon as it was asked for, also while its code loads. */
function SheetLayer({ name }: { name: SheetName }) {
  useLayer(true, `sheet:${name}`, () => closeSheet(name));
  return null;
}

export function SheetsHost(context: SheetContext) {
  const sheets = useMobileStore((s) => s.sheets);
  return (
    <>
      {sheets.map(({ name }) => (
        <SheetLayer key={name} name={name} />
      ))}
      <Suspense fallback={null}>
        {sheets.map(({ name, id }) => {
          const Sheet = SHEETS[name];
          return <Sheet key={name} {...context} id={id ?? ''} />;
        })}
      </Suspense>
    </>
  );
}
