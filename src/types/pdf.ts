import type { PdfContent } from '../services/pdfContent';
import type { WritableFileHandle } from '../platform/types';
import type { History } from '../state/history';

export type AppLanguage = 'ar' | 'en';

export type PageViewMode =
  | 'continuous' // التمرير المستمر لجميع الصفحات تحت بعضها
  | 'single' // عرض صفحة واحدة
  | 'two-page'; // عرض صفحتين متقابلتين كالكتاب

export type ToolType =
  | 'hand' // تصفح وتحريك الورقة
  | 'select' // تحديد وتحريك العناصر
  | 'text' // إضافة نص
  | 'highlight' // تظليل نص
  | 'pen' // قلم رسم حر
  | 'whiteout' // مبيض / طمس وتغطية نص قديم
  | 'rect' // مستطيل / إطار
  | 'circle' // دائرة
  | 'arrow' // سهم إشارة
  | 'note' // ملاحظة لاصقة
  | 'signature' // توقيع إلكتروني
  | 'stamp' // ختم رسمي
  | 'image'; // إدراج صورة

export type AppWorkspaceTab =
  | 'read' // قراءة وتعبئة النماذج
  | 'edit' // تعديل وتوقيع
  | 'pages' // ترتيب ودمج الصفحات
  | 'tools'; // أدوات ذكية وحفظ

export interface NormalizedPoint {
  x: number; // 0 to 1 relative to page width
  y: number; // 0 to 1 relative to page height
}

export interface PdfAnnotation {
  id: string;
  pageNumber: number; // 1-based page number
  type: Exclude<ToolType, 'hand' | 'select'>;
  // Normalized bounding box (0..1 relative to page width/height)
  x: number;
  y: number;
  width: number;
  height: number;
  // Styling
  color: string;
  backgroundColor?: string;
  opacity: number;
  strokeWidth: number;
  fontSize: number;
  // Content
  text?: string;
  noteTitle?: string;
  imageDataUrl?: string; // Used for signature, stamp, or uploaded image
  // Pen / highlight: the stroke path. Arrow: [start, end]. They move and scale with the box above
  // (see services/annotationGeometry). Arrows saved by older versions have none.
  points?: NormalizedPoint[];
  /** Text-selection marks: a plain highlight (default), an underline or a strikethrough line. */
  markStyle?: 'underline' | 'strikeout';
  createdAt: number;
}

export interface PdfFormFieldOption {
  exportValue: string;
  displayValue: string;
}

export interface PdfFormField {
  id: string;
  fieldName: string;
  label?: string;
  pageNumber: number; // 1-based page number
  fieldType: 'text' | 'checkbox' | 'radio' | 'select';
  // Normalized bounding box (0..1 relative to visual page width/height)
  x: number;
  y: number;
  width: number;
  height: number;
  // Current value (string for text/select, boolean for checkbox/radio)
  value: string | boolean;
  defaultValue?: string | boolean;
  exportValue?: string;
  radioButtonValue?: string;
  options?: PdfFormFieldOption[];
  multiline?: boolean;
  readOnly?: boolean;
  required?: boolean;
  maxLen?: number;
  comb?: boolean;
  fontSize?: number;
  textAlignment?: 'left' | 'center' | 'right';
  /**
   * How far the field's words are turned on the screen, clockwise: the turn of the page less the box's own (`/MK /R`).
   * Other programs write them that way, along the page.
   */
  turn?: 0 | 90 | 180 | 270;
  /** Boxes with the same group are one field of the form: one answer, shown in each of them. */
  group?: string;
  /** A list that takes several answers: `value` then holds the chosen values, one to a line. */
  multiple?: boolean;
  /** Worked out from other fields by one of the standard calculations (`services/calculations`). */
  calculation?: import('../services/calculations').Calculation;
  calculationOrder?: number;
  numberFormat?: import('../services/calculations').NumberFormat;
  /** The form calculates it with a script of its own, which is not run: the person fills it and checks it. */
  calculatedElsewhere?: boolean;
}

export interface WatermarkSettings {
  enabled: boolean;
  text: string;
  color: string;
  opacity: number;
  fontSize: number;
  diagonal: boolean;
}

export interface PageNumberSettings {
  enabled: boolean;
  position: 'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-center';
  format: 'arabic' | 'english' | 'numeric'; // 'صفحة 1 من 5', 'Page 1 of 5', '1 / 5'; up to 2.2.6 without 'english'
}

export interface PdfDocumentMetadata {
  title: string;
  author: string;
  subject: string;
  keywords: string;
}

export interface SearchMatch {
  pageNumber: number;
  snippet: string;
  /** 0-based index of this occurrence within `pageNumber` (Phase 4.2). */
  occurrenceIndexInPage?: number;
  /** Where the hit sits inside `snippet` (character offsets, end exclusive); absent when it cannot be told. */
  snippetHighlight?: { start: number; end: number };
}

/** What undo can restore: the PDF itself (page operations replace it) and the edits drawn on it. */
export interface DocSnapshot {
  /** An array, or on phones the native copy the document is read from. Never a blob: see `KeptSnapshot`. */
  pdfBytes: PdfContent;
  annotations: PdfAnnotation[];
  formFields: PdfFormField[];
}

/** Everything the user can change in a document. */
export interface DocEdits extends DocSnapshot {
  watermark: WatermarkSettings;
  pageNumbers: PageNumberSettings;
  metadata: PdfDocumentMetadata;
}

/** A state that may not be on the screen: its bytes may be parked outside the page's memory. */
export type KeptSnapshot = Omit<DocSnapshot, 'pdfBytes'> & { pdfBytes: PdfContent };
export type KeptEdits = Omit<DocEdits, 'pdfBytes'> & { pdfBytes: PdfContent };

export interface OpenPdfDocumentTab {
  id: string;
  fileName: string;
  desktopFilePath?: string;
  fileHandle?: WritableFileHandle;
  pdfBytes: PdfContent;
  currentPage: number;
  totalPages: number;
  annotations: PdfAnnotation[];
  formFields: PdfFormField[];
  /** Undo / redo history of this document (annotations, form fields and page operations). */
  history: History<KeptSnapshot>;
  watermark: WatermarkSettings;
  pageNumbers: PageNumberSettings;
  metadata: PdfDocumentMetadata;
  /** `editSignature()` of the state when the tab was opened or last saved; differs => unsaved changes. */
  savedSignature?: string;
  /** The document itself was written from this tab (a share or a copy is no such thing). */
  savedHere?: boolean;
  /** That state itself: what stays in "Recent files" when the tab is closed without saving. */
  savedState: KeptEdits;
  /** Fingerprint of the file at `desktopFilePath` when it was read or written here. */
  diskFingerprint?: string;
  /** What a file that asks for a password allows, as PDF.js tells it: kept when it is locked again. */
  permissions?: number[] | null;
  /** The file carries a certificate's signature that a save over it would break: asked before the first one. */
  signed?: boolean;
  /** In-memory password for encrypted PDFs opened during this session; never persisted to disk. */
  password?: string;
  /**
   * Phones: the version (`versionOf`) of the pages that the file at `desktopFilePath` holds, where it can be opened
   * again later. While the tab shows those, "Recent files" keeps no copy of them.
   */
  contentInFile?: number;
  /**
   * A save over the file that its app has not confirmed: the fingerprint of what was handed over, and the edit
   * signature of the state it came from. A file that holds exactly that is our own save.
   */
  unconfirmedSave?: { fingerprint: string; signature: string };
}

export interface RecentPdfFileRecord {
  id: string;
  fileName: string;
  desktopFilePath?: string;
  totalPages: number;
  lastPage: number;
  lastOpenedAt: number;
  /** When the entry was last written, in milliseconds. Phones compare it with the same value in the draft. */
  writtenAt?: number;
  /** Phones, an entry written again from its draft: its pages were changed, so the file itself does not stand in. */
  contentInDraft?: boolean;
  /** Phones: the fingerprint of the content the draft holds for this entry, which then keeps no copy of its own. */
  draftContent?: string;
  fileSize: number;
  thumbnailDataUrl?: string;
  /** Left out where the file itself can be opened again (see `OpenPdfDocumentTab.contentInFile`). */
  pdfBytes?: Uint8Array;
  annotations?: PdfAnnotation[];
  formFields?: PdfFormField[];
  watermark?: WatermarkSettings;
  pageNumbers?: PageNumberSettings;
  metadata?: PdfDocumentMetadata;
  /** The edits above are not in the file itself: the app ended before they were saved. */
  hasUnsavedEdits?: boolean;
  /** Fingerprint of the file on disk that the edits belong to. */
  diskFingerprint?: string;
  /** See `OpenPdfDocumentTab.unconfirmedSave`; `untouched`: nothing was changed since it was handed over. */
  unconfirmedSave?: { fingerprint: string; untouched: boolean };
}

/** A recent file without its (heavy) PDF bytes; what the start screen lists. */
export type RecentPdfFileMeta = Omit<RecentPdfFileRecord, 'pdfBytes'>;
