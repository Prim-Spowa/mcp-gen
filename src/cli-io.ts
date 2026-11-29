import * as p from '@clack/prompts';
import { AbortedError } from './pipeline.js';
import type { Choice, Io } from './io.js';

/** Interrompt la génération si l'utilisateur annule (Ctrl+C / Échap). */
function unwrap<T>(value: T): Exclude<T, symbol> {
  if (p.isCancel(value)) throw new AbortedError();
  return value as Exclude<T, symbol>;
}

/** Entrées / sorties interactives dans le terminal (@clack/prompts). */
export class TerminalIo implements Io {
  info(message: string): void {
    p.log.info(message);
  }
  warn(message: string): void {
    p.log.warn(message);
  }
  success(message: string): void {
    p.log.success(message);
  }
  step(message: string): void {
    p.log.step(message);
  }
  block(title: string, body: string): void {
    p.note(body, title);
  }
  async confirm(message: string): Promise<boolean> {
    return unwrap(await p.confirm({ message }));
  }
  async select<T extends string>(message: string, choices: Choice<T>[]): Promise<T> {
    const options = choices.map((c) => ({ value: c.value, label: c.label, ...(c.hint ? { hint: c.hint } : {}) }));
    return unwrap(await p.select<T>({ message, options: options as never })) as T;
  }
  async multiselect<T extends string>(message: string, choices: Choice<T>[]): Promise<T[]> {
    const options = choices.map((c) => ({ value: c.value, label: c.label, ...(c.hint ? { hint: c.hint } : {}) }));
    return unwrap(await p.multiselect<T>({ message, options: options as never, required: true })) as T[];
  }
  async text(message: string, placeholder?: string): Promise<string> {
    return unwrap(await p.text({ message, ...(placeholder ? { placeholder } : {}) }));
  }
}
