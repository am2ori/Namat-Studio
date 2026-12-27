import React, { useRef } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  ChevronDown,
  Circle,
  Columns,
  Copy,
  Download,
  Edit3,
  Eraser,
  Feather,
  FileCheck,
  FileText,
  FileUp,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Layers,
  Lock,
  MessageSquare,
  MousePointer,
  PenTool,
  Presentation,
  Printer,
  Redo2,
  RotateCw,
  Save,
  ScrollText,
  Search,
  Share2,
  Sparkles,
  Square,
  Stamp,
  Type,
  Undo2,
  Unlock,
} from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { AppLanguage, AppWorkspaceTab, PageViewMode, ToolType } from '../types/pdf';
import { getPlatform } from '../platform';
import { useNeedsOwnRow } from '../hooks/useNeedsOwnRow';
import { scrollSideways } from '../services/scrollSideways';
import type { MenuId } from './AppMenuBar';

/** Everything the toolbar can do. The toolbar only calls these; it knows nothing about how they work. */
export interface WorkspaceToolbarActions {
  setActiveTab: (tab: AppWorkspaceTab) => void;
  setActiveTool: (tool: ToolType) => void;
  setViewMode: (mode: PageViewMode) => void;
  /** "Type anywhere": switches to the edit tab with the text tool. */
  fillAnywhere: () => void;
  toggleSearch: () => void;
  openPageText: () => void;
  rotateCurrentPage: () => void;
  print: () => void;
  openSignature: () => void;
  openStamp: () => void;
  quickInsert: (kind: 'check' | 'cross' | 'date') => void;
  pickImage: () => void;
  undo: () => void;
  redo: () => void;
  startSlideshow: () => void;
  toggleViewOnlyLock: () => void;
  openFile: () => void;
  saveOverwrite: () => void;
  saveAs: () => void;
  saveCopy: () => void;
  exportFlattened: () => void;
  sharePdf: () => void;
  exportPagePng: () => void;
}

interface WorkspaceToolbarProps {
  lang: AppLanguage;
  activeTab: AppWorkspaceTab;
  activeTool: ToolType;
  pageViewMode: PageViewMode;
  isViewOnlyLocked: boolean;
  showSearchBar: boolean;
  canUndo: boolean;
  canRedo: boolean;
  isExporting: boolean;
  /** Which dropdown is open. Owned by the parent because the menu bar shares it. */
  openMenuId: MenuId | null;
  setOpenMenuId: React.Dispatch<React.SetStateAction<MenuId | null>>;
  actions: WorkspaceToolbarActions;
}

/**
 * The toolbar under the menu bar: mode pills (read / edit / pages / tools), the tools of the
 * current mode, and the primary actions (slideshow, lock, open, save with its dropdown).
 * When the tools do not fit between the other two, they get a row of their own, so that all of them are in sight.
 */
export function WorkspaceToolbar({
  lang,
  activeTab,
  activeTool,
  pageViewMode,
  isViewOnlyLocked,
  showSearchBar,
  canUndo,
  canRedo,
  isExporting,
  openMenuId,
  setOpenMenuId,
  actions,
}: WorkspaceToolbarProps) {
  const t = getTranslations(lang);
  const barRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const ownRow = useNeedsOwnRow(barRef, toolsRef);

  return (
    <div
      ref={barRef}
      data-testid="workspace-toolbar"
      className={`bg-white dark:bg-[#14161D] border-b border-stone-200 dark:border-white/10 px-2 sm:px-2.5 py-1 flex flex-wrap ${ownRow ? '' : 'md:flex-nowrap'} items-center justify-between gap-1.5 sm:gap-2 z-30 shadow-sm shrink-0 select-none cursor-default`}
    >
      {/* Left/Start: Compact Mode Switcher Pills */}
      {!isViewOnlyLocked ? (
        <div className="order-1 flex items-center bg-stone-100 dark:bg-[#0B0C0F] p-0.5 rounded-xl border border-stone-200/80 dark:border-white/10 shrink-0">
          {[
            { id: 'read', label: t.tabRead, icon: BookOpen },
            { id: 'edit', label: t.tabEdit, icon: Edit3 },
            { id: 'pages', label: t.tabPages, icon: Layers },
            { id: 'tools', label: t.tabTools, icon: Sparkles },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                title={tab.label}
                aria-label={tab.label}
                aria-pressed={active}
                onClick={() => actions.setActiveTab(tab.id as AppWorkspaceTab)}
                className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                  active
                    ? 'bg-[#E11D48] text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#111216] dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className={active ? 'inline' : 'hidden sm:inline'}>{tab.label}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="order-1 flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-extrabold whitespace-nowrap shrink-0">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>{t.btnLockView}</span>
        </div>
      )}

      {/* Center: the tools of the mode. On phones (< 768px) always one row of their own that a thumb scrolls. */}
      <div
        onWheel={scrollSideways}
        className={`order-3 basis-full w-full flex items-center overflow-x-auto no-scrollbar pt-1 py-0.5 border-t border-stone-200/70 dark:border-white/10 min-w-0 flex-1 ${
          ownRow ? '' : 'md:order-2 md:basis-auto md:w-auto md:pt-0 md:border-t-0'
        }`}
      >
        {/* Centred when there is room; when the tools overflow, the row starts at the edge and scrolls.
            (justify-center on an overflowing row cuts off the buttons on the side scrolling cannot reach.) */}
        <div
          ref={toolsRef}
          className={`flex items-center gap-1 mx-auto ${ownRow ? 'md:flex-wrap md:justify-center' : ''}`}
        >
          {(activeTab === 'read' || isViewOnlyLocked) && (
            <>
              {/* Page Layout Switcher Pills (Continuous Scroll / Single / Two-Page) */}
              <div className="flex items-center bg-stone-100 dark:bg-[#0B0C0F] p-0.5 rounded-xl shrink-0">
                <button
                  type="button"
                  aria-pressed={pageViewMode === 'continuous'}
                  onClick={() => actions.setViewMode('continuous')}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap transition ${
                    pageViewMode === 'continuous'
                      ? 'bg-white dark:bg-[#14161D] text-[#E11D48] dark:text-rose-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                  title={t.continuousScroll}
                >
                  <ScrollText className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'تمرير مستمر' : 'Continuous'}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={pageViewMode === 'single'}
                  onClick={() => actions.setViewMode('single')}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap transition ${
                    pageViewMode === 'single'
                      ? 'bg-white dark:bg-[#14161D] text-[#E11D48] dark:text-rose-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                  title={t.singlePageView}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'صفحة 1' : 'Single'}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={pageViewMode === 'two-page'}
                  onClick={() => actions.setViewMode('two-page')}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap transition ${
                    pageViewMode === 'two-page'
                      ? 'bg-white dark:bg-[#14161D] text-[#E11D48] dark:text-rose-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                  title={t.twoPageView}
                >
                  <Columns className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'صفحتان' : '2-Page'}</span>
                </button>
              </div>

              {!isViewOnlyLocked && (
                <button
                  type="button"
                  onClick={actions.fillAnywhere}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-stone-100 hover:bg-stone-200/80 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-800 dark:text-slate-100 border border-stone-200/80 dark:border-white/10 text-xs font-bold whitespace-nowrap shrink-0 transition"
                >
                  <Type className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{t.btnFillAnywhere}</span>
                </button>
              )}

              <button
                type="button"
                aria-pressed={showSearchBar}
                onClick={actions.toggleSearch}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition ${
                  showSearchBar
                    ? 'bg-[#E11D48] text-white'
                    : 'bg-stone-100 dark:bg-white/5 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>{t.btnSearch}</span>
              </button>

              <button
                type="button"
                onClick={actions.openPageText}
                className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-200 whitespace-nowrap shrink-0 transition"
              >
                <Copy className="w-3.5 h-3.5 text-blue-600" />
                <span>{t.btnCopyText}</span>
              </button>

              <button
                type="button"
                onClick={actions.rotateCurrentPage}
                className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-200 whitespace-nowrap shrink-0 transition"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>{t.btnRotate}</span>
              </button>

              <button
                type="button"
                onClick={actions.print}
                className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-200 whitespace-nowrap shrink-0 transition"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{t.btnPrint}</span>
              </button>
            </>
          )}

          {activeTab === 'edit' && !isViewOnlyLocked && (
            <>
              <button
                type="button"
                aria-pressed={activeTool === 'select'}
                onClick={() => actions.setActiveTool('select')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                  activeTool === 'select'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <MousePointer className="w-3.5 h-3.5" />
                <span>{t.toolSelect}</span>
              </button>

              <button
                type="button"
                aria-pressed={activeTool === 'hand'}
                onClick={() => actions.setActiveTool('hand')}
                className={`flex items-center gap-1 px-2 py-1 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition ${
                  activeTool === 'hand'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
                title={t.toolHand}
              >
                <Hand className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                aria-pressed={activeTool === 'text'}
                onClick={() => actions.setActiveTool('text')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                  activeTool === 'text'
                    ? 'bg-blue-600 text-white'
                    : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                }`}
              >
                <Type className="w-3.5 h-3.5" />
                <span>{t.toolText}</span>
              </button>

              <button
                type="button"
                onClick={actions.openSignature}
                className="flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 whitespace-nowrap shrink-0 transition"
              >
                <Feather className="w-3.5 h-3.5" />
                <span>{t.toolSignature}</span>
              </button>

              <button
                type="button"
                onClick={actions.openStamp}
                className="flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 whitespace-nowrap shrink-0 transition"
              >
                <Stamp className="w-3.5 h-3.5" />
                <span>{t.toolStamp}</span>
              </button>

              <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl shrink-0">
                <button
                  type="button"
                  onClick={() => actions.quickInsert('check')}
                  title={lang === 'ar' ? 'أضف علامة صح' : 'Add a check mark'}
                  className="px-2 py-0.5 rounded-lg hover:bg-emerald-100 text-emerald-600 font-black text-xs whitespace-nowrap"
                >
                  ✓
                </button>
                <button
                  type="button"
                  onClick={() => actions.quickInsert('cross')}
                  title={lang === 'ar' ? 'أضف علامة خطأ' : 'Add a cross mark'}
                  className="px-2 py-0.5 rounded-lg hover:bg-red-100 text-red-600 font-black text-xs whitespace-nowrap"
                >
                  ✗
                </button>
                <button
                  type="button"
                  onClick={() => actions.quickInsert('date')}
                  title={lang === 'ar' ? 'أضف تاريخ اليوم' : "Add today's date"}
                  aria-label={lang === 'ar' ? 'أضف تاريخ اليوم' : "Add today's date"}
                  className="px-2 py-0.5 rounded-lg hover:bg-blue-100 text-blue-600 font-bold text-xs flex items-center gap-1 whitespace-nowrap"
                >
                  <Calendar className="w-3 h-3" />
                </button>
              </div>

              <button
                type="button"
                aria-pressed={activeTool === 'highlight'}
                onClick={() => actions.setActiveTool('highlight')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                  activeTool === 'highlight'
                    ? 'bg-amber-400 text-slate-900'
                    : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                }`}
              >
                <Highlighter className="w-3.5 h-3.5" />
                <span>{t.toolHighlight}</span>
              </button>

              <button
                type="button"
                aria-pressed={activeTool === 'pen'}
                onClick={() => actions.setActiveTool('pen')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                  activeTool === 'pen'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                <span>{t.toolPen}</span>
              </button>

              <button
                type="button"
                aria-pressed={activeTool === 'whiteout'}
                onClick={() => actions.setActiveTool('whiteout')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                  activeTool === 'whiteout'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>{t.toolWhiteout}</span>
              </button>

              <button
                type="button"
                aria-pressed={activeTool === 'note'}
                onClick={() => actions.setActiveTool('note')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition ${
                  activeTool === 'note'
                    ? 'bg-yellow-400 text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>{t.toolNote}</span>
              </button>

              <button
                type="button"
                onClick={actions.pickImage}
                className="flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0 transition"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{t.toolImage}</span>
              </button>

              <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl shrink-0">
                <button
                  type="button"
                  aria-pressed={activeTool === 'rect'}
                  onClick={() => actions.setActiveTool('rect')}
                  title={lang === 'ar' ? 'مستطيل' : 'Rectangle'}
                  aria-label={lang === 'ar' ? 'مستطيل' : 'Rectangle'}
                  className={`p-1 rounded-lg ${
                    activeTool === 'rect' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Square className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-pressed={activeTool === 'circle'}
                  onClick={() => actions.setActiveTool('circle')}
                  title={lang === 'ar' ? 'دائرة' : 'Circle'}
                  aria-label={lang === 'ar' ? 'دائرة' : 'Circle'}
                  className={`p-1 rounded-lg ${
                    activeTool === 'circle' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Circle className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-pressed={activeTool === 'arrow'}
                  onClick={() => actions.setActiveTool('arrow')}
                  title={lang === 'ar' ? 'سهم' : 'Arrow'}
                  aria-label={lang === 'ar' ? 'سهم' : 'Arrow'}
                  className={`p-1 rounded-lg ${
                    activeTool === 'arrow' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}

          {(activeTab === 'edit' || activeTab === 'pages') && !isViewOnlyLocked && (
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                disabled={!canUndo}
                onClick={actions.undo}
                aria-label={t.btnUndo}
                title={`${t.btnUndo} (Ctrl+Z)`}
                className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-35"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={actions.redo}
                aria-label={t.btnRedo}
                title={`${t.btnRedo} (Ctrl+Y)`}
                className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-35"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right/End: Primary Actions (Slideshow F5 + Lock View-Only + Open + Multi-Save Split Button) */}
      <div className={`order-2 ${ownRow ? '' : 'md:order-3'} flex items-center gap-1 sm:gap-1.5 shrink-0`}>
        {/* Slideshow Button */}
        <button
          type="button"
          onClick={actions.startSlideshow}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200/80 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-800 dark:text-slate-100 border border-stone-200/80 dark:border-white/10 font-bold text-xs whitespace-nowrap transition"
          title={t.startSlideshow}
        >
          <Presentation className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" />
          <span className="hidden sm:inline">{t.btnSlideshow}</span>
        </button>

        {/* Lock View-Only */}
        <button
          type="button"
          onClick={actions.toggleViewOnlyLock}
          className={`p-1.5 rounded-xl font-extrabold text-xs transition shrink-0 ${
            isViewOnlyLocked
              ? 'bg-amber-500 text-white'
              : 'bg-stone-100 hover:bg-stone-200/80 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-700 dark:text-slate-200 border border-stone-200/80 dark:border-white/10'
          }`}
          title={isViewOnlyLocked ? t.btnLockView : t.btnUnlocked}
        >
          {isViewOnlyLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
        </button>

        {/* Open File */}
        <button
          type="button"
          onClick={actions.openFile}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200/80 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-800 dark:text-slate-100 border border-stone-200/80 dark:border-white/10 font-bold text-xs whitespace-nowrap transition shrink-0"
        >
          <FileUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="hidden sm:inline">{t.btnOpen}</span>
        </button>

        {/* Split Save Button + Save Options Dropdown */}
        <div className="relative flex items-center shrink-0" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            disabled={isExporting}
            onClick={actions.saveOverwrite}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-s-xl bg-[#E11D48] hover:bg-[#BE123C] text-white font-extrabold text-xs whitespace-nowrap shadow-sm transition"
            title={t.saveOverwrite}
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span>{t.btnSave}</span>
          </button>
          <button
            type="button"
            onClick={() => setOpenMenuId((prev) => (prev === 'saveDropdown' ? null : 'saveDropdown'))}
            className="px-1.5 py-1.5 rounded-e-xl bg-[#E11D48] hover:bg-[#BE123C] text-white border-s border-rose-400/40 transition"
            title={t.btnSaveOptions}
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>

          {openMenuId === 'saveDropdown' && (
            <div className="absolute top-full mt-1 end-0 w-72 sm:w-80 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 py-1.5 z-50">
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  actions.saveOverwrite();
                }}
                className="w-full px-3.5 py-2 text-start hover:bg-emerald-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-extrabold text-emerald-700 dark:text-emerald-400 text-xs whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  <Save className="w-4 h-4 shrink-0" />
                  <span>{t.saveOverwrite}</span>
                </span>
                <span className="text-[10px] font-mono shrink-0">Ctrl+S</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  actions.saveAs();
                }}
                className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold text-xs whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  <FileCheck className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>{t.saveAs}</span>
                </span>
                <span className="text-[10px] text-slate-400 font-mono shrink-0">Ctrl+Shift+S</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  actions.saveCopy();
                }}
                className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold text-xs whitespace-nowrap"
              >
                <Download className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>{t.saveCopy}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  actions.exportFlattened();
                }}
                className="w-full px-3.5 py-2 text-start hover:bg-rose-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold text-rose-700 dark:text-rose-300 text-xs whitespace-nowrap"
              >
                <FileCheck className="w-4 h-4 text-[#E11D48] shrink-0" />
                <span>{t.exportFlattened}</span>
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  actions.exportPagePng();
                }}
                className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold text-xs whitespace-nowrap"
              >
                <ImageIcon className="w-4 h-4 text-purple-600 shrink-0" />
                <span>{t.exportPagePng}</span>
              </button>
            </div>
          )}
        </div>

        {/* Native Mobile Share Sheet Button (iOS / Android PWA & mobile-native) */}
        {getPlatform().canShareFiles() && (
          <button
            type="button"
            data-testid="toolbar-share-btn"
            disabled={isExporting}
            onClick={actions.sharePdf}
            title={t.sharePdf}
            aria-label={t.btnShare}
            className="flex md:hidden items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-extrabold text-xs whitespace-nowrap shadow-sm transition shrink-0"
          >
            <Share2 className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{t.btnShare}</span>
          </button>
        )}
      </div>
    </div>
  );
}
