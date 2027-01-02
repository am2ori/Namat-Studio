/** The words for the stores (docs/mobile/listing.md) keep to the limits and rules of both of them. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const text = readFileSync('docs/mobile/listing.md', 'utf8');
const languages = ['Arabic', 'English'] as const;

interface Field {
  field: string;
  limit: number;
  unit: string;
  value: string;
}
function fieldsOf(language: string): Field[] {
  const part = text.split(`\n## ${language}\n`)[1].split('\n## ')[0];
  return [...part.matchAll(/### (.+?) · (\d+) (characters|bytes)\n\n```text\n([\s\S]*?)\n```/g)].map(
    ([, field, limit, unit, value]) => ({ field, limit: Number(limit), unit, value })
  );
}
const LIMITS = {
  name: '30 characters',
  'subtitle (Apple)': '30 characters',
  'short description (Google)': '80 characters',
  'promotional text (Apple)': '170 characters',
  'keywords (Apple)': '100 bytes',
  description: '4000 characters',
};
const lengthOf = ({ unit, value }: Field) =>
  unit === 'bytes' ? new TextEncoder().encode(value).length : [...value].length;

// Price, rank and calls to act; other systems, stores and brands; what the app does not do.
const REFUSED = [
  /\b(free|discount|sale|cheap|best|top|new version|#1|number one|million|download|install|buy|premium)\b/i,
  /مجان|خصم|عرض خاص|الأفضل|الأول|رقم 1|حمّل|حمل الآن|ثبّت|مليون|اشتر/,
  /\b(android|google|play store|ios|iphone|ipad|apple|app store|windows|mac|adobe|acrobat|word|whatsapp|chrome)\b/i,
  /أندرويد|آيفون|ايفون|آيباد|ويندوز|جوجل|قوقل|أبل|آبل|أدوبي|واتساب/,
  /\b(official|certified|legally|guarantee|scan|ocr|ai)\b/i,
  /رسمي|معتمد|قانوني|نضمن|مضمون/,
];

describe.each(languages)('store texts, %s', (language) => {
  const fields = fieldsOf(language);

  it('has every field, with the limit of the store', () => {
    expect(Object.fromEntries(fields.map((f) => [f.field, `${f.limit} ${f.unit}`]))).toEqual(LIMITS);
  });

  it.each(fields)('$field fits and holds nothing that is refused', (field) => {
    expect(field.value.trim()).toBe(field.value);
    expect(lengthOf(field)).toBeGreaterThan(5);
    expect(lengthOf(field)).toBeLessThanOrEqual(field.limit);
    for (const words of REFUSED) expect(field.value).not.toMatch(words);
    expect(field.value).not.toMatch(/\p{Extended_Pictographic}|[★☆✓✔!！]|\.\.|__/u);
    if (field.field !== 'description') expect(field.value).not.toContain('\n');
  });

  it('gives keywords the way Apple reads them', () => {
    const value = (name: string) => fields.find((f) => f.field === name)!.value;
    const words = value('keywords (Apple)').split(',');
    expect(words.every((word) => word === word.trim() && word.length > 0)).toBe(true);
    expect(new Set(words).size).toBe(words.length);
    // What the name and the subtitle hold is found anyway.
    const known = `${value('name')} ${value('subtitle (Apple)')}`.toLowerCase().split(/[\s,]+/);
    expect(words.filter((word) => known.includes(word))).toEqual([]);
  });
});

it('the notes for the reviewer fit', () => {
  const notes = /## Notes for the reviewer[\s\S]*?```text\n([\s\S]*?)\n```/.exec(text)![1];
  expect(new TextEncoder().encode(notes).length).toBeLessThan(3600); // room for the devices
});

it('every picture has its alternative text, in both languages', () => {
  const { scenes } = JSON.parse(readFileSync('mobile/store-pictures/scenes.json', 'utf8')) as {
    scenes: { id: string }[];
  };
  const table = text.split('\n### Alternative texts at Google\n')[1].split('\n## ')[0];
  const rows = table
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .slice(2)
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim())
    );
  expect(rows.map(([id]) => id)).toEqual(scenes.map(({ id }) => id));
  for (const [, ...texts] of rows) {
    expect(texts).toHaveLength(2);
    for (const value of texts) {
      expect([...value].length).toBeGreaterThan(20);
      expect([...value].length).toBeLessThanOrEqual(140);
      // The reader of the screen already says that it is a picture.
      expect(value).not.toMatch(/^(a |an )?(photo|image|picture|screenshot) of|^(صورة|لقطة)/i);
      for (const words of REFUSED) expect(value).not.toMatch(words);
    }
  }
});
