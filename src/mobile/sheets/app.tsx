/** Sheets about the app and its files: settings, about, licences, privacy, support, a recent file. */
import { useState } from 'react';
import { FileText, FolderOpen, Globe, Info, LifeBuoy, ScrollText, Shield, Trash2 } from 'lucide-react';
import { getPlatform } from '../../platform';
import { uiActions, useUiStore } from '../../state/uiStore';
import { APP_VERSION } from '../../version';
import { chooseLook } from '../keptChoices';
import { privacyUrl, supportUrl } from '../links';
import { closeAllSheets, openSheet } from '../mobileStore';
import { Choices, PRIMARY, Row, Sheet } from '../ui';
import { useStrings } from '../strings';
import { AboutOwner } from './AboutOwner';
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
        onChange={(v) => chooseLook(v === 'dark')}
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

function Link({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={PRIMARY}>
      <Globe aria-hidden="true" className="w-5 h-5" />
      {label}
    </a>
  );
}

export function PrivacySheet() {
  const t = useStrings();
  const lang = useUiStore((s) => s.lang);
  return (
    <Sheet name="privacy" title={t.privacy}>
      {t.privacyText.map((p) => (
        <p key={p}>{p}</p>
      ))}
      {getPlatform().mobile?.recentInBackup && <p>{t.privacyBackup}</p>}
      <Link href={privacyUrl(lang)} label={t.privacyLink} />
    </Sheet>
  );
}

export function SupportSheet() {
  const t = useStrings();
  const lang = useUiStore((s) => s.lang);
  return (
    <Sheet name="support" title={t.support}>
      <p>{t.supportText}</p>
      <Link href={supportUrl(lang)} label={t.supportLink} />
    </Sheet>
  );
}

export function AboutSheet() {
  const t = useStrings();
  return (
    <Sheet name="about" title={t.about}>
      <p className="text-xl font-extrabold">{t.appName}</p>
      <p>{t.version(APP_VERSION)}</p>
      <AboutOwner
        publisher={__APP_PUBLISHER__}
        email={__APP_SUPPORT_EMAIL__}
        year={__APP_YEAR__}
        label={t.publisher}
        linkClass={PRIMARY}
      />
    </Sheet>
  );
}

export function RecentSheet({ session, id }: SheetContext & { id: string }) {
  const t = useStrings();
  const [gone, setGone] = useState(false);
  const file = session.recentFiles.find((f) => f.id === id);
  if (!file || gone) return null;
  // The list hears of a change a moment after it was made.
  const isOpenUnsaved = session.openDocs.some(
    (d) => session.unsavedTabIds.has(d.id) && session.recentIdOfTab?.(d.id) === id
  );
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
          void session.removeRecent(file.id, isOpenUnsaved);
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
