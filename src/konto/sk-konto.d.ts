export interface TaskState {
  status: 'attempted' | 'completed';
  attempts: number;
  score: number | null;
  maxScore: number | null;
}
export interface Result {
  task: string;
  status?: 'attempted' | 'completed';
  score?: number;
  maxScore?: number;
}
export interface AccountState {
  status: 'unknown' | 'guest' | 'student' | 'offline';
  login: string | null;
  tasks: Record<string, TaskState>;
  pending: number;
}
export class Account {
  constructor(o: { tool: string; portal?: string; guest?: { read: () => Result[]; clear: () => void } });
  readonly state: AccountState;
  readonly scope: string;
  readonly expected: boolean;
  subscribe(fn: (s: AccountState) => void): () => void;
  start(): Promise<unknown>;
  report(r: Result): void;
  takeCarry(): unknown;
  logout(o?: { force?: boolean }): Promise<'ok' | 'unsent' | 'error'>;
}
export class AccountElement extends HTMLElement {
  connect(account: Account, getCarry?: () => unknown): void;
  disconnect(): void;
}
