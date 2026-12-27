import type { DesktopUpdateStatus } from '../state/desktopUpdateStore';

/**
 * - `outdated`: a newer version was announced;
 * - `latest`: the update server confirmed there is nothing newer;
 * - `unverified`: nobody asked, or the answer did not arrive. Never presented as "latest".
 */
export type VersionStanding = 'outdated' | 'latest' | 'unverified';

export function versionStanding({
  status,
  newerVersion,
  webUpdateReady,
}: {
  status: DesktopUpdateStatus;
  newerVersion: string | undefined;
  webUpdateReady: boolean;
}): VersionStanding {
  if (newerVersion || webUpdateReady) return 'outdated';
  return status === 'uptodate' ? 'latest' : 'unverified';
}
