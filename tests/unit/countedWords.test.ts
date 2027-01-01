import { describe, expect, it } from 'vitest';
import {
  countedOpenDocuments,
  countedPages,
  foundFields,
  mergedFiles,
  openedFiles,
  unsavedInFiles,
} from '../../src/services/countedWords';

const COUNTS = [1, 2, 5, 11];

describe('counted words', () => {
  it('gives the noun the form Arabic has for the count', () => {
    expect(COUNTS.map((n) => countedPages(n, 'ar'))).toEqual(['صفحة واحدة', 'صفحتان', '5 صفحات', '11 صفحة']);
    expect(COUNTS.map((n) => countedOpenDocuments(n, 'ar'))).toEqual([
      'مستند واحد مفتوح',
      'مستندان مفتوحان',
      '5 مستندات مفتوحة',
      '11 مستندًا مفتوحًا',
    ]);
    expect(COUNTS.map((n) => mergedFiles(n, 'ar'))).toEqual([
      'تم دمج ملف واحد بنجاح',
      'تم دمج ملفين بنجاح',
      'تم دمج 5 ملفات بنجاح',
      'تم دمج 11 ملفًا بنجاح',
    ]);
    expect(COUNTS.map((n) => foundFields(n, 'ar'))).toEqual([
      'تم اكتشاف حقل تفاعلي واحد للتعبئة المباشرة',
      'تم اكتشاف حقلين تفاعليين للتعبئة المباشرة',
      'تم اكتشاف 5 حقول تفاعلية للتعبئة المباشرة',
      'تم اكتشاف 11 حقلًا تفاعليًا للتعبئة المباشرة',
    ]);
    // Asked only about two files and more: one is named in a sentence of its own.
    expect([2, 5, 11].map((n) => unsavedInFiles(n, '«أ»', 'ar').split(' تعديلات')[0])).toEqual([
      'في ملفين',
      'في 5 ملفات',
      'في 11 ملفًا',
    ]);
  });

  it('and in English', () => {
    expect(COUNTS.map((n) => countedPages(n, 'en'))).toEqual(['1 page', '2 pages', '5 pages', '11 pages']);
    expect(countedOpenDocuments(1, 'en')).toBe('1 document open');
    expect(mergedFiles(1, 'en')).toBe('Merged 1 PDF file');
    expect(openedFiles(2, 'ar')).toBe('تم فتح ملفين في تبويبات');
    expect(openedFiles(11, 'ar')).toBe('تم فتح 11 ملفًا في تبويبات');
    expect(openedFiles(2, 'en')).toBe('Opened 2 PDF files in tabs');
    expect(foundFields(1, 'en')).toBe('Found 1 form field to fill in');
  });
});
