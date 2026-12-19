import { describe, expect, it } from 'vitest';
import { createBlankPdfDocumentBytes, protectPdfBytes } from '../../src/services/pdfEngine';

describe('protectPdfBytes', () => {
  it('writes an encrypted PDF that is still a PDF', async () => {
    const plain = await createBlankPdfDocumentBytes();
    const locked = await protectPdfBytes(plain, 'secret-123');
    const text = new TextDecoder('latin1').decode(locked);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('/Encrypt');
    expect(new TextDecoder('latin1').decode(plain)).not.toContain('/Encrypt');
  });

  it('refuses an empty password', async () => {
    const plain = await createBlankPdfDocumentBytes();
    await expect(protectPdfBytes(plain, '')).rejects.toThrow();
  });
});
