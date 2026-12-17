import { describe, expect, it } from 'vitest';
import { toolHintText } from '../../src/services/toolHints';
import type { ToolType } from '../../src/types/pdf';

describe('toolHintText', () => {
  it('gives a hint in both languages for every drawing tool', () => {
    const drawing: ToolType[] = ['text', 'highlight', 'pen', 'whiteout', 'note', 'rect', 'circle', 'arrow'];
    for (const tool of drawing) {
      expect(toolHintText('ar', tool), `ar ${tool}`).toMatch(/\S/);
      expect(toolHintText('en', tool), `en ${tool}`).toMatch(/\S/);
    }
  });

  it('has no hint for selecting or panning', () => {
    expect(toolHintText('ar', 'select')).toBeNull();
    expect(toolHintText('en', 'hand')).toBeNull();
  });

  it('uses the language asked for', () => {
    expect(toolHintText('en', 'pen')).toBe('Draw freely on the page');
    expect(toolHintText('ar', 'pen')).toContain('ارسم');
  });
});
