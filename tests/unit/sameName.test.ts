import { describe, expect, it } from 'vitest';
import { tellApart } from '../../src/services/sameName';

const file = (id: string, name: string, size: string, time: string) => ({ id, name, size, time });
const apart = (files: ReturnType<typeof file>[]) =>
  Object.fromEntries(tellApart(files, (f) => f.name, [(f) => f.size, (f) => f.time]));

describe('files of one name', () => {
  it('are told apart by as little as it takes, and others are left alone', () => {
    expect(apart([file('a', 'x.pdf', '1 KB', '9:00'), file('b', 'y.pdf', '1 KB', '9:00')])).toEqual({});
    expect(apart([file('a', 'x.pdf', '1 KB', '9:00'), file('b', 'x.pdf', '2 KB', '9:00')])).toEqual({
      a: '1 KB',
      b: '2 KB',
    });
    expect(apart([file('a', 'x.pdf', '1 KB', '9:00'), file('b', 'x.pdf', '1 KB', '9:05')])).toEqual({
      a: '9:00',
      b: '9:05',
    });
  });

  it('get a number where nothing else differs', () => {
    expect(apart([file('a', 'x.pdf', '1 KB', '9:00'), file('b', 'x.pdf', '1 KB', '9:00')])).toEqual({
      a: '(1)',
      b: '(2)',
    });
  });
});
