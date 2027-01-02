/** The worker of the PDF writer, for the phone apps only: this file is what puts it into their build. */
import { setWriterWorker } from '../services/writerHost';

setWriterWorker(
  () => new Worker(new URL('../services/writerWorker.ts', import.meta.url), { type: 'module' })
);
