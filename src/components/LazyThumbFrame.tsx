import React, { useEffect, useRef } from 'react';

interface LazyThumbFrameProps {
  pageNumber: number;
  /** True once the thumbnail exists: the frame then stops observing. */
  hasThumb: boolean;
  requestThumbnail?: (pageNumber: number) => void;
  cancelThumbnail?: (pageNumber: number) => void;
  className?: string;
  onClick?: () => void;
  children: React.ReactNode;
}

/**
 * Wraps a thumbnail slot and asks for its image only while the slot is (nearly) visible, and withdraws
 * the request if it scrolls away before rendering started.
 */
export const LazyThumbFrame: React.FC<LazyThumbFrameProps> = ({
  pageNumber,
  hasThumb,
  requestThumbnail,
  cancelThumbnail,
  className,
  onClick,
  children,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (hasThumb || !el || !requestThumbnail) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const last = entries[entries.length - 1];
        if (!last) return;
        if (last.isIntersecting) requestThumbnail(pageNumber);
        else cancelThumbnail?.(pageNumber);
      },
      { rootMargin: '300px' }
    );
    obs.observe(el);
    return () => {
      obs.disconnect();
      cancelThumbnail?.(pageNumber);
    };
  }, [hasThumb, pageNumber, requestThumbnail, cancelThumbnail]);

  return (
    <div ref={ref} className={className} onClick={onClick}>
      {children}
    </div>
  );
};
