import React, { Suspense, useState } from 'react';

/**
 * Wraps a modal so that its code is downloaded the first time it is opened, not at start-up.
 * After the first opening it stays mounted, exactly like the always-mounted modals it replaces,
 * so whatever the user typed in it is still there next time.
 */
export function lazyModal<P extends { isOpen: boolean }>(
  loader: () => Promise<{ default: React.ComponentType<P> }>
): React.FC<P> {
  // lazy() widens the props type with ref/key attributes that a plain props object cannot satisfy
  const Lazy = React.lazy(loader) as unknown as React.ComponentType<P>;
  const LazyModal: React.FC<P> = (props) => {
    const [opened, setOpened] = useState(props.isOpen);
    if (props.isOpen && !opened) setOpened(true);
    if (!opened) return null;
    return (
      <Suspense fallback={null}>
        <Lazy {...props} />
      </Suspense>
    );
  };
  return LazyModal;
}
