/** Two documents of one name are told apart by when each was opened: the system gives no folder. */
import type { AppLanguage } from '../types/pdf';

/** For each item the date and time, or nothing where its name is the only one of its kind. */
export function tellApart(items: { name: string; at: number }[], lang: AppLanguage): (string | undefined)[] {
  const write = (at: number, timeStyle: 'short' | 'medium') =>
    new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium', timeStyle }).format(at);
  const dated = items.map(({ name, at }) => {
    const alike = items.filter((other) => other.name === name);
    if (alike.length < 2) return undefined;
    // Opened within the same minute: the seconds count.
    const close = alike.filter((other) => write(other.at, 'short') === write(at, 'short')).length > 1;
    return write(at, close ? 'medium' : 'short');
  });
  // Chosen together, they were opened within one second: then they are counted as well, as listed.
  const same = (i: number, j: number) => items[i].name === items[j].name && dated[i] === dated[j];
  return dated.map((when, i) => {
    if (!when || !items.some((_, j) => j !== i && same(i, j))) return when;
    return `${when} (${items.filter((_, j) => j <= i && same(i, j)).length})`;
  });
}
