import { isValidCpf } from '@/common/validation/cpf';
import {
  CONDITIONS,
  type ConditionKey,
  FORM_TEMPLATES,
} from '@/database/seeds/demo/demoCatalog';
import {
  buildClinicalProfile,
  canonicalValue,
  type GlucoseMoment,
  measure,
  type RawAnswer,
} from '@/database/seeds/demo/demoClinical';
import { DemoRandom, generateCpf } from '@/database/seeds/demo/demoRandom';
import { parseFieldAnswer } from '@/modules/Form/parsers/fieldAnswer.parser';

const MOMENTS: GlucoseMoment[] = [
  'Jejum',
  'Antes do almoço',
  '2 h após refeição',
  'Antes de dormir',
];

describe('dados gerados pelo seed de demonstracao', () => {
  it('grava cada resposta exatamente como a API gravaria (parseFieldAnswer)', () => {
    const random = new DemoRandom(7);
    const window = { start: 0, end: 90 * 86_400_000 };
    const allConditions = Object.keys(CONDITIONS) as ConditionKey[];

    for (let sample = 0; sample < 300; sample += 1) {
      const conditions = new Set(
        random.sample(allConditions, random.int(1, 5)),
      );
      const profile = buildClinicalProfile(
        random,
        conditions,
        random.chance(0.5) ? 'female' : 'male',
        window,
      );

      // A Escala de Braden fica so em rascunho: nunca recebe registro.
      for (const template of Object.values(FORM_TEMPLATES).filter(
        (form) => form.key !== 'braden',
      )) {
        const answers = new Map<string, RawAnswer>();
        const at = random.float(window.start, window.end);

        for (const field of template.fields) {
          const raw = measure(
            template.key,
            field,
            {
              random,
              profile,
              at,
              progress: at / window.end,
              moment: random.pick(MOMENTS),
            },
            answers,
          );

          answers.set(field.slug, raw);

          if (field.required) expect(raw).toBeDefined();
          if (raw === undefined) continue;

          const parsed = parseFieldAnswer(
            {
              fieldType: field.type,
              requirement: field.required ? 'required' : 'optional',
              decimalPlaces:
                field.type === 'number' ? (field.decimalPlaces ?? 0) : null,
              scaleMin: field.scale?.[0] ?? null,
              scaleMax: field.scale?.[1] ?? null,
              options: field.options ?? null,
            },
            raw,
          );

          expect({ field: `${template.key}.${field.slug}`, parsed }).toEqual({
            field: `${template.key}.${field.slug}`,
            parsed: { kind: 'value', text: canonicalValue(field, raw) },
          });
        }
      }
    }
  });

  it('gera CPFs validos e sem repeticao', () => {
    const random = new DemoRandom(11);
    const used = new Set<string>();

    for (let index = 0; index < 500; index += 1) {
      expect(isValidCpf(generateCpf(random, used))).toBe(true);
    }

    expect(used.size).toBe(500);
  });
});
