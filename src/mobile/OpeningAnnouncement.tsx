import { useState } from 'react';
import { useOpening } from './useOpening';
import { useStrings } from './strings';

/** Read out once for each time something opens, on whatever screen. Not again for the next file of several. */
export function OpeningAnnouncement() {
  const t = useStrings();
  const name = useOpening();
  const [said, setSaid] = useState<string | null>(null);
  if ((name === null) !== (said === null)) setSaid(name);
  return (
    <p aria-live="polite" data-testid="opening-announcement" className="sr-only !m-0 top-0 left-0">
      {said === null ? '' : `${t.opening} ${said}`.trim()}
    </p>
  );
}
