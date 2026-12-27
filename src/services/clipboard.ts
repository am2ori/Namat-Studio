/** Copies text. False when neither way worked, so that nobody is told "copied" while the clipboard is unchanged. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Not allowed or not there (web views, pages without https): the old way still works during a click.
  }
  const box = document.createElement('textarea');
  box.value = text;
  box.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  const focused = document.activeElement as HTMLElement | null;
  document.body.append(box);
  box.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    // stays false
  }
  box.remove();
  focused?.focus?.();
  return copied;
}
