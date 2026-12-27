import React from 'react';
import {
  Clock,
  Columns,
  Download,
  Eraser,
  Eye,
  Feather,
  FileCheck,
  FileText,
  FolderOpen,
  Globe,
  Highlighter,
  Image as ImageIcon,
  Info,
  Maximize2,
  Minimize2,
  MoveHorizontal,
  Moon,
  PanelRight,
  Plus,
  Presentation,
  Printer,
  Scan,
  Save,
  ScrollText,
  Share2,
  Smartphone,
  Stamp,
  Sun,
  Type,
  X,
} from 'lucide-react';
import { getTranslations } from '../i18n/translations';
import { AppLanguage, PageViewMode, RecentPdfFileMeta } from '../types/pdf';
import { APP_VERSION, APP_AUTHOR, APP_WEBSITE, APP_WEBSITE_LABEL } from '../version';
import { getPlatform, isStandalonePwa } from '../platform';

export type MenuId = 'file' | 'view' | 'edit' | 'saveDropdown';

/** Everything the menus can do. The menu bar only calls these; it knows nothing about how they work. */
export interface AppMenuActions {
  openFile: () => void;
  createBlank: () => void;
  loadSample: () => void;
  saveOverwrite: () => void;
  saveAs: () => void;
  saveCopy: () => void;
  exportFlattened: () => void;
  sharePdf: () => void;
  exportPagePng: () => void;
  print: () => void;
  openRecent: (rec: RecentPdfFileMeta) => void;
  clearRecent: () => Promise<void>;
  closeActiveTab: () => void;
  setViewMode: (mode: PageViewMode) => void;
  fitWidth: () => void;
  fitPage: () => void;
  startSlideshow: () => void;
  toggleFullscreen: () => void;
  toggleSidebar: () => void;
  toggleNightPaper: () => void;
  /** Switches to the edit tab with this tool selected. */
  useTool: (tool: 'text' | 'highlight' | 'whiteout') => void;
  openSignature: () => void;
  openStamp: () => void;
  openAbout: () => void;
  openInstall: () => void;
  toggleLanguage: () => void;
  toggleDarkMode: () => void;
}

interface AppMenuBarProps {
  lang: AppLanguage;
  /** True when a PDF is open: document-specific entries are shown. */
  hasDocument: boolean;
  isViewOnlyLocked: boolean;
  recentFiles: RecentPdfFileMeta[];
  pageViewMode: PageViewMode;
  isFullscreen: boolean;
  darkMode: boolean;
  /** Which dropdown is open. Owned by the parent because the toolbar's save dropdown shares it. */
  openMenuId: MenuId | null;
  setOpenMenuId: React.Dispatch<React.SetStateAction<MenuId | null>>;
  actions: AppMenuActions;
  /** Brand button: back to the start page (recent files, open, new). */
  onGoHome: () => void;
}

/** Top menu bar of the app: File / View / Edit menus, slideshow, about, language, fullscreen, theme. */
export const AppMenuBar: React.FC<AppMenuBarProps> = ({
  lang,
  hasDocument,
  isViewOnlyLocked,
  recentFiles,
  pageViewMode,
  isFullscreen,
  darkMode,
  openMenuId,
  setOpenMenuId,
  actions,
  onGoHome,
}) => {
  const t = getTranslations(lang);

  const platform = getPlatform();
  const canShare = platform.canShareFiles();
  const showInstallBtn = platform.kind === 'browser' && !isStandalonePwa();

  return (
    <nav
      data-testid="app-menu-bar"
      aria-label={t.brandShort}
      className="bg-[#111318] text-slate-100 border-b border-white/10 px-2.5 py-1 pt-safe px-safe flex items-center justify-between gap-2 text-xs z-40 shrink-0 select-none cursor-default"
    >
      <div className="flex items-center gap-1 min-w-0">
        {/* Unified App Icon + Brand + Version Badge (Matches Taskbar & PDF File Icon!) */}
        <button
          type="button"
          data-testid="brand-home"
          aria-current={hasDocument ? undefined : 'page'}
          onClick={() => onGoHome()}
          className="flex items-center gap-1.5 pe-2 ps-1 py-0.5 rounded-lg hover:bg-white/10 transition shrink-0"
          title={`${t.welcomeTitle} v${APP_VERSION}`}
        >
          <img src="/icon.svg" alt={t.brandShort} className="w-5 h-5 rounded-md shadow-sm shrink-0" />
          <span className="font-black text-xs text-white whitespace-nowrap">{t.brandShort}</span>
          <span className="max-[900px]:hidden px-1.5 py-0.2 rounded bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[10px] font-mono font-bold">
            v{APP_VERSION}
          </span>
        </button>

        <div className="h-4 w-px bg-white/10 mx-0.5 shrink-0" />

        {/* FILE MENU */}
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => setOpenMenuId((prev) => (prev === 'file' ? null : 'file'))}
            className={`px-2.5 py-1 rounded-md font-bold whitespace-nowrap transition ${
              openMenuId === 'file' ? 'bg-slate-700 text-white' : 'hover:bg-slate-800 text-slate-200'
            }`}
          >
            {t.menuFile}
          </button>
          {openMenuId === 'file' && (
            <div className="absolute top-full mt-1 start-0 w-72 sm:w-80 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 py-1.5 z-50">
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  actions.openFile();
                }}
                className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  <FolderOpen className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>{t.openPdfFile}</span>
                </span>
                <span className="text-[10px] text-slate-400 font-mono shrink-0">Ctrl+O</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  actions.createBlank();
                }}
                className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  <Plus className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{t.newBlankPdf}</span>
                </span>
                {/* A browser keeps Ctrl+N for its own new window. */}
                {platform.desktop && (
                  <span className="text-[10px] text-slate-400 font-mono shrink-0">Ctrl+N</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  actions.loadSample();
                }}
                className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
              >
                <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>{t.openSampleForm}</span>
              </button>

              {hasDocument && (
                <>
                  <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      actions.saveOverwrite();
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-emerald-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-extrabold text-emerald-700 dark:text-emerald-400 whitespace-nowrap"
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
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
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
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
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
                    className="w-full px-3.5 py-2 text-start hover:bg-rose-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold text-rose-700 dark:text-rose-300 whitespace-nowrap"
                  >
                    <FileCheck className="w-4 h-4 text-[#E11D48] shrink-0" />
                    <span>{t.exportFlattened}</span>
                  </button>

                  {canShare && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        actions.sharePdf();
                      }}
                      className="w-full px-3.5 py-2 text-start hover:bg-emerald-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-extrabold text-emerald-700 dark:text-emerald-400 whitespace-nowrap"
                    >
                      <Share2 className="w-4 h-4 shrink-0" />
                      <span>{t.sharePdf}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      actions.exportPagePng();
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                  >
                    <ImageIcon className="w-4 h-4 text-purple-600 shrink-0" />
                    <span>{t.exportPagePng}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      actions.print();
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2.5">
                      <Printer className="w-4 h-4 text-slate-600 shrink-0" />
                      <span>{t.printDoc}</span>
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono shrink-0">Ctrl+P</span>
                  </button>
                </>
              )}

              {/* Recent Files inside File Menu */}
              <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
              <div className="px-3.5 py-1 flex items-center justify-between text-[11px] font-extrabold text-slate-400">
                <span className="flex items-center gap-1.5">
                  <Clock className="w-3 h-3" />
                  {t.recentFilesTitle}
                </span>
                {recentFiles.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      await actions.clearRecent();
                    }}
                    className="text-red-500 hover:underline text-[10px]"
                  >
                    {t.clearRecentFiles}
                  </button>
                )}
              </div>

              <div className="max-h-44 overflow-y-auto">
                {recentFiles.length === 0 ? (
                  <div className="px-3.5 py-2 text-[11px] text-slate-400">{t.noRecentFiles}</div>
                ) : (
                  recentFiles.slice(0, 8).map((rec) => (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        actions.openRecent(rec);
                      }}
                      className="w-full px-3.5 py-1.5 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs font-bold"
                    >
                      <span className="truncate">{rec.fileName}</span>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {rec.totalPages} {t.pagesUnit}
                      </span>
                    </button>
                  ))
                )}
              </div>

              {hasDocument && (
                <>
                  <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      actions.closeActiveTab();
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2.5">
                      <X className="w-4 h-4 shrink-0" />
                      <span>{t.closeCurrentTab}</span>
                    </span>
                    {platform.desktop && (
                      <span className="text-[10px] text-slate-400 font-mono shrink-0">Ctrl+W</span>
                    )}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* VIEW MENU — Wide w-72 sm:w-80 and whitespace-nowrap so items NEVER wrap or squish! */}
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => setOpenMenuId((prev) => (prev === 'view' ? null : 'view'))}
            className={`px-2.5 py-1 rounded-md font-bold whitespace-nowrap transition ${
              openMenuId === 'view' ? 'bg-slate-700 text-white' : 'hover:bg-slate-800 text-slate-200'
            }`}
          >
            {t.menuView}
          </button>
          {openMenuId === 'view' && (
            <div className="absolute top-full mt-1 start-0 w-72 sm:w-80 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 py-1.5 z-50">
              <div className="px-3.5 py-1 text-[10px] font-extrabold text-slate-400 uppercase whitespace-nowrap">
                {t.viewModeTitle}
              </div>
              <button
                type="button"
                onClick={() => {
                  actions.setViewMode('continuous');
                  setOpenMenuId(null);
                }}
                className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  <ScrollText className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>{t.continuousScroll}</span>
                </span>
                {pageViewMode === 'continuous' && (
                  <span className="text-blue-600 font-black shrink-0">✓</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  actions.setViewMode('single');
                  setOpenMenuId(null);
                }}
                className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>{t.singlePageView}</span>
                </span>
                {pageViewMode === 'single' && <span className="text-blue-600 font-black shrink-0">✓</span>}
              </button>

              <button
                type="button"
                onClick={() => {
                  actions.setViewMode('two-page');
                  setOpenMenuId(null);
                }}
                className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  <Columns className="w-4 h-4 text-purple-600 shrink-0" />
                  <span>{t.twoPageView}</span>
                </span>
                {pageViewMode === 'two-page' && <span className="text-blue-600 font-black shrink-0">✓</span>}
              </button>

              <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

              {hasDocument && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      actions.fitWidth();
                      setOpenMenuId(null);
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2.5">
                      <MoveHorizontal className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{t.fitWidth}</span>
                    </span>
                    <span className="text-[10px] font-mono shrink-0">Ctrl+0</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      actions.fitPage();
                      setOpenMenuId(null);
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                  >
                    <Scan className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{t.fitPage}</span>
                  </button>
                  <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
                </>
              )}

              {hasDocument && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuId(null);
                    actions.startSlideshow();
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-extrabold text-blue-600 whitespace-nowrap"
                >
                  <span className="flex items-center gap-2.5">
                    <Presentation className="w-4 h-4 shrink-0" />
                    <span>{t.startSlideshow}</span>
                  </span>
                  <span className="text-[10px] font-mono shrink-0">F5</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  actions.toggleFullscreen();
                }}
                className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 font-bold whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  <Maximize2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{t.toggleFullscreen}</span>
                </span>
                <span className="text-[10px] font-mono shrink-0">F11</span>
              </button>

              {hasDocument && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      actions.toggleSidebar();
                      setOpenMenuId(null);
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                  >
                    <PanelRight className="w-4 h-4 text-slate-600 shrink-0" />
                    <span>{t.toggleSidebar}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      actions.toggleNightPaper();
                      setOpenMenuId(null);
                    }}
                    className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                  >
                    <Eye className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>{t.nightPaper}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* EDIT & SIGN MENU */}
        {hasDocument && !isViewOnlyLocked && (
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setOpenMenuId((prev) => (prev === 'edit' ? null : 'edit'))}
              className={`px-2.5 py-1 rounded-md font-bold whitespace-nowrap transition ${
                openMenuId === 'edit' ? 'bg-slate-700 text-white' : 'hover:bg-slate-800 text-slate-200'
              }`}
            >
              {t.menuEdit}
            </button>
            {openMenuId === 'edit' && (
              <div className="absolute top-full mt-1 start-0 w-64 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 py-1.5 z-50">
                <button
                  type="button"
                  onClick={() => {
                    actions.useTool('text');
                    setOpenMenuId(null);
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                >
                  <Type className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>{t.toolText}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    actions.openSignature();
                    setOpenMenuId(null);
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                >
                  <Feather className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>{t.toolSignature}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    actions.openStamp();
                    setOpenMenuId(null);
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                >
                  <Stamp className="w-4 h-4 text-purple-600 shrink-0" />
                  <span>{t.toolStamp}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    actions.useTool('highlight');
                    setOpenMenuId(null);
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                >
                  <Highlighter className="w-4 h-4 text-amber-500 shrink-0" />
                  <span>{t.toolHighlight}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    actions.useTool('whiteout');
                    setOpenMenuId(null);
                  }}
                  className="w-full px-3.5 py-2 text-start hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-2.5 font-bold whitespace-nowrap"
                >
                  <Eraser className="w-4 h-4 text-slate-600 shrink-0" />
                  <span>{t.toolWhiteout}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* SLIDESHOW QUICK TRIGGER IN MENU BAR */}
        {hasDocument && (
          <button
            type="button"
            onClick={() => actions.startSlideshow()}
            className="px-2.5 py-1 rounded-md font-bold text-emerald-400 hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap transition"
          >
            <Presentation className="w-3.5 h-3.5" />
            <span>{t.menuSlideshow} (F5)</span>
          </button>
        )}

        {/* ABOUT & VERSION MENU BUTTON */}
        <button
          type="button"
          onClick={() => actions.openAbout()}
          className="px-2.5 py-1 rounded-md font-bold text-slate-300 hover:bg-white/10 hover:text-white flex items-center gap-1 whitespace-nowrap transition"
        >
          <Info className="w-3.5 h-3.5 text-rose-400" />
          <span>{t.menuAbout}</span>
        </button>
      </div>

      {/* Right Side of Native Menu Bar: Creator Credit + Multi-device Install + Language Switcher + Fullscreen + DarkMode */}
      <div className="flex items-center gap-1.5 shrink-0">
        <a
          href={APP_WEBSITE}
          target="_blank"
          rel="noopener noreferrer"
          className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white text-[11px] font-bold whitespace-nowrap transition"
          title={`${APP_AUTHOR} — ${APP_WEBSITE_LABEL}`}
        >
          <span>{APP_AUTHOR}</span>
          <span className="text-emerald-400">• {APP_WEBSITE_LABEL}</span>
        </a>

        {/* Multi-device Install Info Button (browser tab only; hidden once installed as standalone PWA) */}
        {showInstallBtn && (
          <button
            type="button"
            onClick={() => actions.openInstall()}
            className="p-1 rounded hover:bg-white/10 text-slate-300 transition"
            title={t.installOnDevicesBtn}
            aria-label={t.installOnDevicesBtn}
          >
            <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
          </button>
        )}

        {/* Language Toggle (العربية / EN) */}
        <button
          type="button"
          onClick={() => actions.toggleLanguage()}
          className="flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 border border-rose-400/35 font-extrabold text-[11px] whitespace-nowrap transition"
          title={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}
        >
          <Globe className="w-3 h-3" />
          <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
        </button>

        {/* Fullscreen F11 */}
        <button
          type="button"
          onClick={actions.toggleFullscreen}
          className="p-1 rounded hover:bg-slate-800 text-slate-300 transition"
          title={t.toggleFullscreen}
          aria-label={t.toggleFullscreen}
        >
          {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>

        {/* Dark Mode */}
        <button
          type="button"
          onClick={() => actions.toggleDarkMode()}
          className="p-1 rounded hover:bg-slate-800 text-slate-300 transition"
          title={t.darkMode}
          aria-label={t.darkMode}
        >
          {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
        </button>
      </div>
    </nav>
  );
};

export default AppMenuBar;
