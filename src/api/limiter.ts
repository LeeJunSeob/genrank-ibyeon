// 분당 한도 아래로 요청 간격을 벌리는 조절기와 하루 예산 카운터.

export type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export class Pacer {
  intervalMs: number;
  clock: Clock;
  lastAt = -Infinity;
  holdUntilMs = 0;

  constructor(perMinute: number, clock: Clock) {
    this.intervalMs = Math.ceil(60_000 / Math.max(1, perMinute));
    this.clock = clock;
  }

  async wait(): Promise<void> {
    const now = this.clock.now();
    const nextAt = Math.max(this.lastAt + this.intervalMs, this.holdUntilMs);
    if (nextAt > now) await this.clock.sleep(nextAt - now);
    this.lastAt = this.clock.now();
  }

  // X-RateLimit-Remaining이 0이면 X-RateLimit-Reset(유닉스 초)까지 다음 요청을 미룬다.
  observe(remaining: number | null, resetUnixSec: number | null): void {
    if (remaining !== null && remaining <= 0 && resetUnixSec !== null) {
      this.holdUntilMs = Math.max(this.holdUntilMs, resetUnixSec * 1000);
    }
  }
}

export type BudgetState = { date: string; used: number };

export class DailyBudget {
  limit: number;
  state: BudgetState;
  serverRemaining: number | null = null;
  dateOf: () => string;
  onChange: (s: BudgetState) => void;

  constructor(limit: number, state: BudgetState | null, dateOf: () => string, onChange: (s: BudgetState) => void = () => {}) {
    this.limit = limit;
    this.dateOf = dateOf;
    this.onChange = onChange;
    const today = dateOf();
    this.state = state && state.date === today ? { ...state } : { date: today, used: 0 };
  }

  rollover(): void {
    const today = this.dateOf();
    if (this.state.date !== today) {
      this.state = { date: today, used: 0 };
      this.serverRemaining = null;
    }
  }

  canSpend(n: number): boolean {
    this.rollover();
    if (this.state.used + n > this.limit) return false;
    if (this.serverRemaining !== null && this.serverRemaining < n) return false;
    return true;
  }

  spend(n: number): void {
    this.rollover();
    this.state.used += n;
    this.onChange({ ...this.state });
  }

  remaining(): number {
    this.rollover();
    const local = this.limit - this.state.used;
    return this.serverRemaining === null ? local : Math.min(local, this.serverRemaining);
  }

  // 응답 헤더 X-Quota-Remaining을 받아 서버 쪽 남은 건수를 함께 본다.
  syncServer(remaining: number | null): void {
    if (remaining !== null && Number.isFinite(remaining)) this.serverRemaining = remaining;
  }
}
