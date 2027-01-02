import type { TextBoxLayout } from '../services/markLayout';

/** The lines of a text box or note on the screen: those of the file, at the zoom of the page. */
export function MarkLines({ box, scale, color }: { box: TextBoxLayout; scale: number; color: string }) {
  return (
    <div style={{ padding: `${box.padding * scale}px`, color, fontSize: `${box.fontSize * scale}px` }}>
      {box.lines.map((line, i) => (
        <div
          key={i}
          data-mark-line
          dir={box.direction}
          className="whitespace-pre font-bold"
          style={{ height: `${box.lineHeight * scale}px`, lineHeight: `${box.lineHeight * scale}px` }}
        >
          {line}
        </div>
      ))}
    </div>
  );
}
