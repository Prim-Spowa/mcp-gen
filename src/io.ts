/**
 * Entrées / sorties de l'utilisateur. Le pipeline ne dépend que de cette interface :
 * la CLI fournit une implémentation interactive (@clack/prompts), les tests une version scriptée.
 */
export interface Choice<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

export interface Io {
  info(message: string): void;
  warn(message: string): void;
  success(message: string): void;
  /** Début d'une étape longue (affichage de progression). */
  step(message: string): void;
  /** Bloc de texte pré-formaté (plan, résumé). */
  block(title: string, body: string): void;
  confirm(message: string): Promise<boolean>;
  select<T extends string>(message: string, choices: Choice<T>[]): Promise<T>;
  multiselect<T extends string>(message: string, choices: Choice<T>[]): Promise<T[]>;
  text(message: string, placeholder?: string): Promise<string>;
}

/** Implémentation silencieuse et scriptée, pour les tests. */
export class ScriptedIo implements Io {
  readonly messages: string[] = [];
  constructor(
    private readonly answers: {
      confirm?: boolean[];
      select?: string[];
      multiselect?: string[][];
      text?: string[];
    } = {},
  ) {}
  info(m: string): void {
    this.messages.push(`info: ${m}`);
  }
  warn(m: string): void {
    this.messages.push(`warn: ${m}`);
  }
  success(m: string): void {
    this.messages.push(`success: ${m}`);
  }
  step(m: string): void {
    this.messages.push(`step: ${m}`);
  }
  block(title: string, body: string): void {
    this.messages.push(`block: ${title}\n${body}`);
  }
  async confirm(m: string): Promise<boolean> {
    this.messages.push(`confirm: ${m}`);
    return this.answers.confirm?.shift() ?? true;
  }
  async select<T extends string>(m: string, choices: Choice<T>[]): Promise<T> {
    this.messages.push(`select: ${m}`);
    const answer = this.answers.select?.shift();
    return (choices.find((c) => c.value === answer) ?? choices[0])!.value;
  }
  async multiselect<T extends string>(m: string, choices: Choice<T>[]): Promise<T[]> {
    this.messages.push(`multiselect: ${m}`);
    const answer = this.answers.multiselect?.shift();
    return answer ? choices.filter((c) => answer.includes(c.value)).map((c) => c.value) : choices.map((c) => c.value);
  }
  async text(m: string): Promise<string> {
    this.messages.push(`text: ${m}`);
    return this.answers.text?.shift() ?? '';
  }
}
