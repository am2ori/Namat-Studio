/** Sheets about the app and its files: settings, about, licences, privacy, support, a recent file. */
import { useState } from 'react';
import { FileText, FolderOpen, Globe, Info, LifeBuoy, ScrollText, Shield, Trash2 } from 'lucide-react';
import { uiActions, useUiStore } from '../../state/uiStore';
import { APP_AUTHOR, APP_VERSION, APP_WEBSITE, APP_WEBSITE_LABEL } from '../../version';
import { closeAllSheets, openSheet } from '../mobileStore';
import { Choices, PRIMARY, Row, Sheet } from '../ui';
import { useStrings } from '../strings';
import type { SheetContext } from './context';

export function SettingsSheet({ session }: SheetContext) {
  const t = useStrings();
  const lang = useUiStore((s) => s.lang);
  const dark = useUiStore((s) => s.darkMode);
  return (
    <Sheet name="settings" title={t.settings}>
      <Choices
        label={t.language}
        value={lang}
        onChange={uiActions.setLang}
        options={[
          { id: 'ar', label: 'العربية' },
          { id: 'en', label: 'English' },
        ]}
      />
      <Choices
        label={t.theme}
        value={dark ? 'dark' : 'light'}
        onChange={(v) => uiActions.setDarkMode(v === 'dark')}
        options={[
          { id: 'light', label: t.light },
          { id: 'dark', label: t.dark },
        ]}
      />
      <Row
        icon={FileText}
        label={t.sample}
        onClick={() => {
          closeAllSheets();
          void session.handleLoadSampleDocument();
        }}
      />
      <Row icon={Info} label={t.about} detail={t.version(APP_VERSION)} onClick={() => openSheet('about')} />
      <Row icon={ScrollText} label={t.licences} onClick={() => openSheet('licences')} />
      <Row icon={Shield} label={t.privacy} onClick={() => openSheet('privacy')} />
      <Row icon={LifeBuoy} label={t.support} onClick={() => openSheet('support')} />
    </Sheet>
  );
}

export function PrivacySheet() {
  const t = useStrings();
  return (
    <Sheet name="privacy" title={t.privacy}>
      {t.privacyText.map((p) => (
        <p key={p} className="px-[8px]">
          {p}
        </p>
      ))}
    </Sheet>
  );
}

export function SupportSheet() {
  const t = useStrings();
  return (
    <Sheet name="support" title={t.support}>
      <p className="px-[8px]">{t.supportText}</p>
      <a href={APP_WEBSITE} target="_blank" rel="noopener noreferrer" className={PRIMARY}>
        <Globe aria-hidden="true" className="w-5 h-5" />
        {t.supportLink} <bdi>{APP_WEBSITE_LABEL}</bdi>
      </a>
      <p className="px-[8px] text-sm">{t.copyright(new Date().getFullYear(), APP_AUTHOR)}</p>
    </Sheet>
  );
}

export function AboutSheet() {
  const t = useStrings();
  return (
    <Sheet name="about" title={t.about}>
      <p className="px-[8px] text-xl font-extrabold">{t.appName}</p>
      <p className="px-[8px]">{t.version(APP_VERSION)}</p>
      <p className="px-[8px]">{t.copyright(new Date().getFullYear(), APP_AUTHOR)}</p>
    </Sheet>
  );
}

export function RecentSheet({ session, id }: SheetContext & { id: string }) {
  const t = useStrings();
  const [gone, setGone] = useState(false);
  const file = session.recentFiles.find((f) => f.id === id);
  if (!file || gone) return null;
  return (
    <Sheet name="recent" title={file.fileName}>
      <Row
        icon={FolderOpen}
        label={t.openAgain}
        onClick={() => {
          closeAllSheets();
          void session.handleOpenRecentFile(file);
        }}
      />
      <Row
        icon={Trash2}
        label={t.removeRecent}
        danger
        onClick={() => {
          setGone(true);
          closeAllSheets();
          void session.removeRecent(file.id);
        }}
      />
      <Row
        icon={Trash2}
        label={t.clearRecent}
        danger
        onClick={() => {
          closeAllSheets();
          void session.clearRecent();
        }}
      />
    </Sheet>
  );
}
