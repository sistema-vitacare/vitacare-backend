/**
 * Catalogo ficticio da base de demonstracao. Pessoas, organizacoes e
 * documentos sao inventados; cidades e nomes de rua do interior paulista dao
 * verossimilhanca, mas nenhum endereco, CPF ou CNPJ corresponde a alguem.
 * Limiares das regras sao escolhas de exemplo de um profissional ficticio,
 * nao padrao clinico do produto (R04/R10).
 */

export type ProfileCode = 'admin' | 'professional' | 'caregiver' | 'family';

export type FieldType =
  'number' | 'scale' | 'boolean' | 'text' | 'single_choice' | 'multiple_choice';

export type FrequencyUnit = 'hours' | 'days' | 'weeks';

export interface DemoFieldTemplate {
  slug: string;
  name: string;
  type: FieldType;
  required: boolean;
  section: string | null;
  unit?: string;
  decimalPlaces?: number;
  scale?: [number, number];
  options?: string[];
  /** Campo acrescentado na versao 2 do formulario. */
  sinceVersion?: number;
}

export type FormKey =
  | 'vitals'
  | 'glycemia'
  | 'functional'
  | 'heart_failure'
  | 'respiratory'
  | 'screening'
  | 'braden';

export interface DemoFormTemplate {
  key: FormKey;
  name: string;
  description: string;
  trackingType: string;
  fields: DemoFieldTemplate[];
}

export interface DemoRuleTemplate {
  fieldSlug: string;
  name: string;
  description: string | null;
  operator: 'gt' | 'gte' | 'lt' | 'lte';
  reference: number;
  severity: 'critical' | 'warning' | 'info';
}

export const FORM_TEMPLATES: Readonly<Record<FormKey, DemoFormTemplate>> = {
  vitals: {
    key: 'vitals',
    name: 'Sinais vitais',
    description:
      'Aferição de pressão arterial, frequência cardíaca, temperatura e saturação na visita.',
    trackingType: 'Sinais vitais',
    fields: [
      {
        slug: 'systolic',
        name: 'Pressão arterial sistólica',
        type: 'number',
        required: true,
        section: 'Pressão arterial',
        unit: 'mmHg',
        decimalPlaces: 0,
      },
      {
        slug: 'diastolic',
        name: 'Pressão arterial diastólica',
        type: 'number',
        required: true,
        section: 'Pressão arterial',
        unit: 'mmHg',
        decimalPlaces: 0,
      },
      {
        slug: 'heart_rate',
        name: 'Frequência cardíaca',
        type: 'number',
        required: true,
        section: 'Sinais vitais',
        unit: 'bpm',
        decimalPlaces: 0,
      },
      {
        slug: 'respiratory_rate',
        name: 'Frequência respiratória',
        type: 'number',
        required: false,
        section: 'Sinais vitais',
        unit: 'irpm',
        decimalPlaces: 0,
        sinceVersion: 2,
      },
      {
        slug: 'temperature',
        name: 'Temperatura axilar',
        type: 'number',
        required: true,
        section: 'Sinais vitais',
        unit: '°C',
        decimalPlaces: 1,
      },
      {
        slug: 'spo2',
        name: 'Saturação de oxigênio (SpO2)',
        type: 'number',
        required: true,
        section: 'Sinais vitais',
        unit: '%',
        decimalPlaces: 0,
      },
      {
        slug: 'pain',
        name: 'Intensidade da dor',
        type: 'scale',
        required: false,
        section: 'Dor',
        scale: [0, 10],
      },
      {
        slug: 'notes',
        name: 'Observações da visita',
        type: 'text',
        required: false,
        section: 'Observações',
      },
    ],
  },
  glycemia: {
    key: 'glycemia',
    name: 'Controle glicêmico',
    description:
      'Glicemia capilar com o momento da medição e sinais de hipoglicemia.',
    trackingType: 'Glicemia',
    fields: [
      {
        slug: 'glucose',
        name: 'Glicemia capilar',
        type: 'number',
        required: true,
        section: 'Glicemia',
        unit: 'mg/dL',
        decimalPlaces: 0,
      },
      {
        slug: 'moment',
        name: 'Momento da medição',
        type: 'single_choice',
        required: true,
        section: 'Glicemia',
        options: [
          'Jejum',
          'Antes do almoço',
          '2 h após refeição',
          'Antes de dormir',
        ],
      },
      {
        slug: 'insulin',
        name: 'Insulina aplicada',
        type: 'boolean',
        required: false,
        section: 'Medicação',
      },
      {
        slug: 'hypo_signs',
        name: 'Sinais de hipoglicemia',
        type: 'multiple_choice',
        required: false,
        section: 'Sintomas',
        options: [
          'Tremor',
          'Sudorese',
          'Tontura',
          'Confusão mental',
          'Fome intensa',
        ],
      },
    ],
  },
  functional: {
    key: 'functional',
    name: 'Avaliação funcional semanal',
    description:
      'Peso, alimentação, sono, humor, eliminações, pele e quedas da semana.',
    trackingType: 'Avaliação funcional',
    fields: [
      {
        slug: 'weight',
        name: 'Peso',
        type: 'number',
        required: true,
        section: 'Antropometria',
        unit: 'kg',
        decimalPlaces: 1,
      },
      {
        slug: 'food',
        name: 'Aceitação alimentar',
        type: 'single_choice',
        required: true,
        section: 'Alimentação',
        options: ['Boa', 'Regular', 'Ruim'],
      },
      {
        slug: 'sleep',
        name: 'Qualidade do sono',
        type: 'scale',
        required: true,
        section: 'Bem-estar',
        scale: [1, 5],
      },
      {
        slug: 'mood',
        name: 'Humor',
        type: 'single_choice',
        required: true,
        section: 'Bem-estar',
        options: ['Animado', 'Tranquilo', 'Desanimado', 'Agitado'],
      },
      {
        slug: 'bowel',
        name: 'Evacuações regulares',
        type: 'boolean',
        required: true,
        section: 'Eliminações',
      },
      {
        slug: 'skin',
        name: 'Lesão de pele presente',
        type: 'boolean',
        required: true,
        section: 'Pele',
      },
      {
        slug: 'falls',
        name: 'Quedas na semana',
        type: 'number',
        required: true,
        section: 'Segurança',
        decimalPlaces: 0,
      },
      {
        slug: 'notes',
        name: 'Observações',
        type: 'text',
        required: false,
        section: 'Observações',
      },
    ],
  },
  heart_failure: {
    key: 'heart_failure',
    name: 'Monitoramento de insuficiência cardíaca',
    description:
      'Peso diário, edema, falta de ar e diurese de pacientes com insuficiência cardíaca.',
    trackingType: 'Insuficiência cardíaca',
    fields: [
      {
        slug: 'weight',
        name: 'Peso em jejum',
        type: 'number',
        required: true,
        section: 'Congestão',
        unit: 'kg',
        decimalPlaces: 1,
      },
      {
        slug: 'edema',
        name: 'Edema de membros inferiores',
        type: 'scale',
        required: true,
        section: 'Congestão',
        scale: [0, 4],
      },
      {
        slug: 'dyspnea',
        name: 'Falta de ar',
        type: 'single_choice',
        required: true,
        section: 'Sintomas',
        options: [
          'Ausente',
          'Aos grandes esforços',
          'Aos pequenos esforços',
          'Em repouso',
        ],
      },
      {
        slug: 'diuresis',
        name: 'Diurese',
        type: 'single_choice',
        required: false,
        section: 'Sintomas',
        options: ['Normal', 'Diminuída', 'Aumentada'],
      },
    ],
  },
  respiratory: {
    key: 'respiratory',
    name: 'Monitoramento respiratório',
    description:
      'Saturação, uso de oxigênio domiciliar e dispneia de pacientes com doença pulmonar crônica.',
    trackingType: 'Respiratório',
    fields: [
      {
        slug: 'spo2',
        name: 'Saturação em ar ambiente',
        type: 'number',
        required: true,
        section: 'Oxigenação',
        unit: '%',
        decimalPlaces: 0,
      },
      {
        slug: 'oxygen',
        name: 'Uso de oxigênio domiciliar',
        type: 'boolean',
        required: true,
        section: 'Oxigenação',
      },
      {
        slug: 'flow',
        name: 'Fluxo de oxigênio',
        type: 'number',
        required: false,
        section: 'Oxigenação',
        unit: 'L/min',
        decimalPlaces: 1,
      },
      {
        slug: 'mmrc',
        name: 'Escala de dispneia (mMRC)',
        type: 'scale',
        required: true,
        section: 'Dispneia',
        scale: [0, 4],
      },
      {
        slug: 'sputum',
        name: 'Tosse com secreção',
        type: 'boolean',
        required: false,
        section: 'Sintomas',
      },
    ],
  },
  screening: {
    key: 'screening',
    name: 'Triagem de sintomas respiratórios',
    description:
      'Triagem usada no inverno para sintomas gripais na equipe de visita.',
    trackingType: 'Triagem',
    fields: [
      {
        slug: 'symptoms',
        name: 'Sintomas presentes',
        type: 'multiple_choice',
        required: true,
        section: 'Triagem',
        options: ['Febre', 'Tosse', 'Coriza', 'Dor de garganta', 'Nenhum'],
      },
      {
        slug: 'temperature',
        name: 'Temperatura axilar',
        type: 'number',
        required: true,
        section: 'Triagem',
        unit: '°C',
        decimalPlaces: 1,
      },
      {
        slug: 'contact',
        name: 'Contato com caso confirmado',
        type: 'boolean',
        required: true,
        section: 'Triagem',
      },
    ],
  },
  braden: {
    key: 'braden',
    name: 'Escala de Braden',
    description:
      'Risco de lesão por pressão. Em revisão pela enfermagem antes da publicação.',
    trackingType: 'Lesão por pressão',
    fields: [
      {
        slug: 'sensory',
        name: 'Percepção sensorial',
        type: 'scale',
        required: true,
        section: 'Braden',
        scale: [1, 4],
      },
      {
        slug: 'moisture',
        name: 'Umidade',
        type: 'scale',
        required: true,
        section: 'Braden',
        scale: [1, 4],
      },
      {
        slug: 'activity',
        name: 'Atividade',
        type: 'scale',
        required: true,
        section: 'Braden',
        scale: [1, 4],
      },
      {
        slug: 'mobility',
        name: 'Mobilidade',
        type: 'scale',
        required: true,
        section: 'Braden',
        scale: [1, 4],
      },
      {
        slug: 'nutrition',
        name: 'Nutrição',
        type: 'scale',
        required: true,
        section: 'Braden',
        scale: [1, 4],
      },
      {
        slug: 'friction',
        name: 'Fricção e cisalhamento',
        type: 'scale',
        required: true,
        section: 'Braden',
        scale: [1, 3],
      },
    ],
  },
};

/** Regras de exemplo por formulario, criadas pelo profissional ficticio. */
export const RULE_TEMPLATES: Readonly<
  Partial<Record<FormKey, DemoRuleTemplate[]>>
> = {
  vitals: [
    {
      fieldSlug: 'systolic',
      name: 'Pressão sistólica muito alta',
      description: 'Avisar a enfermagem e repetir a aferição em 15 minutos.',
      operator: 'gte',
      reference: 180,
      severity: 'critical',
    },
    {
      fieldSlug: 'systolic',
      name: 'Pressão sistólica baixa',
      description: null,
      operator: 'lte',
      reference: 90,
      severity: 'warning',
    },
    {
      fieldSlug: 'diastolic',
      name: 'Pressão diastólica muito alta',
      description: null,
      operator: 'gte',
      reference: 110,
      severity: 'critical',
    },
    {
      fieldSlug: 'heart_rate',
      name: 'Frequência cardíaca alta',
      description: null,
      operator: 'gt',
      reference: 115,
      severity: 'warning',
    },
    {
      fieldSlug: 'heart_rate',
      name: 'Frequência cardíaca baixa',
      description: null,
      operator: 'lt',
      reference: 50,
      severity: 'warning',
    },
    {
      fieldSlug: 'temperature',
      name: 'Febre',
      description: 'Comunicar o profissional responsável.',
      operator: 'gte',
      reference: 37.8,
      severity: 'warning',
    },
    {
      fieldSlug: 'spo2',
      name: 'Saturação baixa',
      description: 'Conferir o oxímetro e repetir com o paciente em repouso.',
      operator: 'lt',
      reference: 90,
      severity: 'critical',
    },
    {
      fieldSlug: 'pain',
      name: 'Dor intensa',
      description: null,
      operator: 'gte',
      reference: 8,
      severity: 'warning',
    },
  ],
  glycemia: [
    {
      fieldSlug: 'glucose',
      name: 'Glicemia baixa',
      description:
        'Seguir a orientação combinada para hipoglicemia e avisar a equipe.',
      operator: 'lt',
      reference: 70,
      severity: 'critical',
    },
    {
      fieldSlug: 'glucose',
      name: 'Glicemia muito alta',
      description: null,
      operator: 'gt',
      reference: 300,
      severity: 'warning',
    },
  ],
  functional: [
    {
      fieldSlug: 'falls',
      name: 'Queda registrada na semana',
      description: 'Avaliar ambiente e necessidade de fisioterapia.',
      operator: 'gte',
      reference: 1,
      severity: 'warning',
    },
    {
      fieldSlug: 'sleep',
      name: 'Sono muito ruim',
      description: null,
      operator: 'lte',
      reference: 1,
      severity: 'info',
    },
  ],
  heart_failure: [
    {
      fieldSlug: 'edema',
      name: 'Edema importante',
      description: 'Conferir ganho de peso e comunicar a cardiologia.',
      operator: 'gte',
      reference: 3,
      severity: 'warning',
    },
  ],
  respiratory: [
    {
      fieldSlug: 'spo2',
      name: 'Saturação baixa (DPOC)',
      description: null,
      operator: 'lt',
      reference: 88,
      severity: 'critical',
    },
    {
      fieldSlug: 'mmrc',
      name: 'Dispneia acentuada',
      description: null,
      operator: 'gte',
      reference: 3,
      severity: 'warning',
    },
  ],
};

export type ConditionKey =
  | 'hypertension'
  | 'diabetes2'
  | 'diabetes1'
  | 'heart_failure'
  | 'copd'
  | 'alzheimer'
  | 'parkinson'
  | 'stroke'
  | 'ckd'
  | 'atrial_fibrillation'
  | 'osteoarthritis'
  | 'hypothyroidism'
  | 'depression'
  | 'osteoporosis'
  | 'dyslipidemia';

/** Rotulo e prioridade: a condicao mais grave vira a principal. */
export const CONDITIONS: Readonly<
  Record<ConditionKey, { label: string; priority: number }>
> = {
  heart_failure: { label: 'Insuficiência cardíaca', priority: 1 },
  copd: { label: 'Doença pulmonar obstrutiva crônica (DPOC)', priority: 2 },
  alzheimer: { label: 'Doença de Alzheimer', priority: 3 },
  stroke: { label: 'Sequela de AVC isquêmico', priority: 4 },
  parkinson: { label: 'Doença de Parkinson', priority: 5 },
  ckd: { label: 'Doença renal crônica', priority: 6 },
  diabetes1: { label: 'Diabetes mellitus tipo 1', priority: 7 },
  diabetes2: { label: 'Diabetes mellitus tipo 2', priority: 8 },
  atrial_fibrillation: { label: 'Fibrilação atrial', priority: 9 },
  hypertension: { label: 'Hipertensão arterial sistêmica', priority: 10 },
  osteoarthritis: { label: 'Osteoartrose de joelhos', priority: 11 },
  depression: { label: 'Depressão', priority: 12 },
  hypothyroidism: { label: 'Hipotireoidismo', priority: 13 },
  osteoporosis: { label: 'Osteoporose', priority: 14 },
  dyslipidemia: { label: 'Dislipidemia', priority: 15 },
};

/** Probabilidade de cada condicao num paciente idoso acompanhado. */
export const ELDERLY_PREVALENCE: Readonly<Record<ConditionKey, number>> = {
  hypertension: 0.66,
  diabetes2: 0.34,
  diabetes1: 0,
  heart_failure: 0.15,
  copd: 0.11,
  alzheimer: 0.16,
  parkinson: 0.06,
  stroke: 0.1,
  ckd: 0.08,
  atrial_fibrillation: 0.09,
  osteoarthritis: 0.26,
  hypothyroidism: 0.12,
  depression: 0.1,
  osteoporosis: 0.15,
  dyslipidemia: 0.3,
};

export type DoseUnit =
  | 'mg'
  | 'mcg'
  | 'g'
  | 'ml'
  | 'iu'
  | 'drops'
  | 'tablet'
  | 'capsule'
  | 'application';

export type Route =
  'oral' | 'subcutaneous' | 'inhalation' | 'topical' | 'sublingual';

export interface DemoMedicationTemplate {
  name: string;
  dose: number;
  unit: DoseUnit;
  route: Route;
  times: string[];
  intervalDays?: number;
  notes?: string;
  /** Lembrete costuma ficar ligado (insulina, anticoagulante, jejum). */
  reminderCandidate?: boolean;
}

export const MEDICATIONS: Readonly<
  Partial<Record<ConditionKey, DemoMedicationTemplate[]>>
> = {
  hypertension: [
    {
      name: 'Losartana potássica',
      dose: 50,
      unit: 'mg',
      route: 'oral',
      times: ['08:00', '20:00'],
    },
    {
      name: 'Anlodipino',
      dose: 5,
      unit: 'mg',
      route: 'oral',
      times: ['08:00'],
    },
    {
      name: 'Hidroclorotiazida',
      dose: 25,
      unit: 'mg',
      route: 'oral',
      times: ['08:00'],
      notes: 'Tomar pela manhã para não atrapalhar o sono.',
    },
    {
      name: 'Enalapril',
      dose: 10,
      unit: 'mg',
      route: 'oral',
      times: ['08:00', '20:00'],
    },
  ],
  diabetes2: [
    {
      name: 'Metformina',
      dose: 850,
      unit: 'mg',
      route: 'oral',
      times: ['07:30', '19:30'],
      notes: 'Tomar junto com a refeição.',
    },
    {
      name: 'Gliclazida MR',
      dose: 60,
      unit: 'mg',
      route: 'oral',
      times: ['07:30'],
      notes: 'Tomar no café da manhã.',
    },
    {
      name: 'Insulina NPH',
      dose: 18,
      unit: 'iu',
      route: 'subcutaneous',
      times: ['07:00', '22:00'],
      notes: 'Aplicar no abdome, alternando o local.',
      reminderCandidate: true,
    },
  ],
  diabetes1: [
    {
      name: 'Insulina glargina',
      dose: 22,
      unit: 'iu',
      route: 'subcutaneous',
      times: ['22:00'],
      notes: 'Aplicar sempre no mesmo horário.',
      reminderCandidate: true,
    },
    {
      name: 'Insulina asparte',
      dose: 6,
      unit: 'iu',
      route: 'subcutaneous',
      times: ['07:00', '12:00', '19:00'],
      notes: 'Ajustar a dose conforme a contagem de carboidratos combinada.',
      reminderCandidate: true,
    },
  ],
  heart_failure: [
    {
      name: 'Furosemida',
      dose: 40,
      unit: 'mg',
      route: 'oral',
      times: ['08:00'],
      notes: 'Pesar antes de tomar.',
    },
    {
      name: 'Carvedilol',
      dose: 6.25,
      unit: 'mg',
      route: 'oral',
      times: ['08:00', '20:00'],
    },
    {
      name: 'Espironolactona',
      dose: 25,
      unit: 'mg',
      route: 'oral',
      times: ['08:00'],
    },
  ],
  copd: [
    {
      name: 'Formoterol + budesonida 12/400 mcg',
      dose: 1,
      unit: 'application',
      route: 'inhalation',
      times: ['08:00', '20:00'],
      notes: 'Enxaguar a boca após o uso.',
      reminderCandidate: true,
    },
    {
      name: 'Tiotrópio 2,5 mcg',
      dose: 2,
      unit: 'application',
      route: 'inhalation',
      times: ['08:00'],
    },
  ],
  alzheimer: [
    {
      name: 'Donepezila',
      dose: 10,
      unit: 'mg',
      route: 'oral',
      times: ['21:00'],
    },
    {
      name: 'Memantina',
      dose: 10,
      unit: 'mg',
      route: 'oral',
      times: ['08:00', '20:00'],
    },
  ],
  parkinson: [
    {
      name: 'Levodopa + benserazida 100/25 mg',
      dose: 1,
      unit: 'tablet',
      route: 'oral',
      times: ['07:00', '13:00', '19:00'],
      notes: 'Tomar 30 minutos antes das refeições.',
      reminderCandidate: true,
    },
  ],
  stroke: [
    {
      name: 'Ácido acetilsalicílico',
      dose: 100,
      unit: 'mg',
      route: 'oral',
      times: ['12:00'],
      notes: 'Tomar após o almoço.',
    },
    {
      name: 'Clopidogrel',
      dose: 75,
      unit: 'mg',
      route: 'oral',
      times: ['12:00'],
    },
  ],
  ckd: [
    {
      name: 'Carbonato de cálcio',
      dose: 500,
      unit: 'mg',
      route: 'oral',
      times: ['12:00'],
    },
    {
      name: 'Alfaepoetina',
      dose: 4000,
      unit: 'iu',
      route: 'subcutaneous',
      times: ['10:00'],
      intervalDays: 7,
      notes: 'Aplicação semanal.',
    },
  ],
  atrial_fibrillation: [
    {
      name: 'Apixabana',
      dose: 5,
      unit: 'mg',
      route: 'oral',
      times: ['08:00', '20:00'],
      reminderCandidate: true,
    },
  ],
  osteoarthritis: [
    {
      name: 'Paracetamol',
      dose: 750,
      unit: 'mg',
      route: 'oral',
      times: ['08:00', '16:00'],
    },
  ],
  hypothyroidism: [
    {
      name: 'Levotiroxina sódica',
      dose: 75,
      unit: 'mcg',
      route: 'oral',
      times: ['06:00'],
      notes: 'Em jejum, 30 minutos antes do café.',
      reminderCandidate: true,
    },
  ],
  depression: [
    {
      name: 'Sertralina',
      dose: 50,
      unit: 'mg',
      route: 'oral',
      times: ['08:00'],
    },
  ],
  osteoporosis: [
    {
      name: 'Alendronato de sódio',
      dose: 70,
      unit: 'mg',
      route: 'oral',
      times: ['06:00'],
      intervalDays: 7,
      notes: 'Em jejum, com um copo de água, e ficar 30 minutos sem deitar.',
    },
    {
      name: 'Colecalciferol',
      dose: 7000,
      unit: 'iu',
      route: 'oral',
      times: ['12:00'],
      intervalDays: 7,
    },
  ],
  dyslipidemia: [
    {
      name: 'Sinvastatina',
      dose: 20,
      unit: 'mg',
      route: 'oral',
      times: ['21:00'],
    },
    {
      name: 'Atorvastatina',
      dose: 20,
      unit: 'mg',
      route: 'oral',
      times: ['21:00'],
    },
  ],
};

/** Medicamentos de uso comum, sem condicao especifica. */
export const COMMON_MEDICATIONS: DemoMedicationTemplate[] = [
  {
    name: 'Omeprazol',
    dose: 20,
    unit: 'mg',
    route: 'oral',
    times: ['07:00'],
    notes: 'Em jejum.',
  },
  {
    name: 'Clonazepam 2,5 mg/mL',
    dose: 5,
    unit: 'drops',
    route: 'oral',
    times: ['21:30'],
  },
];

/** Tratamentos de curta duracao, com data de fim. */
export const SHORT_COURSES: DemoMedicationTemplate[] = [
  {
    name: 'Amoxicilina + clavulanato 875/125 mg',
    dose: 1,
    unit: 'tablet',
    route: 'oral',
    times: ['08:00', '20:00'],
    notes: 'Tratamento por 7 dias.',
    reminderCandidate: true,
  },
  {
    name: 'Cefalexina',
    dose: 500,
    unit: 'mg',
    route: 'oral',
    times: ['06:00', '12:00', '18:00', '00:00'],
    notes: 'Tratamento por 7 dias para infecção de pele.',
    reminderCandidate: true,
  },
  {
    name: 'Prednisona',
    dose: 20,
    unit: 'mg',
    route: 'oral',
    times: ['08:00'],
    notes: 'Tratamento por 5 dias.',
  },
];

export const ELDERLY_FEMALE = [
  'Maria Aparecida',
  'Maria José',
  'Benedita',
  'Terezinha',
  'Lourdes',
  'Nair',
  'Dirce',
  'Irene',
  'Cleusa',
  'Odete',
  'Aparecida',
  'Conceição',
  'Sebastiana',
  'Zilda',
  'Neusa',
  'Ivone',
  'Alzira',
  'Marlene',
  'Iracema',
  'Jandira',
  'Luzia',
  'Rosa',
  'Helena',
  'Antônia',
  'Geralda',
  'Dalva',
  'Ilda',
  'Nilza',
  'Olga',
  'Yolanda',
  'Hilda',
  'Cecília',
  'Josefa',
  'Laura',
  'Leonor',
  'Celina',
  'Zélia',
  'Vera Lúcia',
  'Maria do Carmo',
  'Eunice',
  'Elza',
  'Ruth',
  'Ana Maria',
  'Sônia',
];

export const ELDERLY_MALE = [
  'José Carlos',
  'Antônio',
  'Sebastião',
  'Geraldo',
  'Osvaldo',
  'Joaquim',
  'Ademar',
  'Wilson',
  'Nelson',
  'Benedito',
  'Luiz Carlos',
  'João Batista',
  'Francisco',
  'Pedro',
  'Manoel',
  'Waldemar',
  'Alcides',
  'Orlando',
  'Aparecido',
  'Valdir',
  'Jair',
  'Mário',
  'Rubens',
  'Hélio',
  'Armando',
  'Edson',
  'Osmar',
  'Lázaro',
  'Durval',
  'Milton',
  'Délcio',
  'Raimundo',
  'Paulo Roberto',
  'Jorge',
];

export const ADULT_FEMALE = [
  'Cláudia',
  'Sandra',
  'Márcia',
  'Adriana',
  'Silvia',
  'Rosângela',
  'Patrícia',
  'Luciana',
  'Simone',
  'Eliane',
  'Cristiane',
  'Andréa',
  'Valéria',
  'Fabiana',
  'Kátia',
  'Denise',
  'Mônica',
  'Regina',
  'Elaine',
  'Rita de Cássia',
];

export const ADULT_MALE = [
  'Carlos Eduardo',
  'Marcos',
  'Ricardo',
  'Sérgio',
  'Fábio',
  'Alexandre',
  'Rogério',
  'Márcio',
  'Luciano',
  'Anderson',
  'Fernando',
  'Roberto',
  'Eduardo',
  'Júlio César',
  'Renato',
  'Wagner',
];

export const YOUNG_FEMALE = [
  'Camila',
  'Juliana',
  'Larissa',
  'Fernanda',
  'Aline',
  'Renata',
  'Vanessa',
  'Daniela',
  'Letícia',
  'Bianca',
  'Gabriela',
  'Natália',
  'Tatiane',
  'Priscila',
  'Jéssica',
  'Bruna',
  'Carolina',
  'Mariana',
  'Amanda',
  'Thaís',
  'Beatriz',
  'Isabela',
  'Paula',
  'Débora',
];

export const YOUNG_MALE = [
  'Rafael',
  'Thiago',
  'Bruno',
  'Gustavo',
  'Marcelo',
  'Rodrigo',
  'Felipe',
  'Leonardo',
  'Diego',
  'Lucas',
  'Vinícius',
  'Matheus',
  'Henrique',
  'Caio',
  'André',
  'Guilherme',
  'Danilo',
  'Murilo',
];

export const SURNAMES = [
  'Silva',
  'Santos',
  'Oliveira',
  'Souza',
  'Rodrigues',
  'Ferreira',
  'Alves',
  'Pereira',
  'Lima',
  'Gomes',
  'Costa',
  'Ribeiro',
  'Martins',
  'Carvalho',
  'Almeida',
  'Lopes',
  'Soares',
  'Fernandes',
  'Vieira',
  'Barbosa',
  'Rocha',
  'Dias',
  'Nascimento',
  'Andrade',
  'Moreira',
  'Nunes',
  'Marques',
  'Machado',
  'Mendes',
  'Freitas',
  'Cardoso',
  'Ramos',
  'Gonçalves',
  'Santana',
  'Teixeira',
  'Moraes',
  'Pinto',
  'Correia',
  'Batista',
  'Campos',
  'Araújo',
  'Monteiro',
  'Bueno',
  'Prado',
  'Toledo',
  'Bertolini',
  'Rossi',
  'Ferraz',
  'Brandão',
  'Siqueira',
  'Fagundes',
  'Pacheco',
  'Zanetti',
  'Galvão',
  'Matsumoto',
  'Tanaka',
  'Nakamura',
  'Rinaldi',
  'Castilho',
  'Junqueira',
  'Arantes',
  'Meirelles',
  'Bernardes',
  'Paiva',
  'Furlan',
  'Garcia',
  'Spinelli',
  'Bianchi',
];

export const HEALTH_PLANS = [
  'Unimed',
  'Unimed',
  'Unimed',
  'SUS',
  'SUS',
  'Bradesco Saúde',
  'SulAmérica Saúde',
  'Amil',
  'São Francisco Saúde',
  'Cassi',
  'IAMSPE',
  'Particular',
];

export const PATIENT_NOTES = [
  'Mora com a filha, que acompanha as visitas.',
  'Usa andador para se locomover dentro de casa.',
  'Alergia a dipirona.',
  'Prefere as visitas pela manhã.',
  'Deambula com auxílio. Risco de queda.',
  'Dieta pastosa por disfagia leve.',
  'Usa prótese dentária; conferir adaptação nas refeições.',
  'Reside sozinho; vizinha tem a chave de emergência.',
  'Familiar pede contato por telefone após alteração na medicação.',
  'Hipoacusia: falar devagar e de frente para o paciente.',
];

export const VISIT_NOTES = [
  'Paciente tranquilo, sem queixas no momento.',
  'Aceitou bem o café da manhã.',
  'Refere dor no joelho direito ao caminhar.',
  'Familiar relata noite agitada.',
  'Realizado curativo em região sacral, sem sinais de infecção.',
  'Paciente sonolento durante a visita, mas responsivo.',
  'Orientada a filha sobre a hidratação ao longo do dia.',
  'Caminhou no quintal com supervisão.',
  'Refere tontura ao levantar; orientado a levantar devagar.',
  'Boa interação durante a visita.',
  'Queixa de constipação há dois dias.',
  'Medicações conferidas com a caixa organizadora.',
];

export const FUNCTIONAL_NOTES = [
  'Semana sem intercorrências.',
  'Família relata que comeu menos no fim de semana.',
  'Participou da atividade em grupo.',
  'Hiperemia em calcâneo esquerdo; reforçada a mudança de decúbito.',
  'Teve episódio de confusão no fim da tarde, resolvido espontaneamente.',
  'Dormiu melhor após ajuste do horário do diurético.',
];

export const ANNULMENT_REASONS = [
  'Valor da pressão digitado errado; registrei novamente.',
  'Registro lançado no paciente errado.',
  'Medição repetida por engano.',
  'Glicemia lançada com o momento errado; registro refeito.',
];

export interface DemoCity {
  name: string;
  state: string;
  zipPrefix: string;
  districts: string[];
  streets: string[];
}

export const CITIES = {
  ribeiraoPreto: {
    name: 'Ribeirão Preto',
    state: 'SP',
    zipPrefix: '140',
    districts: [
      'Jardim Sumaré',
      'Vila Seixas',
      'Jardim Irajá',
      'Campos Elíseos',
      'Ribeirânia',
      'Jardim Paulista',
      'Alto da Boa Vista',
      'Vila Tibério',
      'Jardim América',
      'Centro',
    ],
    streets: [
      'Rua Garibaldi',
      'Rua Cerqueira César',
      'Rua Tibiriçá',
      'Rua Lafaiete',
      'Rua Américo Brasiliense',
      'Rua São Sebastião',
      'Rua Marcondes Salgado',
      'Rua Visconde de Inhaúma',
      'Rua Florêncio de Abreu',
      'Rua Prudente de Morais',
      'Rua Bernardino de Campos',
      'Rua Duque de Caxias',
    ],
  },
  franca: {
    name: 'Franca',
    state: 'SP',
    zipPrefix: '144',
    districts: [
      'Centro',
      'Estação',
      'Cidade Nova',
      'Jardim Paulistano',
      'Vila Santa Cruz',
      'São José',
      'Jardim Petráglia',
      'Jardim Consolação',
      'Parque Universitário',
    ],
    streets: [
      'Rua Voluntários da Franca',
      'Rua Major Claudiano',
      'Rua General Telles',
      'Rua Campos Salles',
      'Rua Couto Magalhães',
      'Rua Saldanha Marinho',
      'Rua Monsenhor Rosa',
      'Avenida Champagnat',
    ],
  },
  araraquara: {
    name: 'Araraquara',
    state: 'SP',
    zipPrefix: '148',
    districts: [
      'Centro',
      'Vila Xavier',
      'Jardim Primavera',
      'Carmo',
      'Fonte',
      'Vila Harmonia',
      'Jardim Brasil',
      'Santana',
      'Quitandinha',
    ],
    streets: [
      'Avenida Bento de Abreu',
      'Rua São Bento',
      'Rua Voluntários da Pátria',
      'Avenida Duque de Caxias',
      'Rua Padre Duarte',
      'Rua Gonçalves Dias',
      'Rua Carlos Gomes',
      'Avenida Sete de Setembro',
    ],
  },
  saoCarlos: {
    name: 'São Carlos',
    state: 'SP',
    zipPrefix: '135',
    districts: [
      'Centro',
      'Vila Prado',
      'Jardim Bethânia',
      'Cidade Jardim',
      'Vila Nery',
      'Jardim São Carlos',
      'Santa Felícia',
      'Parque Arnold Schimidt',
    ],
    streets: [
      'Rua Episcopal',
      'Rua Nove de Julho',
      'Rua Major José Inácio',
      'Avenida São Carlos',
      'Rua Dona Alexandrina',
      'Rua Conde do Pinhal',
      'Rua XV de Novembro',
      'Rua Jesuíno de Arruda',
    ],
  },
  barretos: {
    name: 'Barretos',
    state: 'SP',
    zipPrefix: '147',
    districts: [
      'Centro',
      'Fortaleza',
      'Ibirapuera',
      'América',
      'Bom Jesus',
      'Celina',
      'Pedro Cavalini',
    ],
    streets: [
      'Rua 20',
      'Rua 18',
      'Avenida 13',
      'Rua 24',
      'Rua 30',
      'Avenida 15',
      'Rua 22',
    ],
  },
  bebedouro: {
    name: 'Bebedouro',
    state: 'SP',
    zipPrefix: '147',
    districts: [
      'Centro',
      'Jardim Ciranda',
      'Vila Paulista',
      'Jardim Primavera',
      'Jardim Eldorado',
    ],
    streets: [
      'Rua Coronel Conrado Caldeira',
      'Rua Lucas Evangelista',
      'Avenida Raul Furquim',
      'Rua Prudente de Morais',
      'Rua Sete de Setembro',
    ],
  },
} satisfies Record<string, DemoCity>;

export interface DemoFormUse {
  template: FormKey;
  audience: 'organization' | 'patients';
  frequency: { interval: number; unit: FrequencyUnit } | null;
  /** Ritmo dos registros: visita a cada N dias, semanal ou duas medidas por dia. */
  cadence: 'visits' | 'weekly' | 'twice_daily' | 'daily';
  /** Dias desde a publicacao da versao 1 (limitado ao inicio da organizacao). */
  publishedDaysAgo: number;
  /** Publica a versao 2 (campos `sinceVersion: 2`). */
  secondVersionDaysAgo?: number;
  deactivatedDaysAgo?: number;
  /** Rascunho aberto sobre a versao vigente. */
  pendingDraft?: boolean;
  /** Nunca publicado: fica em rascunho. */
  draftOnly?: boolean;
}

export interface DemoOrganizationSpec {
  code: string;
  tradeName: string;
  legalName: string;
  domain: string;
  phone: string;
  city: DemoCity;
  ipPrefix: string;
  plan: 'basic' | 'enterprise';
  createdDaysAgo: number;
  deactivatedDaysAgo?: number;
  /** Pacientes acompanhados e faixa de idade. */
  patients: number;
  ageRange: [number, number];
  /** So diabeticos (consultorio de endocrinologia). */
  diabetesClinic?: boolean;
  admins: number;
  professionals: number;
  caregivers: number;
  /** Fracao de pacientes com familiar cadastrado. */
  familyRatio: number;
  /** Limite de usuarios ativos + pendentes (familiares param nele). */
  userCap: number;
  /** Todos os cuidadores atendem todos os residentes (ILPI). */
  sharedCare?: boolean;
  /** Intervalo tipico entre visitas, em dias. */
  visitGapDays: [number, number];
  forms: DemoFormUse[];
  fixedAdminName?: string;
}

export const DEMO_ORGANIZATIONS: DemoOrganizationSpec[] = [
  {
    code: 'santa-clara-geriatria',
    tradeName: 'Santa Clara Geriatria',
    legalName: 'Santa Clara Clínica Geriátrica e Cuidados Ltda.',
    domain: 'santaclarageriatria.test',
    phone: '1636250400',
    city: CITIES.ribeiraoPreto,
    ipPrefix: '203.0.113',
    plan: 'enterprise',
    createdDaysAgo: 240,
    patients: 38,
    ageRange: [66, 96],
    admins: 2,
    professionals: 4,
    caregivers: 8,
    familyRatio: 0.5,
    userCap: 50,
    visitGapDays: [1, 2],
    forms: [
      {
        template: 'vitals',
        audience: 'organization',
        frequency: { interval: 3, unit: 'days' },
        cadence: 'visits',
        publishedDaysAgo: 220,
        secondVersionDaysAgo: 45,
        pendingDraft: true,
      },
      {
        template: 'glycemia',
        audience: 'patients',
        frequency: { interval: 1, unit: 'days' },
        cadence: 'twice_daily',
        publishedDaysAgo: 210,
      },
      {
        template: 'functional',
        audience: 'organization',
        frequency: { interval: 1, unit: 'weeks' },
        cadence: 'weekly',
        publishedDaysAgo: 200,
      },
      {
        template: 'heart_failure',
        audience: 'patients',
        frequency: { interval: 2, unit: 'days' },
        cadence: 'daily',
        publishedDaysAgo: 150,
      },
      {
        template: 'braden',
        audience: 'organization',
        frequency: null,
        cadence: 'weekly',
        publishedDaysAgo: 6,
        draftOnly: true,
      },
    ],
  },
  {
    code: 'bem-viver-home-care',
    tradeName: 'Bem Viver Home Care',
    legalName: 'Bem Viver Assistência Domiciliar Ltda.',
    domain: 'bemviverhomecare.test',
    phone: '1637224815',
    city: CITIES.franca,
    ipPrefix: '198.51.100',
    plan: 'enterprise',
    createdDaysAgo: 200,
    patients: 30,
    ageRange: [64, 94],
    admins: 1,
    professionals: 3,
    caregivers: 7,
    familyRatio: 0.55,
    userCap: 50,
    visitGapDays: [1, 3],
    forms: [
      {
        template: 'vitals',
        audience: 'organization',
        frequency: { interval: 4, unit: 'days' },
        cadence: 'visits',
        publishedDaysAgo: 190,
      },
      {
        template: 'glycemia',
        audience: 'patients',
        frequency: { interval: 1, unit: 'days' },
        cadence: 'twice_daily',
        publishedDaysAgo: 185,
      },
      {
        template: 'respiratory',
        audience: 'patients',
        frequency: { interval: 2, unit: 'days' },
        cadence: 'daily',
        publishedDaysAgo: 120,
      },
      {
        template: 'functional',
        audience: 'organization',
        frequency: { interval: 1, unit: 'weeks' },
        cadence: 'weekly',
        publishedDaysAgo: 180,
      },
      {
        template: 'screening',
        audience: 'organization',
        frequency: null,
        cadence: 'visits',
        publishedDaysAgo: 150,
        deactivatedDaysAgo: 70,
      },
    ],
  },
  {
    code: 'sao-lucas-atencao-domiciliar',
    tradeName: 'Hospital São Lucas - Atenção Domiciliar',
    legalName: 'Associação Beneficente Hospital São Lucas',
    domain: 'saolucasararaquara.test',
    phone: '1633017700',
    city: CITIES.araraquara,
    ipPrefix: '192.0.2',
    plan: 'enterprise',
    createdDaysAgo: 300,
    patients: 42,
    ageRange: [60, 95],
    admins: 2,
    professionals: 5,
    caregivers: 9,
    familyRatio: 0.45,
    userCap: 80,
    visitGapDays: [2, 3],
    forms: [
      {
        template: 'vitals',
        audience: 'organization',
        frequency: { interval: 4, unit: 'days' },
        cadence: 'visits',
        publishedDaysAgo: 280,
        secondVersionDaysAgo: 60,
      },
      {
        template: 'heart_failure',
        audience: 'patients',
        frequency: { interval: 2, unit: 'days' },
        cadence: 'daily',
        publishedDaysAgo: 270,
      },
      {
        template: 'respiratory',
        audience: 'patients',
        frequency: { interval: 2, unit: 'days' },
        cadence: 'daily',
        publishedDaysAgo: 260,
      },
      {
        template: 'functional',
        audience: 'organization',
        frequency: { interval: 1, unit: 'weeks' },
        cadence: 'weekly',
        publishedDaysAgo: 250,
      },
    ],
  },
  {
    code: 'consultorio-helena-prado',
    tradeName: 'Consultório Dra. Helena Prado',
    legalName: 'Helena Prado Serviços Médicos Ltda.',
    domain: 'helenaprado.test',
    phone: '1633714090',
    city: CITIES.saoCarlos,
    ipPrefix: '203.0.113',
    plan: 'basic',
    createdDaysAgo: 150,
    patients: 22,
    ageRange: [42, 82],
    diabetesClinic: true,
    admins: 1,
    professionals: 1,
    caregivers: 4,
    familyRatio: 0.15,
    userCap: 10,
    visitGapDays: [5, 7],
    fixedAdminName: 'Helena Bernardes Prado',
    forms: [
      {
        template: 'glycemia',
        audience: 'organization',
        frequency: { interval: 1, unit: 'days' },
        cadence: 'twice_daily',
        publishedDaysAgo: 140,
      },
      {
        template: 'vitals',
        audience: 'organization',
        frequency: { interval: 1, unit: 'weeks' },
        cadence: 'visits',
        publishedDaysAgo: 140,
      },
    ],
  },
  {
    code: 'recanto-dos-ipes',
    tradeName: 'Residencial Recanto dos Ipês',
    legalName: 'Recanto dos Ipês Residencial para Idosos Ltda.',
    domain: 'recantodosipes.test',
    phone: '1733224618',
    city: CITIES.barretos,
    ipPrefix: '198.51.100',
    plan: 'basic',
    createdDaysAgo: 130,
    patients: 26,
    ageRange: [70, 98],
    admins: 1,
    professionals: 2,
    caregivers: 4,
    familyRatio: 0.12,
    userCap: 10,
    sharedCare: true,
    visitGapDays: [1, 1],
    forms: [
      {
        template: 'vitals',
        audience: 'organization',
        frequency: { interval: 2, unit: 'days' },
        cadence: 'visits',
        publishedDaysAgo: 125,
      },
      {
        template: 'functional',
        audience: 'organization',
        frequency: { interval: 1, unit: 'weeks' },
        cadence: 'weekly',
        publishedDaysAgo: 120,
      },
      {
        template: 'glycemia',
        audience: 'patients',
        frequency: { interval: 1, unit: 'days' },
        cadence: 'twice_daily',
        publishedDaysAgo: 120,
      },
    ],
  },
  {
    code: 'cuidar-mais',
    tradeName: 'Cuidar Mais Assistência Domiciliar',
    legalName: 'Cuidar Mais Serviços de Saúde Ltda.',
    domain: 'cuidarmais.test',
    phone: '1733421277',
    city: CITIES.bebedouro,
    ipPrefix: '192.0.2',
    plan: 'basic',
    createdDaysAgo: 180,
    deactivatedDaysAgo: 15,
    patients: 9,
    ageRange: [65, 92],
    admins: 1,
    professionals: 1,
    caregivers: 2,
    familyRatio: 0.25,
    userCap: 10,
    visitGapDays: [1, 3],
    forms: [
      {
        template: 'vitals',
        audience: 'organization',
        frequency: { interval: 4, unit: 'days' },
        cadence: 'visits',
        publishedDaysAgo: 170,
      },
    ],
  },
];

/** Administradores master pedidos por Mateus em 2026-11-30 (pessoas reais do time). */
export const DEMO_MASTERS = [
  { name: 'Enzo Shimada Daun', email: 'enzoshimadadaun@gmail.com' },
  { name: 'Mateus Ávila', email: 'mateusmenavila@gmail.com' },
  { name: 'Miguel Berlese', email: 'miguelberlese14@gmail.com' },
];

export const FAMILY_RELATIONS_BY_SEX = {
  female: ['Filha', 'Filha', 'Neta', 'Sobrinha', 'Nora', 'Irmã', 'Esposa'],
  male: ['Filho', 'Filho', 'Neto', 'Sobrinho', 'Genro', 'Irmão', 'Marido'],
};
