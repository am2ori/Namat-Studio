/**
 * Which of the files that are to be added could not be read. It stands in the message: of an error in the writer's
 * worker only the name and the message come back.
 */
export const addedFileError = (nth: number, cause: unknown): Error =>
  Object.assign(new Error(`Added file ${nth}: ${cause instanceof Error ? cause.message : String(cause)}`), {
    name: 'AddedFileError',
  });

/** Its place among them, or null when something else went wrong. */
export const addedFileOf = (error: unknown): number | null => {
  const { name, message } = (error ?? {}) as Partial<Error>;
  const nth = name === 'AddedFileError' ? /^Added file (\d+):/.exec(message ?? '') : null;
  return nth ? Number(nth[1]) : null;
};
