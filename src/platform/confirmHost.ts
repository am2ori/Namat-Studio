export type ConfirmHandler = (message: string) => Promise<boolean>;

let registeredHandler: ConfirmHandler | null = null;

/** Mounted once by `ConfirmDialogHost` so `PlatformAdapter.confirm()` renders a styled modal. */
export function registerConfirmHandler(handler: ConfirmHandler | null): void {
  registeredHandler = handler;
}

/** Shows the custom Namat Studio confirm dialog when mounted, otherwise falls back to `window.confirm`. */
export function requestConfirm(message: string): Promise<boolean> {
  if (registeredHandler) return registeredHandler(message);
  return Promise.resolve(typeof window !== 'undefined' ? window.confirm(message) : false);
}
