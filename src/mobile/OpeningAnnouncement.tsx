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
    <p aria-live="polite" data-testid="opening-announcement" className="sr-only">
      {said === null ? '' : `${t.opening} ${said}`.trim()}
    </p>
  );
}
