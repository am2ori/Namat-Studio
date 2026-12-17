import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clickPdfInput, pickImage, registerFileInputs } from '../../src/services/fileChooser';

const input = () => ({ click: vi.fn() }) as unknown as HTMLInputElement & { click: ReturnType<typeof vi.fn> };

describe('file chooser', () => {
  beforeEach(() => registerFileInputs({ pdf: null, image: null }));

  it('opens the right chooser: PDF files or a picture', () => {
    const pdf = input();
    const image = input();
    registerFileInputs({ pdf, image });
    clickPdfInput();
    expect(pdf.click).toHaveBeenCalledTimes(1);
    expect(image.click).not.toHaveBeenCalled();
    pickImage();
    expect(image.click).toHaveBeenCalledTimes(1);
  });

  it('does nothing before the inputs exist or after they are removed', () => {
    expect(() => {
      clickPdfInput();
      pickImage();
    }).not.toThrow();
    const pdf = input();
    registerFileInputs({ pdf, image: null });
    registerFileInputs({ pdf: null, image: null });
    clickPdfInput();
    expect(pdf.click).not.toHaveBeenCalled();
  });
});
