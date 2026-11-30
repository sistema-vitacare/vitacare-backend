import {
  type ConditionKey,
  type DemoFieldTemplate,
  type FormKey,
  FUNCTIONAL_NOTES,
  VISIT_NOTES,
} from './demoCatalog';
import { DAY_MS, type DemoRandom } from './demoRandom';

export type EpisodeKind =
  'fever' | 'decompensation' | 'exacerbation' | 'hypertensive';

export interface Episode {
  kind: EpisodeKind;
  from: number;
  to: number;
}

/**
 * Estado clinico ficticio de um paciente. Os valores aferidos derivam dele,
 * com ruido de medicao, tendencia ao longo do periodo e episodios (febre,
 * descompensacao cardiaca, exacerbacao de DPOC), para os graficos e
 * indicadores mostrarem series plausiveis.
 */
export interface ClinicalProfile {
  conditions: Set<ConditionKey>;
  sex: 'female' | 'male';
  systolic: number;
  /** Variacao total da sistolica entre o inicio e o fim do periodo. */
  systolicTrend: number;
  heartRate: number;
  heartRateNoise: number;
  spo2: number;
  respiratoryRate: number;
  weight: number;
  weightTrend: number;
  pain: number;
  glucose: number;
  hypoRisk: number;
  hyperRisk: number;
  insulin: boolean;
  edema: number;
  dyspnea: number;
  mmrc: number;
  oxygenFlow: number | null;
  sleep: number;
  skinLesion: boolean;
  fallRisk: number;
  episodes: Episode[];
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

export const buildClinicalProfile = (
  random: DemoRandom,
  conditions: Set<ConditionKey>,
  sex: 'female' | 'male',
  window: { start: number; end: number },
): ClinicalProfile => {
  const has = (key: ConditionKey) => conditions.has(key);
  const diabetic = has('diabetes1') || has('diabetes2');
  const episodes: Episode[] = [];
  const span = window.end - window.start;
  const episode = (kind: EpisodeKind, minDays: number, maxDays: number) => {
    const length = random.float(minDays, maxDays) * DAY_MS;
    const from =
      window.start + random.float(0.05, 0.9) * Math.max(span - length, 0);

    episodes.push({ kind, from, to: from + length });
  };

  if (random.chance(0.22)) episode('fever', 2, 4);
  if (has('heart_failure') && random.chance(0.6))
    episode('decompensation', 4, 7);
  if (has('copd') && random.chance(0.55)) episode('exacerbation', 5, 8);

  const hypertensive = has('hypertension');

  return {
    conditions,
    sex,
    systolic: hypertensive ? random.normal(146, 8) : random.normal(122, 6),
    systolicTrend:
      hypertensive && random.chance(0.4)
        ? random.float(-16, -6)
        : random.float(-3, 4),
    heartRate:
      has('heart_failure') || has('atrial_fibrillation')
        ? random.normal(82, 5)
        : random.normal(73, 5),
    heartRateNoise: has('atrial_fibrillation') ? 11 : 5,
    spo2: has('copd')
      ? random.normal(91, 1)
      : has('heart_failure')
        ? random.normal(94.5, 0.8)
        : random.normal(96.5, 0.8),
    respiratoryRate: has('copd')
      ? random.normal(21, 1.5)
      : random.normal(16, 1.2),
    weight: sex === 'female' ? random.normal(64, 10) : random.normal(74, 11),
    weightTrend: random.float(-2.5, 1.5),
    pain: has('osteoarthritis') ? random.normal(4.5, 1) : random.normal(1, 0.7),
    glucose: has('diabetes1')
      ? random.normal(150, 15)
      : diabetic
        ? random.normal(132, 14)
        : 95,
    hypoRisk: has('diabetes1') ? 0.04 : diabetic ? 0.012 : 0,
    hyperRisk: has('diabetes1') ? 0.04 : diabetic ? 0.018 : 0,
    insulin: has('diabetes1') || (diabetic && random.chance(0.35)),
    edema: has('heart_failure') ? random.pick([0, 1, 1, 1, 2]) : 0,
    dyspnea: has('heart_failure') ? random.int(0, 1) : 0,
    mmrc: has('copd') ? random.int(1, 2) : 0,
    oxygenFlow:
      has('copd') && random.chance(0.45) ? random.pick([1, 1.5, 2]) : null,
    sleep:
      has('alzheimer') || has('depression')
        ? random.normal(2.8, 0.5)
        : random.normal(3.7, 0.5),
    skinLesion: (has('stroke') || has('alzheimer')) && random.chance(0.3),
    fallRisk:
      has('parkinson') || has('alzheimer') || has('stroke') ? 0.1 : 0.025,
    episodes,
  };
};

const active = (
  profile: ClinicalProfile,
  kind: EpisodeKind,
  at: number,
): boolean =>
  profile.episodes.some(
    (episode) =>
      episode.kind === kind && at >= episode.from && at <= episode.to,
  );

/** Valor bruto de um campo, como o cliente enviaria; `undefined` = nao respondido. */
export type RawAnswer = number | boolean | string | string[] | undefined;

export type GlucoseMoment =
  'Jejum' | 'Antes do almoço' | '2 h após refeição' | 'Antes de dormir';

export interface MeasureContext {
  random: DemoRandom;
  profile: ClinicalProfile;
  at: number;
  /** Fracao do periodo (0 no inicio, 1 agora), para as tendencias. */
  progress: number;
  moment?: GlucoseMoment;
}

/** Respostas de um registro do formulario `form`, campo a campo. */
export const measure = (
  form: FormKey,
  field: DemoFieldTemplate,
  context: MeasureContext,
  answers: Map<string, RawAnswer>,
): RawAnswer => {
  const { random, profile, at, progress } = context;
  const has = (key: ConditionKey) => profile.conditions.has(key);
  const fever = active(profile, 'fever', at);
  const decompensated = active(profile, 'decompensation', at);
  const exacerbated = active(profile, 'exacerbation', at);
  const optional = (probability: number, value: () => RawAnswer): RawAnswer =>
    random.chance(probability) ? value() : undefined;

  switch (`${form}.${field.slug}`) {
    case 'vitals.systolic': {
      let value =
        profile.systolic +
        profile.systolicTrend * progress +
        random.normal(0, 9);

      if (random.chance(0.012)) value += random.float(30, 45);
      if (decompensated) value += 8;

      return Math.round(clamp(value, 82, 228));
    }
    case 'vitals.diastolic': {
      const systolic = Number(answers.get('systolic') ?? profile.systolic);

      return Math.round(clamp(systolic * 0.57 + random.normal(6, 5), 48, 128));
    }
    case 'vitals.heart_rate': {
      let value = profile.heartRate + random.normal(0, profile.heartRateNoise);

      if (fever) value += 14;
      if (decompensated) value += 10;

      return Math.round(clamp(value, 44, 148));
    }
    case 'vitals.respiratory_rate':
      return optional(0.8, () =>
        Math.round(
          clamp(
            profile.respiratoryRate +
              random.normal(0, 1.5) +
              (fever || exacerbated ? 4 : 0),
            11,
            34,
          ),
        ),
      );
    case 'vitals.temperature':
    case 'screening.temperature': {
      const symptoms = answers.get('symptoms');
      const febrile =
        fever || (Array.isArray(symptoms) && symptoms.includes('Febre'));
      const value = febrile
        ? random.normal(38.3, 0.35)
        : random.normal(36.3, 0.22);

      return Math.round(clamp(value, 35.4, 39.8) * 10) / 10;
    }
    case 'vitals.spo2': {
      let value = profile.spo2 + random.normal(0, 1.1);

      if (decompensated) value -= 3;
      if (exacerbated) value -= 4;
      if (fever) value -= 1;

      return Math.round(clamp(value, 80, 99));
    }
    case 'vitals.pain':
      return optional(0.75, () =>
        Math.round(
          clamp(random.normal(profile.pain + (fever ? 1.5 : 0), 1.2), 0, 10),
        ),
      );
    case 'vitals.notes':
      return optional(0.18, () => random.pick(VISIT_NOTES));

    case 'glycemia.glucose': {
      if (random.chance(profile.hypoRisk)) return random.int(49, 67);
      if (random.chance(profile.hyperRisk)) return random.int(305, 372);

      const offset: Record<GlucoseMoment, number> = {
        Jejum: 0,
        'Antes do almoço': 12,
        '2 h após refeição': 48,
        'Antes de dormir': 28,
      };
      const value =
        profile.glucose +
        offset[context.moment ?? 'Jejum'] +
        random.normal(0, 24) +
        (fever ? 30 : 0);

      return Math.round(clamp(value, 72, 298));
    }
    case 'glycemia.moment':
      return context.moment ?? 'Jejum';
    case 'glycemia.insulin':
      return profile.insulin
        ? context.moment === 'Jejum' || context.moment === 'Antes de dormir'
        : optional(0.5, () => false);
    case 'glycemia.hypo_signs':
      return Number(answers.get('glucose')) < 70
        ? random.sample(
            [
              'Tremor',
              'Sudorese',
              'Tontura',
              'Confusão mental',
              'Fome intensa',
            ],
            random.int(1, 3),
          )
        : undefined;

    case 'functional.weight':
    case 'heart_failure.weight': {
      const base = profile.weight + profile.weightTrend * progress;
      const congestion = decompensated ? random.float(1.6, 2.6) : 0;

      return Math.round((base + congestion + random.normal(0, 0.35)) * 10) / 10;
    }
    case 'functional.food': {
      const roll =
        random.next() - (has('alzheimer') ? 0.15 : 0) - (fever ? 0.3 : 0);

      return roll > 0.3 ? 'Boa' : roll > 0.04 ? 'Regular' : 'Ruim';
    }
    case 'functional.sleep':
      return Math.round(clamp(random.normal(profile.sleep, 0.7), 1, 5));
    case 'functional.mood': {
      if (has('alzheimer') && random.chance(0.22)) return 'Agitado';
      if (has('depression') && random.chance(0.35)) return 'Desanimado';

      return random.chance(0.6)
        ? 'Tranquilo'
        : random.chance(0.75)
          ? 'Animado'
          : 'Desanimado';
    }
    case 'functional.bowel':
      return random.chance(0.86);
    case 'functional.skin':
      return profile.skinLesion || random.chance(0.03);
    case 'functional.falls':
      return random.chance(profile.fallRisk)
        ? random.chance(0.85)
          ? 1
          : 2
        : 0;
    case 'functional.notes':
      return optional(0.25, () => random.pick(FUNCTIONAL_NOTES));

    case 'heart_failure.edema':
      return Math.round(
        clamp(
          profile.edema +
            (decompensated
              ? random.int(2, 3)
              : random.chance(0.06)
                ? 1
                : random.chance(0.2)
                  ? -1
                  : 0),
          0,
          4,
        ),
      );
    case 'heart_failure.dyspnea': {
      const options = [
        'Ausente',
        'Aos grandes esforços',
        'Aos pequenos esforços',
        'Em repouso',
      ];
      const level =
        profile.dyspnea +
        (decompensated ? random.int(1, 2) : random.chance(0.1) ? 1 : 0);

      return options[clamp(level, 0, 3)];
    }
    case 'heart_failure.diuresis':
      return optional(0.7, () =>
        decompensated
          ? 'Diminuída'
          : random.chance(0.9)
            ? 'Normal'
            : 'Aumentada',
      );

    case 'respiratory.spo2': {
      const value =
        profile.spo2 + random.normal(0, 1.2) - (exacerbated ? 4 : 0);

      return Math.round(clamp(value, 79, 98));
    }
    case 'respiratory.oxygen':
      return profile.oxygenFlow !== null || exacerbated;
    case 'respiratory.flow':
      return answers.get('oxygen') === true
        ? (profile.oxygenFlow ?? 1) + (exacerbated ? 0.5 : 0)
        : undefined;
    case 'respiratory.mmrc':
      return Math.round(
        clamp(
          profile.mmrc + (exacerbated ? 1 : 0) + (random.chance(0.08) ? 1 : 0),
          0,
          4,
        ),
      );
    case 'respiratory.sputum':
      return optional(0.8, () =>
        exacerbated ? random.chance(0.85) : random.chance(0.25),
      );

    case 'screening.symptoms':
      return fever || random.chance(0.12)
        ? random.sample(
            ['Febre', 'Tosse', 'Coriza', 'Dor de garganta'],
            random.int(1, 2),
          )
        : ['Nenhum'];
    case 'screening.contact':
      return random.chance(0.04);

    default:
      return undefined;
  }
};

/**
 * Valor gravado em `follow_up_response_items.value`, na forma canonica de
 * `parseFieldAnswer`: decimal sem zeros finais, inteiro na escala, `true` ou
 * `false`, texto aparado e multipla escolha como JSON na ordem das opcoes.
 */
export const canonicalValue = (
  field: DemoFieldTemplate,
  raw: RawAnswer,
): string | null => {
  if (raw === undefined) return null;

  switch (field.type) {
    case 'number': {
      const fixed = Number(raw).toFixed(field.decimalPlaces ?? 0);
      const trimmed = fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;

      return trimmed === '-0' ? '0' : trimmed;
    }
    case 'scale':
      return String(Math.round(Number(raw)));
    case 'boolean':
      return String(raw === true);
    case 'text':
    case 'single_choice':
      return String(raw).trim();
    case 'multiple_choice': {
      const chosen = raw as string[];

      return JSON.stringify(
        (field.options ?? []).filter((option) => chosen.includes(option)),
      );
    }
  }
};
