import { describe, expect, it } from 'vitest';
import { largeFileLimit } from '../../src/services/sizeLimit';

describe('the size that is large for a phone', () => {
  it('goes by the memory the system reports, rounded to the nearest gigabyte', () => {
    const of = (gigabytes: number | null) =>
      largeFileLimit(gigabytes === null ? null : gigabytes * 1024 ** 3) / 1024 ** 2;
    expect([1.8, 2.9, 3.7, 5.6, 7.5, 11.2].map(of)).toEqual([100, 200, 300, 500, 500, 500]);
    expect(of(null)).toBe(150);
  });
});
