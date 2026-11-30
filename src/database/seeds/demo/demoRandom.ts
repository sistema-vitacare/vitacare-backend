import {
  brazilLocalToInstant,
  todayInBrazil,
} from '@/modules/Medication/policies/medicationSchedule.policy';

/**
 * Sorteio deterministico (mulberry32): a mesma semente gera a mesma base, so
 * deslocada no tempo, porque as datas sao relativas ao instante da execucao.
 */
export class DemoRandom {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;

    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Inteiro em `[min, max]`. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  float(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }

  /** Box-Muller. */
  normal(mean: number, deviation: number): number {
    const u = Math.max(this.next(), 1e-12);
    const v = this.next();

    return (
      mean + deviation * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
    );
  }

  shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items];

    for (let index = copy.length - 1; index > 0; index -= 1) {
      const other = Math.floor(this.next() * (index + 1));

      [copy[index], copy[other]] = [copy[other], copy[index]];
    }

    return copy;
  }

  sample<T>(items: readonly T[], count: number): T[] {
    return this.shuffle(items).slice(0, count);
  }

  digits(count: number): string {
    let text = '';

    for (let index = 0; index < count; index += 1)
      text += String(this.int(0, 9));

    return text;
  }

  hex(count: number): string {
    let text = '';

    for (let index = 0; index < count; index += 1) {
      text += this.int(0, 15).toString(16);
    }

    return text;
  }
}

const cpfDigit = (digits: string, weightStart: number): number => {
  const sum = digits
    .split('')
    .reduce(
      (total, digit, index) => total + Number(digit) * (weightStart - index),
      0,
    );
  const remainder = (sum * 10) % 11;

  return remainder === 10 ? 0 : remainder;
};

/** CPF ficticio com digitos verificadores validos, unico em `used`. */
export const generateCpf = (random: DemoRandom, used: Set<string>): string => {
  for (;;) {
    const base = random.digits(9);

    if (/^(\d)\1{8}$/.test(base)) continue;

    const first = cpfDigit(base, 10);
    const cpf = `${base}${first}${cpfDigit(`${base}${first}`, 11)}`;

    if (!used.has(cpf)) {
      used.add(cpf);

      return cpf;
    }
  }
};

const cnpjDigit = (digits: string, weights: number[]): number => {
  const sum = digits
    .split('')
    .reduce((total, digit, index) => total + Number(digit) * weights[index], 0);
  const remainder = sum % 11;

  return remainder < 2 ? 0 : 11 - remainder;
};

/** CNPJ ficticio (matriz `0001`) com digitos verificadores validos. */
export const generateCnpj = (random: DemoRandom): string => {
  const base = `${random.digits(8)}0001`;
  const first = cnpjDigit(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = cnpjDigit(
    `${base}${first}`,
    [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
  );

  return `${base}${first}${second}`;
};

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export const addMs = (instant: Date, ms: number): Date =>
  new Date(instant.getTime() + ms);

export const maxDate = (...dates: Date[]): Date =>
  new Date(Math.max(...dates.map((date) => date.getTime())));

export const minDate = (...dates: Date[]): Date =>
  new Date(Math.min(...dates.map((date) => date.getTime())));

/** Dia local de Brasilia (`YYYY-MM-DD`) do instante. */
export const localDay = (instant: Date): string => todayInBrazil(instant);

export const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

export const daysBetween = (from: string, to: string): number =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  );

/** Minutos desde 00:00 -> `HH:mm`. */
export const clock = (minutes: number): string => {
  const bounded = Math.min(Math.max(Math.round(minutes), 0), 23 * 60 + 59);

  return `${String(Math.floor(bounded / 60)).padStart(2, '0')}:${String(
    bounded % 60,
  ).padStart(2, '0')}`;
};

/** Instante de um horario local de Brasilia, com segundos sorteados. */
export const localInstant = (
  random: DemoRandom,
  day: string,
  minutes: number,
): Date =>
  addMs(brazilLocalToInstant(day, clock(minutes)), random.int(0, 59) * 1000);
