import { createElement, useCallback, useState, type MouseEvent } from 'react';
import {
  Copy,
  FilePlus2,
  Highlighter,
  Strikethrough,
  Underline,
  MessageSquare,
  RotateCw,
  Trash2,
  Type,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Scan,
  ArrowRightCircle,
} from 'lucide-react';
import type { ContextMenuItem, ContextMenuState } from '../components/ContextMenu';
import type { PageContextMenuPayload } from '../components/PdfPageWorkspace';
import type { DocumentSession } from './useDocumentSession';
import type { useAnnotationActions } from './useAnnotationActions';
import type { usePageOperations } from './usePageOperations';
import { showToast, uiActions } from '../state/uiStore';
import type { AppLanguage, PdfAnnotation } from '../types/pdf';

interface ContextMenusDeps {
  lang: AppLanguage;
  isViewOnlyLocked: boolean;
  session: DocumentSession;
  annotationOps: ReturnType<typeof useAnnotationActions>;
  pageOps: ReturnType<typeof usePageOperations>;
}

/** Builds right-click context menus for PDF pages, thumbnails, and document tabs (Phase 4.3). */
export function useContextMenus({
  lang,
  isViewOnlyLocked,
  session,
  annotationOps,
  pageOps,
}: ContextMenusDeps) {
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const closeContextMenu = useCallback(() => setContextMenu(null), []);

  const openPageContextMenu = useCallback(
    (payload: PageContextMenuPayload) => {
      const { clientX, clientY, pageNumber, normalizedPoint, selectedText, selectionRects } = payload;
      const items: ContextMenuItem[] = [];

      if (selectedText) {
        items.push({
          id: 'copy-selection',
          label: lang === 'ar' ? 'نسخ النص المحدد' : 'Copy Selected Text',
          icon: createElement(Copy, { className: 'w-3.5 h-3.5' }),
          shortcut: 'Ctrl+C',
          onSelect: () => {
            navigator.clipboard?.writeText(selectedText).catch(() => {});
            showToast(lang === 'ar' ? 'تم نسخ النص ✓' : 'Copied to clipboard ✓');
          },
        });

        if (!isViewOnlyLocked && selectionRects.length > 0) {
          items.push({
            id: 'highlight-selection',
            label: lang === 'ar' ? 'تمييز النص المحدد' : 'Highlight Selection',
            icon: createElement(Highlighter, { className: 'w-3.5 h-3.5 text-amber-500' }),
            onSelect: () => {
              uiActions.setActiveTab('edit');
              selectionRects.forEach((box, idx) => {
                const ann: PdfAnnotation = {
                  id: `ann_${Date.now()}_${idx}`,
                  pageNumber,
                  type: 'highlight',
                  x: box.x,
                  y: box.y,
                  width: box.width,
                  height: box.height,
                  color: '#facc15',
                  opacity: 0.38,
                  strokeWidth: 2,
                  fontSize: 16,
                  createdAt: Date.now() + idx,
                };
                annotationOps.handleAddAnnotation(ann);
              });
              window.getSelection()?.removeAllRanges();
            },
          });
        }

        if (!isViewOnlyLocked && selectionRects.length > 0) {
          items.push({
            id: 'underline-selection',
            label: lang === 'ar' ? 'تسطير النص المحدد' : 'Underline Selection',
            icon: createElement(Underline, { className: 'w-3.5 h-3.5 text-rose-600' }),
            onSelect: () => {
              uiActions.setActiveTab('edit');
              selectionRects.forEach((box, idx) => {
                annotationOps.handleAddAnnotation({
                  id: `ann_${Date.now()}_u${idx}`,
                  pageNumber,
                  type: 'highlight',
                  markStyle: 'underline',
                  x: box.x,
                  y: box.y,
                  width: box.width,
                  height: box.height,
                  color: '#dc2626',
                  opacity: 1,
                  strokeWidth: 2,
                  fontSize: 16,
                  createdAt: Date.now() + idx,
                });
              });
              window.getSelection()?.removeAllRanges();
            },
          });
          items.push({
            id: 'strike-selection',
            label: lang === 'ar' ? 'شطب النص المحدد' : 'Strikethrough Selection',
            icon: createElement(Strikethrough, { className: 'w-3.5 h-3.5 text-rose-600' }),
            onSelect: () => {
              uiActions.setActiveTab('edit');
              selectionRects.forEach((box, idx) => {
                annotationOps.handleAddAnnotation({
                  id: `ann_${Date.now()}_s${idx}`,
                  pageNumber,
                  type: 'highlight',
                  markStyle: 'strikeout',
                  x: box.x,
                  y: box.y,
                  width: box.width,
                  height: box.height,
                  color: '#dc2626',
                  opacity: 1,
                  strokeWidth: 2,
                  fontSize: 16,
                  createdAt: Date.now() + idx,
                });
              });
              window.getSelection()?.removeAllRanges();
            },
          });
        }
      }

      if (!isViewOnlyLocked) {
        items.push({
          id: 'add-text',
          label: lang === 'ar' ? 'إضافة نص هنا' : 'Add Text Here',
          icon: createElement(Type, { className: 'w-3.5 h-3.5 text-blue-600' }),
          dividerBefore: items.length > 0,
          onSelect: () => {
            uiActions.setActiveTab('edit');
            const w = 0.32;
            const h = 0.055;
            const ann: PdfAnnotation = {
              id: `ann_${Date.now()}`,
              pageNumber,
              type: 'text',
              x: Math.max(0.02, Math.min(1 - w - 0.02, normalizedPoint.x - w / 2)),
              y: Math.max(0.02, Math.min(1 - h - 0.02, normalizedPoint.y - h / 2)),
              width: w,
              height: h,
              color: '#0f172a',
              backgroundColor: 'transparent',
              opacity: 1,
              strokeWidth: 2,
              fontSize: 16,
              text: '',
              createdAt: Date.now(),
            };
            annotationOps.handleAddAnnotation(ann);
            session.setSelectedAnnotationId(ann.id);
          },
        });

        items.push({
          id: 'add-note',
          label: lang === 'ar' ? 'إضافة ملاحظة لاصقة' : 'Add Sticky Note',
          icon: createElement(MessageSquare, { className: 'w-3.5 h-3.5 text-amber-500' }),
          onSelect: () => {
            uiActions.setActiveTab('edit');
            const w = 0.34;
            const h = 0.14;
            const ann: PdfAnnotation = {
              id: `ann_${Date.now()}`,
              pageNumber,
              type: 'note',
              x: Math.max(0.02, Math.min(1 - w - 0.02, normalizedPoint.x - w / 2)),
              y: Math.max(0.02, Math.min(1 - h - 0.02, normalizedPoint.y - h / 2)),
              width: w,
              height: h,
              color: '#854d0e',
              backgroundColor: '#fef08a',
              opacity: 0.98,
              strokeWidth: 2,
              fontSize: 14,
              noteTitle: lang === 'ar' ? 'ملاحظة هامة' : 'Important Note',
              text: '',
              createdAt: Date.now(),
            };
            annotationOps.handleAddAnnotation(ann);
            session.setSelectedAnnotationId(ann.id);
          },
        });
      }

      items.push(
        {
          id: 'zoom-in',
          label: lang === 'ar' ? 'تكبير' : 'Zoom In',
          icon: createElement(ZoomIn, { className: 'w-3.5 h-3.5' }),
          shortcut: 'Ctrl++',
          dividerBefore: items.length > 0,
          onSelect: () => session.zoomBy(0.15),
        },
        {
          id: 'zoom-out',
          label: lang === 'ar' ? 'تصغير' : 'Zoom Out',
          icon: createElement(ZoomOut, { className: 'w-3.5 h-3.5' }),
          shortcut: 'Ctrl+-',
          onSelect: () => session.zoomBy(-0.15),
        },
        {
          id: 'fit-width',
          label: lang === 'ar' ? 'ملاءمة العرض' : 'Fit Width',
          icon: createElement(Maximize2, { className: 'w-3.5 h-3.5' }),
          onSelect: () => session.fitWidth(),
        },
        {
          id: 'fit-page',
          label: lang === 'ar' ? 'ملاءمة الصفحة كاملة' : 'Fit Whole Page',
          icon: createElement(Scan, { className: 'w-3.5 h-3.5' }),
          onSelect: () => session.fitPage(),
        }
      );

      if (!isViewOnlyLocked) {
        items.push({
          id: 'rotate-page',
          label: lang === 'ar' ? 'تدوير هذه الصفحة 90°' : 'Rotate Page 90°',
          icon: createElement(RotateCw, { className: 'w-3.5 h-3.5' }),
          dividerBefore: true,
          onSelect: () => void pageOps.handleRotatePage(pageNumber, 90),
        });
      }

      setContextMenu({ x: clientX, y: clientY, items });
    },
    [lang, isViewOnlyLocked, session, annotationOps, pageOps]
  );

  const openThumbnailContextMenu = useCallback(
    (e: MouseEvent, pageNumber: number) => {
      const items: ContextMenuItem[] = [
        {
          id: 'jump-page',
          label: lang === 'ar' ? `الانتقال إلى صفحة ${pageNumber}` : `Go to Page ${pageNumber}`,
          icon: createElement(ArrowRightCircle, { className: 'w-3.5 h-3.5' }),
          onSelect: () => session.jumpToPage(pageNumber),
        },
      ];

      if (!isViewOnlyLocked) {
        items.push(
          {
            id: 'thumb-rotate',
            label: lang === 'ar' ? 'تدوير 90°' : 'Rotate 90°',
            icon: createElement(RotateCw, { className: 'w-3.5 h-3.5' }),
            dividerBefore: true,
            onSelect: () => void pageOps.handleRotatePage(pageNumber, 90),
          },
          {
            id: 'thumb-duplicate',
            label: lang === 'ar' ? 'تكرار الصفحة' : 'Duplicate Page',
            icon: createElement(Copy, { className: 'w-3.5 h-3.5' }),
            onSelect: () => void pageOps.handleDuplicatePage(pageNumber),
          },
          {
            id: 'thumb-insert-blank',
            label: lang === 'ar' ? 'إدراج صفحة فارغة بعدها' : 'Insert Blank Page After',
            icon: createElement(FilePlus2, { className: 'w-3.5 h-3.5' }),
            onSelect: () => void pageOps.handleInsertBlankPage(pageNumber),
          },
          {
            id: 'thumb-delete',
            label: lang === 'ar' ? 'حذف الصفحة' : 'Delete Page',
            icon: createElement(Trash2, { className: 'w-3.5 h-3.5' }),
            danger: true,
            disabled: session.totalPages <= 1,
            dividerBefore: true,
            onSelect: () => void pageOps.handleDeletePage(pageNumber),
          }
        );
      }

      setContextMenu({ x: e.clientX, y: e.clientY, items });
    },
    [lang, isViewOnlyLocked, session, pageOps]
  );

  const openTabContextMenu = useCallback(
    (e: MouseEvent, tabId: string) => {
      const items: ContextMenuItem[] = [
        {
          id: 'tab-close',
          label: lang === 'ar' ? 'إغلاق التبويب' : 'Close Tab',
          icon: createElement(X, { className: 'w-3.5 h-3.5' }),
          onSelect: () => void session.handleCloseDocumentTab(null, tabId),
        },
        {
          id: 'tab-close-others',
          label: lang === 'ar' ? 'إغلاق التبويبات الأخرى' : 'Close Other Tabs',
          icon: createElement(XCircle, { className: 'w-3.5 h-3.5' }),
          disabled: session.openDocs.length <= 1,
          onSelect: () => void session.handleCloseOtherTabs(tabId),
        },
      ];
      setContextMenu({ x: e.clientX, y: e.clientY, items });
    },
    [lang, session]
  );

  return {
    contextMenu,
    closeContextMenu,
    openPageContextMenu,
    openThumbnailContextMenu,
    openTabContextMenu,
  };
}
