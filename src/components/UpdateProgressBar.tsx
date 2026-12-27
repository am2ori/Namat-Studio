import React from 'react';

interface UpdateProgressBarProps {
  /** 0-100, or `null` while the size is unknown. */
  percent: number | null;
  /** What is loading, for screen readers. */
  label: string;
  /** Colour of the empty part, which depends on what is behind it. */
  trackClassName: string;
}

/** How far the download of the desktop update is. */
export const UpdateProgressBar: React.FC<UpdateProgressBarProps> = ({ percent, label, trackClassName }) => (
  <div
    role="progressbar"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={percent ?? undefined}
    className={`h-2 rounded-full overflow-hidden ${trackClassName}`}
  >
    <div
      className={`h-full bg-blue-500 transition-all ${percent === null ? 'w-1/3 animate-pulse' : ''}`}
      style={percent === null ? undefined : { width: `${percent}%` }}
    />
  </div>
);
