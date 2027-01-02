/** Thrown when a freshly built PDF fails the pre-write sanity check: nothing has been written yet. */
export class InvalidPdfOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidPdfOutputError';
  }
}
