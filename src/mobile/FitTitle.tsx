/**
 * A title of the head that is never cut: where its words do not fit, what is needed of it stands there, or nothing, and
 * a screen reader gets the whole of it.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export function FitTitle({
  text,
  short = '',
  className,
}: {
  text: string;
  short?: string;
  className: string;
}) {
  const title = useRef<HTMLHeadingElement | null>(null);
  const [box, setBox] = useState('');
  const asked = `${text} ${box}`;
  // The words are measured whole first, before anything is painted, whenever they or the room change.
  const [verdict, setVerdict] = useState({ asked: '', cut: false });
  const cut = verdict.asked === asked && verdict.cut;
  useEffect(() => {
    const el = title.current!;
    // The height tells of the system's size of letters; neither goes by what the title holds.
    const sizes = new ResizeObserver(() => setBox(`${el.clientWidth}x${el.clientHeight}`));
    sizes.observe(el);
    return () => sizes.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = title.current!;
    if (verdict.asked !== asked) setVerdict({ asked, cut: el.scrollWidth > el.clientWidth });
  }, [asked, verdict]);

  return (
    <h1
      ref={title}
      aria-label={cut ? text : undefined}
      className={`flex-1 min-w-0 overflow-hidden whitespace-nowrap min-h-[1lh] ${className}`}
    >
      {cut ? <span aria-hidden="true">{short}</span> : text}
    </h1>
  );
}
