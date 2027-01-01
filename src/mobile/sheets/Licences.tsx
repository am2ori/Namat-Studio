/** What the app is made of, with each licence in full. The texts come into the app when it is built. */
import { useState } from 'react';
import pdfjs from '../../../node_modules/pdfjs-dist/LICENSE?raw';
import cmaps from '../../../node_modules/pdfjs-dist/cmaps/LICENSE?raw';
import foxit from '../../../node_modules/pdfjs-dist/standard_fonts/LICENSE_FOXIT?raw';
import liberation from '../../../node_modules/pdfjs-dist/standard_fonts/LICENSE_LIBERATION?raw';
import pdflib from '../../../node_modules/pdf-lib/LICENSE.md?raw';
import react from '../../../node_modules/react/LICENSE?raw';
import lucide from '../../../node_modules/lucide-react/LICENSE?raw';
import zustand from '../../../node_modules/zustand/LICENSE?raw';
import culori from '../../../node_modules/culori/LICENSE?raw';
import fflate from '../../../node_modules/fflate/LICENSE?raw';
import parser from '../../../node_modules/node-html-better-parser/LICENSE?raw';
import entities from '../../../node_modules/html-entities/LICENSE?raw';
import tslib from '../../../node_modules/tslib/LICENSE.txt?raw';
import cairo from '../../../public/licenses/Cairo-OFL-1.1.txt?raw';
import tajawal from '../../../public/licenses/Tajawal-OFL-1.1.txt?raw';
import capacitor from '../licences/Capacitor-MIT.txt?raw';
import capacitorApp from '../licences/CapacitorApp-MIT.txt?raw';
import own from '../../../LICENSE?raw';
import { Row, Sheet } from '../ui';
import { useStrings } from '../strings';

const PARTS: [string, string, string][] = [
  ['Namat PDF', 'Apache-2.0', own],
  ['PDF.js', 'Apache-2.0', pdfjs],
  ['PDF.js CMaps', 'BSD-3-Clause', cmaps],
  ['Foxit fonts', 'BSD', foxit],
  ['Liberation fonts', 'OFL-1.1', liberation],
  ['@cantoo/pdf-lib', 'MIT', pdflib],
  ['React, React DOM, Scheduler', 'MIT', react],
  ['Lucide', 'ISC', lucide],
  ['Zustand', 'MIT', zustand],
  ['Culori', 'MIT', culori],
  ['fflate', 'MIT', fflate],
  ['node-html-better-parser', 'MIT', parser],
  ['html-entities', 'MIT', entities],
  ['tslib', '0BSD', tslib],
  ['Cairo', 'OFL-1.1', cairo],
  ['Tajawal', 'OFL-1.1', tajawal],
  ['Capacitor', 'MIT', capacitor],
  ['Capacitor App', 'MIT', capacitorApp],
  // What the app around the page brings along on this system; the other one's is not in it.
  ...(/Android/.test(navigator.userAgent)
    ? [['AndroidX, Kotlin', 'Apache-2.0', own] as [string, string, string]]
    : []),
];

export default function LicencesSheet() {
  const t = useStrings();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Sheet name="licences" title={t.licences}>
      <ul className="flex flex-col gap-[8px]">
        {PARTS.map(([name, licence, text]) => (
          <li key={name}>
            <Row
              label={name}
              detail={licence}
              aria-expanded={open === name}
              onClick={() => setOpen(open === name ? null : name)}
            />
            {open === name && (
              <pre dir="ltr" className="whitespace-pre-wrap break-words text-xs p-[12px] select-text">
                {text}
              </pre>
            )}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
