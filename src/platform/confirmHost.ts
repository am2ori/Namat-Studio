export interface Choice {
  id: string;
  label: string;
  /** `danger` loses something, `main` is what most people want. */
  tone: 'main' | 'danger';
}

/** A question the user must answer. "Cancel" is always offered. */
export interface Question {
  title?: string;
  message: string;
  /** Without them the dialog offers a plain "confirm" (`id: 'ok'`). */
  choices?: Choice[];
}

/** Resolves with the `id` of the choice, or `null` for "cancel". */
export type QuestionHandler = (question: Question) => Promise<string | null>;

let registeredHandler: QuestionHandler | null = null;

/** Mounted once by `ConfirmDialogHost` so that questions are asked in a styled dialog. */
export function registerQuestionHandler(handler: QuestionHandler | null): void {
  registeredHandler = handler;
}

/** Asks in the app's own dialog when it is mounted, otherwise falls back to `window.confirm` (first choice or cancel). */
export async function askQuestion(question: Question): Promise<string | null> {
  if (registeredHandler) return registeredHandler(question);
  const agreed = typeof window !== 'undefined' && window.confirm(question.message);
  return agreed ? (question.choices?.[0]?.id ?? 'ok') : null;
}

/** `named` says in the heading and on the button what is going to happen; it is for what cannot be undone. */
export async function requestConfirm(
  message: string,
  named?: { title: string; action: string }
): Promise<boolean> {
  const choices: Choice[] | undefined = named && [{ id: 'ok', label: named.action, tone: 'danger' }];
  return (await askQuestion({ message, title: named?.title, choices })) !== null;
}
