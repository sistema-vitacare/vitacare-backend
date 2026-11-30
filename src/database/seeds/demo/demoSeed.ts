import { createHash, randomUUID } from 'node:crypto';
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import type { DataSource, EntityManager } from 'typeorm';

import { PLATFORM_ADMIN_PERMISSIONS } from '@/modules/Access/access.permissions';
import { grantPermissions } from '@/modules/Access/repositories/permissionGrant.repository';
import { provisionTenantProfiles } from '@/modules/Access/repositories/tenantProfileProvisioning.repository';
import { alertMessage } from '@/modules/Alert/policies/alertMessage.policy';
import type { PasswordHasher } from '@/modules/Auth/security/passwordHasher';
import {
  absenceMessage,
  reminderMessage,
} from '@/modules/Automation/policies/scheduledAlertMessage.policy';
import {
  absenceDueDates,
  reminderOccurrences,
} from '@/modules/Automation/policies/scheduledOccurrences.policy';
import {
  ABSENCE_SEVERITY,
  ABSENCE_TITLE,
  FAR_FUTURE,
  REMINDER_SEVERITY,
  REMINDER_TITLE,
} from '@/modules/Automation/types/automation.types';
import { brazilLocalToInstant } from '@/modules/Medication/policies/medicationSchedule.policy';

import { DEV_PASSWORD } from '../devSeed';
import {
  ADULT_FEMALE,
  ADULT_MALE,
  ANNULMENT_REASONS,
  COMMON_MEDICATIONS,
  CONDITIONS,
  type ConditionKey,
  DEMO_MASTERS,
  DEMO_ORGANIZATIONS,
  type DemoFieldTemplate,
  type DemoFormTemplate,
  type DemoFormUse,
  type DemoMedicationTemplate,
  type DemoOrganizationSpec,
  ELDERLY_FEMALE,
  ELDERLY_MALE,
  ELDERLY_PREVALENCE,
  FAMILY_RELATIONS_BY_SEX,
  FORM_TEMPLATES,
  HEALTH_PLANS,
  MEDICATIONS,
  PATIENT_NOTES,
  type ProfileCode,
  RULE_TEMPLATES,
  SHORT_COURSES,
  SURNAMES,
  VISIT_NOTES,
  YOUNG_FEMALE,
  YOUNG_MALE,
} from './demoCatalog';
import {
  buildClinicalProfile,
  canonicalValue,
  type ClinicalProfile,
  type GlucoseMoment,
  measure,
  type RawAnswer,
} from './demoClinical';
import { simplePdf, woundImagePng } from './demoFiles';
import {
  addDays,
  addMs,
  clock,
  DAY_MS,
  DemoRandom,
  generateCnpj,
  generateCpf,
  HOUR_MS,
  localDay,
  localInstant,
  maxDate,
  minDate,
  MINUTE_MS,
} from './demoRandom';
import { insertRows, type Row } from './demoWriter';

/** Mesma senha do seed de desenvolvimento; so existe fora de producao. */
export const DEMO_PASSWORD = DEV_PASSWORD;

export const DEMO_ORGANIZATION_CODES = DEMO_ORGANIZATIONS.map(
  (org) => org.code,
);

/** Semente fixa: a mesma base a cada execucao, deslocada para a data de hoje. */
const SEED = 20261130;

/** Dias de uso simulado; o monitoramento de ausencia comeca no inicio dele. */
const HISTORY_DAYS = 90;

const PLATFORM_CODE = 'vitacare';

const PERSONAL_DOMAINS = [
  'gmail.test',
  'outlook.test',
  'yahoo.test',
  'uol.test',
];

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
];

/** Ordem de gravacao respeitando as FKs; `organizations` vai antes, sozinha. */
const TABLE_ORDER = [
  'users',
  'plan_change_requests',
  'organization_plan_terms',
  'patients',
  'user_patients',
  'follow_up_forms',
  'follow_up_form_versions',
  'follow_up_form_fields',
  'follow_up_form_patients',
  'alert_rules',
  'follow_up_records',
  'follow_up_responses',
  'follow_up_response_items',
  'follow_up_attachments',
  'medications',
  'medication_reminders',
  'alerts',
  'follow_up_absence_monitors',
  'notification_preferences',
  'alert_notifications',
  'notification_deliveries',
  'user_invitations',
  'terms_acceptances',
  'audit_events',
] as const;

type TableName = (typeof TABLE_ORDER)[number];

export interface DemoSeedOptions {
  /** Grava os arquivos dos anexos em `storagePath` (mesmo volume da API). */
  attachments: boolean;
  storagePath: string;
  /** Senha das contas criadas; padrao, a de desenvolvimento. */
  password?: string;
  /**
   * Base de demonstracao em producao (decisao de Mateus em 2026-11-30): nenhum
   * usuario ficticio recebe e-mail (os enderecos `.test` nao existem e o SMTP
   * de producao esta ligado) e nenhum termo de plano vence, para o aviso de
   * vencimento nao disparar.
   */
  production?: boolean;
}

export interface DemoAccount {
  organizationCode: string;
  profile: string;
  name: string;
  email: string;
  status: string;
}

export interface DemoSeedResult {
  /** `false` quando as organizacoes de demonstracao ja existiam. */
  applied: boolean;
  mastersCreated: number;
  counts: Array<[string, number]>;
  files: number;
  accounts: DemoAccount[];
}

type Sex = 'female' | 'male';
type LinkRole = 'responsible_professional' | 'caregiver' | 'family';
type AlertSource = 'reading' | 'absence' | 'medication_reminder';

interface UserModel {
  id: string;
  orgId: string;
  profile: ProfileCode | 'platform_admin';
  name: string;
  email: string;
  sex: Sex;
  createdAt: Date;
  activatedAt: Date | null;
  deactivatedAt: Date | null;
  pending: 'link' | 'temporary_password' | null;
  ip: string;
  lastAccessAt: Date | null;
}

interface LinkModel {
  id: string;
  userId: string;
  patientId: string;
  role: LinkRole;
  linkType: string | null;
  note: string | null;
  primary: boolean;
  createdAt: Date;
  revokedAt: Date | null;
}

interface PatientModel {
  id: string;
  name: string;
  sex: Sex;
  createdAt: Date;
  deactivatedAt: Date | null;
  conditions: Set<ConditionKey>;
  clinical: ClinicalProfile;
}

interface FieldModel {
  id: string;
  key: string;
  template: DemoFieldTemplate;
}

interface VersionModel {
  id: string;
  number: number | null;
  publishedAt: Date | null;
  fields: FieldModel[];
}

interface FormModel {
  id: string;
  use: DemoFormUse;
  template: DemoFormTemplate;
  name: string;
  publishedAt: Date | null;
  deactivatedAt: Date | null;
  versions: VersionModel[];
  keys: Map<string, string>;
  assignments: Map<string, Date>;
}

interface RuleModel {
  id: string;
  form: FormModel;
  fieldKey: string;
  patientId: string | null;
  name: string;
  operator: 'gt' | 'gte' | 'lt' | 'lte';
  reference: number;
  severity: 'critical' | 'warning' | 'info';
  createdAt: Date;
  deactivatedAt: Date | null;
}

interface ItemModel {
  id: string;
  field: FieldModel;
  value: string;
}

interface RecordModel {
  id: string;
  patient: PatientModel;
  form: FormModel;
  authorId: string;
  createdAt: Date;
  annulledAt: Date | null;
  items: ItemModel[];
}

interface AlertModel {
  id: string;
  patient: PatientModel;
  source: AlertSource;
  severity: 'critical' | 'warning' | 'info';
  generatedAt: Date;
  /** Autor do registro de origem (leitura), candidato a resolver. */
  authorId: string | null;
  columns: Row;
  auditAfter: Record<string, unknown>;
  resolvedAt: Date | null;
  resolvedBy: string | null;
}

interface PreferenceModel {
  organizationAlerts: boolean;
  channels: Record<
    AlertSource,
    { inApp: boolean; push: boolean; email: boolean }
  >;
}

interface OrgModel {
  id: string;
  spec: DemoOrganizationSpec;
  createdAt: Date;
  deactivatedAt: Date | null;
  profiles: Record<ProfileCode, string>;
  ddd: string;
  users: UserModel[];
  patients: PatientModel[];
  links: LinkModel[];
  forms: FormModel[];
  rules: RuleModel[];
  records: RecordModel[];
  alerts: AlertModel[];
  preferences: Map<string, PreferenceModel>;
}

interface MasterModel {
  id: string;
  name: string;
  ip: string;
}

interface TermsVersion {
  id: string;
  version: number;
  contentHash: string;
  publishedAt: Date;
}

const activeAt = (user: UserModel, at: Date): boolean =>
  user.activatedAt !== null &&
  user.activatedAt <= at &&
  (user.deactivatedAt === null || at < user.deactivatedAt);

const linkAt = (link: LinkModel, at: Date): boolean =>
  link.createdAt <= at && (link.revokedAt === null || at < link.revokedAt);

const ascii = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.|\.$/g, '');

const sha256 = (text: string): string =>
  createHash('sha256').update(text).digest('hex');

/** Historia de plano de cada organizacao (vigencia, solicitacoes, expansao). */
const PLAN_STORIES: Readonly<
  Record<string, 'upgrade' | 'expansion' | 'rejected' | 'expiring' | 'plain'>
> = {
  'santa-clara-geriatria': 'plain',
  'bem-viver-home-care': 'upgrade',
  'sao-lucas-atencao-domiciliar': 'expansion',
  'consultorio-helena-prado': 'rejected',
  'recanto-dos-ipes': 'expiring',
  'cuidar-mais': 'plain',
};

/** Dias atras em que a Bem Viver trocou o Basic pelo Enterprise. */
const UPGRADE_DAYS_AGO = 150;

/** Pacientes inativados durante o periodo, por organizacao. */
const INACTIVE_PATIENTS: Readonly<Record<string, number>> = {
  'santa-clara-geriatria': 2,
  'bem-viver-home-care': 1,
  'sao-lucas-atencao-domiciliar': 2,
  'recanto-dos-ipes': 1,
};

class DemoWorld {
  readonly random = new DemoRandom(SEED);
  readonly tables = new Map<TableName, Row[]>(
    TABLE_ORDER.map((name) => [name, []]),
  );
  readonly files: Array<{ key: string; content: Buffer }> = [];
  readonly accounts: DemoAccount[] = [];
  readonly windowStart: Date;
  private readonly documents = new Set<string>();

  constructor(
    readonly now: Date,
    readonly passwordHash: string,
    readonly plans: Record<'basic' | 'enterprise', string>,
    readonly platformId: string,
    readonly masters: MasterModel[],
    readonly terms: TermsVersion | null,
    readonly attachments: boolean,
    readonly production: boolean,
  ) {
    this.windowStart = addMs(now, -HISTORY_DAYS * DAY_MS);
  }

  push(table: TableName, row: Row): void {
    this.tables.get(table)!.push(row);
  }

  ago(days: number): Date {
    return addMs(this.now, -days * DAY_MS);
  }

  between(from: Date, to: Date): Date {
    return to <= from
      ? from
      : new Date(
          from.getTime() + this.random.next() * (to.getTime() - from.getTime()),
        );
  }

  /** Instante num horario local (minutos desde 00:00) do dia de `at`. */
  atLocal(at: Date, fromMinutes: number, toMinutes: number): Date {
    return localInstant(
      this.random,
      localDay(at),
      this.random.int(fromMinutes, toMinutes),
    );
  }

  audit(
    orgId: string,
    actor: UserModel | MasterModel | null,
    profileCode: string | null,
    action: string,
    entityType: string,
    entityId: string | null,
    afterValues: Record<string, unknown> | null,
    at: Date,
  ): void {
    this.push('audit_events', {
      id: randomUUID(),
      organization_id: orgId,
      actor_type: actor ? 'user' : 'system',
      actor_user_id: actor?.id ?? null,
      actor_profile_code: actor ? profileCode : null,
      action,
      entity_type: entityType,
      entity_id: entityId,
      before_values: null,
      after_values: afterValues ? JSON.stringify(afterValues) : null,
      request_id: actor ? randomUUID() : null,
      ip_address: actor ? actor.ip : null,
      occurred_at: at,
      created_at: at,
      deleted_at: null,
    });
  }

  /** Acao de um master sobre uma organizacao cliente (`insertAuditEventForTarget`). */
  auditAsMaster(
    master: MasterModel,
    targetOrgId: string,
    action: string,
    entityType: string,
    entityId: string,
    afterValues: Record<string, unknown> | null,
    at: Date,
  ): void {
    this.audit(
      targetOrgId,
      null,
      null,
      action,
      entityType,
      entityId,
      { ...afterValues, platformActorUserId: master.id },
      at,
    );
    this.audit(
      this.platformId,
      master,
      'platform_admin',
      action,
      entityType,
      entityId,
      afterValues,
      at,
    );
  }

  personName(
    sex: Sex,
    generation: 'elderly' | 'adult' | 'young',
    surname?: string,
  ): { first: string; full: string } {
    const first = this.random.pick(
      generation === 'elderly'
        ? sex === 'female'
          ? ELDERLY_FEMALE
          : ELDERLY_MALE
        : generation === 'adult'
          ? sex === 'female'
            ? ADULT_FEMALE
            : ADULT_MALE
          : sex === 'female'
            ? YOUNG_FEMALE
            : YOUNG_MALE,
    );
    let middle = this.random.pick(SURNAMES);
    let last = surname ?? this.random.pick(SURNAMES);

    while (middle === last) middle = this.random.pick(SURNAMES);
    if (surname === undefined && this.random.chance(0.15))
      last = this.random.pick(SURNAMES.filter((name) => name !== middle));

    return { first, full: `${first} ${middle} ${last}` };
  }

  cnpj(): string {
    for (;;) {
      const document = generateCnpj(this.random);

      if (!this.documents.has(document)) {
        this.documents.add(document);

        return document;
      }
    }
  }
}

class OrganizationSimulator {
  private readonly random: DemoRandom;
  private readonly cpfs = new Set<string>();
  private readonly patientCpfs = new Set<string>();
  private readonly emails = new Set<string>();

  constructor(
    private readonly world: DemoWorld,
    private readonly org: OrgModel,
  ) {
    this.random = world.random;
  }

  private get spec(): DemoOrganizationSpec {
    return this.org.spec;
  }

  private get end(): Date {
    return this.org.deactivatedAt ?? this.world.now;
  }

  run(): void {
    this.createStaff();
    this.createPlanHistory();
    this.createPatients();
    this.createCareLinks();
    this.createFamilies();
    this.createPendingUsers();
    this.createForms();
    this.createRules();
    this.createRecords();
    this.createReadingAlerts();
    this.createAbsenceAlerts();
    this.createMedications();
    this.createPreferences();
    this.resolveAlerts();
    this.createNotifications();
    this.createLoginsAndExports();
    this.writeRows();
  }

  // ---------------------------------------------------------------- usuarios

  private staff(profile: ProfileCode): UserModel[] {
    return this.org.users.filter(
      (user) => user.profile === profile && user.pending === null,
    );
  }

  private activeStaff(profile: ProfileCode, at: Date): UserModel[] {
    return this.staff(profile).filter((user) => activeAt(user, at));
  }

  private firstAdmin(): UserModel {
    return this.staff('admin')[0];
  }

  /** Quem age pela organizacao num instante: um admin ativo. */
  private adminAt(at: Date): UserModel {
    return this.activeStaff('admin', at)[0] ?? this.firstAdmin();
  }

  private email(
    first: string,
    full: string,
    domain: string,
    personal: boolean,
  ): string {
    const parts = full.split(' ');
    const base = `${ascii(first.split(' ')[0])}.${ascii(parts[parts.length - 1])}`;

    for (let attempt = 0; ; attempt += 1) {
      const suffix = personal
        ? String(this.random.int(10, 99))
        : attempt === 0
          ? ''
          : String(attempt + 1);
      const email = `${base}${suffix}@${domain}`;

      if (!this.emails.has(email)) {
        this.emails.add(email);

        return email;
      }
    }
  }

  private phone(): string {
    return `${this.org.ddd}9${this.random.digits(8)}`;
  }

  private addUser(input: {
    profile: ProfileCode;
    sex: Sex;
    name: { first: string; full: string };
    personal: boolean;
    createdAt: Date;
    activatedAt: Date | null;
    deactivatedAt?: Date | null;
    pending?: UserModel['pending'];
    createdBy: UserModel | null;
  }): UserModel {
    const latest = addMs(this.world.now, -this.random.float(5, 90) * MINUTE_MS);
    const activatedAt =
      input.activatedAt === null
        ? null
        : maxDate(
            addMs(input.createdAt, MINUTE_MS),
            minDate(input.activatedAt, latest),
          );
    const user: UserModel = {
      id: randomUUID(),
      orgId: this.org.id,
      profile: input.profile,
      name: input.name.full,
      email: this.email(
        input.name.first,
        input.name.full,
        input.personal ? this.random.pick(PERSONAL_DOMAINS) : this.spec.domain,
        input.personal,
      ),
      sex: input.sex,
      createdAt: input.createdAt,
      activatedAt,
      deactivatedAt: input.deactivatedAt ?? null,
      pending: input.pending ?? null,
      ip: input.personal
        ? `100.${this.random.int(64, 127)}.${this.random.int(0, 255)}.${this.random.int(1, 254)}`
        : `${this.spec.ipPrefix}.${this.random.int(10, 250)}`,
      lastAccessAt: null,
    };

    this.org.users.push(user);

    const channel = user.pending === 'link' ? 'email' : 'temporary_password';

    if (input.createdBy) {
      this.world.audit(
        this.org.id,
        input.createdBy,
        input.createdBy.profile,
        'user.created',
        'user',
        user.id,
        { profile: user.profile, channel },
        user.createdAt,
      );
    } else {
      this.world.audit(
        this.org.id,
        null,
        null,
        'user.created',
        'user',
        user.id,
        { reason: 'first_administrator' },
        user.createdAt,
      );
    }

    if (user.activatedAt) {
      this.world.audit(
        this.org.id,
        user,
        user.profile,
        'auth.first_access_completed',
        'user',
        user.id,
        null,
        user.activatedAt,
      );
    }

    return user;
  }

  private createStaff(): void {
    const spec = this.spec;
    const plan: Array<{ profile: ProfileCode; generation: 'adult' | 'young' }> =
      [
        ...Array.from({ length: spec.admins }, () => ({
          profile: 'admin' as const,
          generation: 'adult' as const,
        })),
        ...Array.from({ length: spec.professionals }, () => ({
          profile: 'professional' as const,
          generation: 'young' as const,
        })),
        ...Array.from({ length: spec.caregivers }, () => ({
          profile: 'caregiver' as const,
          generation: 'young' as const,
        })),
      ];
    const upgrade =
      PLAN_STORIES[spec.code] === 'upgrade'
        ? this.world.ago(UPGRADE_DAYS_AGO)
        : null;
    let cursor = addMs(this.org.createdAt, 5 * MINUTE_MS);

    plan.forEach((entry, index) => {
      const sex: Sex =
        entry.profile === 'caregiver'
          ? this.random.chance(0.8)
            ? 'female'
            : 'male'
          : this.random.chance(0.6)
            ? 'female'
            : 'male';
      const fixed = index === 0 && spec.fixedAdminName;
      const name = fixed
        ? {
            first: spec.fixedAdminName!.split(' ')[0],
            full: spec.fixedAdminName!,
          }
        : this.world.personName(fixed ? 'female' : sex, entry.generation);
      const createdAt =
        index === 0
          ? cursor
          : upgrade && index >= 5
            ? this.world.between(
                addMs(upgrade, DAY_MS),
                addMs(upgrade, 20 * DAY_MS),
              )
            : (cursor = addMs(cursor, this.random.float(4, 40) * HOUR_MS));

      this.addUser({
        profile: entry.profile,
        sex: fixed ? 'female' : sex,
        name,
        personal: false,
        createdAt,
        activatedAt: addMs(createdAt, this.random.float(1, 20) * HOUR_MS),
        createdBy: index === 0 ? null : this.firstAdmin(),
      });
    });

    if (spec.code === 'santa-clara-geriatria') {
      // Cuidadora que saiu da clinica e a substituta contratada antes da saida.
      const leaving = this.staff('caregiver')[0];
      const replacementAt = this.world.ago(28);

      leaving.deactivatedAt = this.world.ago(24);
      this.world.audit(
        this.org.id,
        this.firstAdmin(),
        'admin',
        'user.deactivated',
        'user',
        leaving.id,
        null,
        leaving.deactivatedAt,
      );
      this.addUser({
        profile: 'caregiver',
        sex: 'female',
        name: this.world.personName('female', 'young'),
        personal: false,
        createdAt: replacementAt,
        activatedAt: addMs(replacementAt, 5 * HOUR_MS),
        createdBy: this.firstAdmin(),
      });
    }

    for (const user of this.org.users) {
      this.world.accounts.push({
        organizationCode: spec.code,
        profile: user.profile,
        name: user.name,
        email: user.email,
        status: user.deactivatedAt ? 'inactive' : 'active',
      });
    }
  }

  /** Convite por link (aguardando o aceite) e senha provisoria ainda valida. */
  private createPendingUsers(): void {
    if (this.spec.code !== 'santa-clara-geriatria') return;

    const admin = this.firstAdmin();
    const invitedAt = this.world.ago(1.2);
    const caregiver = this.addUser({
      profile: 'caregiver',
      sex: 'female',
      name: this.world.personName('female', 'young'),
      personal: false,
      createdAt: invitedAt,
      activatedAt: null,
      pending: 'link',
      createdBy: admin,
    });
    const expiresAt = addMs(invitedAt, 72 * HOUR_MS);

    this.world.push('user_invitations', {
      id: randomUUID(),
      organization_id: this.org.id,
      user_id: caregiver.id,
      invited_by_user_id: admin.id,
      token_hash: sha256(
        `demo-invitation-${caregiver.id}-${this.random.hex(32)}`,
      ),
      expires_at: expiresAt,
      sent_at: addMs(invitedAt, 3000),
      consumed_at: null,
      revoked_at: null,
      revoked_reason: null,
      created_at: invitedAt,
      updated_at: addMs(invitedAt, 3000),
      deleted_at: null,
    });
    this.world.audit(
      this.org.id,
      null,
      null,
      'user.invitation_sent',
      'user',
      caregiver.id,
      { expiresAt: expiresAt.toISOString() },
      addMs(invitedAt, 3000),
    );

    const family = this.addUser({
      profile: 'family',
      sex: 'male',
      name: this.world.personName('male', 'adult'),
      personal: true,
      createdAt: this.world.ago(0.12),
      activatedAt: null,
      pending: 'temporary_password',
      createdBy: admin,
    });

    for (const user of [caregiver, family]) {
      this.world.accounts.push({
        organizationCode: this.spec.code,
        profile: user.profile,
        name: user.name,
        email: user.email,
        status: 'pending',
      });
    }
  }

  // ------------------------------------------------------------------- plano

  private createPlanHistory(): void {
    const world = this.world;
    const story = PLAN_STORIES[this.spec.code];
    const master = (index: number) =>
      world.masters[index % world.masters.length];
    const admin = this.firstAdmin();
    const term = (input: {
      plan: 'basic' | 'enterprise';
      startsAt: Date;
      endsAt?: Date | null;
      userLimit?: number | null;
      patientLimit?: number | null;
      origin: 'initial' | 'assignment' | 'change_request';
      changeRequestId?: string | null;
      reason?: string | null;
      assignedBy?: MasterModel | null;
      supersededAt?: Date | null;
    }): string => {
      const id = randomUUID();

      world.push('organization_plan_terms', {
        id,
        organization_id: this.org.id,
        usage_plan_id: world.plans[input.plan],
        starts_at: input.startsAt,
        ends_at: input.endsAt ?? null,
        user_limit: input.userLimit ?? null,
        patient_limit: input.patientLimit ?? null,
        origin: input.origin,
        change_request_id: input.changeRequestId ?? null,
        reason: input.reason ?? null,
        assigned_by_user_id: input.assignedBy?.id ?? null,
        superseded_at: input.supersededAt ?? null,
        created_at: input.startsAt,
        updated_at: input.supersededAt ?? input.startsAt,
        deleted_at: null,
      });

      return id;
    };
    const request = (input: {
      current: 'basic' | 'enterprise';
      requested: 'basic' | 'enterprise';
      notes: string;
      createdAt: Date;
      status: 'pending' | 'approved' | 'rejected';
      decidedBy?: MasterModel;
      decidedAt?: Date;
      decisionNote?: string | null;
    }): string => {
      const id = randomUUID();

      world.push('plan_change_requests', {
        id,
        organization_id: this.org.id,
        current_plan_id: world.plans[input.current],
        requested_plan_id: world.plans[input.requested],
        notes: input.notes,
        status: input.status,
        requested_by_user_id: admin.id,
        decided_by_user_id: input.decidedBy?.id ?? null,
        decided_at: input.decidedAt ?? null,
        decision_note: input.decisionNote ?? null,
        created_at: input.createdAt,
        updated_at: input.decidedAt ?? input.createdAt,
        deleted_at: null,
      });
      world.audit(
        this.org.id,
        admin,
        'admin',
        'plan_change_request.created',
        'plan_change_request',
        id,
        { requestedPlanId: world.plans[input.requested] },
        input.createdAt,
      );

      return id;
    };
    const created = this.org.createdAt;

    switch (story) {
      case 'upgrade': {
        const requestedAt = world.ago(UPGRADE_DAYS_AGO + 2);
        const approvedAt = world.ago(UPGRADE_DAYS_AGO);
        const requestId = request({
          current: 'basic',
          requested: 'enterprise',
          notes:
            'Vamos ampliar a equipe de cuidadores e incluir os familiares dos pacientes.',
          createdAt: requestedAt,
          status: 'approved',
          decidedBy: master(1),
          decidedAt: approvedAt,
        });

        term({
          plan: 'basic',
          startsAt: created,
          origin: 'initial',
          supersededAt: approvedAt,
        });

        const termId = term({
          plan: 'enterprise',
          startsAt: approvedAt,
          origin: 'change_request',
          changeRequestId: requestId,
          assignedBy: master(1),
        });

        world.auditAsMaster(
          master(1),
          this.org.id,
          'plan_change_request.approved',
          'plan_change_request',
          requestId,
          { requestedPlanId: world.plans.enterprise },
          approvedAt,
        );
        world.auditAsMaster(
          master(1),
          this.org.id,
          'plan.assigned',
          'organization_plan_term',
          termId,
          {
            usagePlanId: world.plans.enterprise,
            endsAt: null,
            userLimit: null,
            patientLimit: null,
            changeRequestId: requestId,
          },
          approvedAt,
        );
        break;
      }
      case 'expansion': {
        const expandedAt = world.ago(95);

        term({
          plan: 'enterprise',
          startsAt: created,
          origin: 'initial',
          supersededAt: expandedAt,
        });

        const termId = term({
          plan: 'enterprise',
          startsAt: expandedAt,
          userLimit: 80,
          patientLimit: 1500,
          origin: 'assignment',
          reason:
            'Aditivo contratual: ampliação do programa de atenção domiciliar.',
          assignedBy: master(0),
        });

        world.auditAsMaster(
          master(0),
          this.org.id,
          'plan.assigned',
          'organization_plan_term',
          termId,
          {
            usagePlanId: world.plans.enterprise,
            endsAt: null,
            userLimit: 80,
            patientLimit: 1500,
          },
          expandedAt,
        );
        break;
      }
      case 'rejected': {
        const requestedAt = world.ago(61);
        const rejectedAt = world.ago(59);

        term({ plan: 'basic', startsAt: created, origin: 'initial' });
        request({
          current: 'basic',
          requested: 'enterprise',
          notes: 'Gostaríamos de usar o painel operacional.',
          createdAt: requestedAt,
          status: 'rejected',
          decidedBy: master(2),
          decidedAt: rejectedAt,
          decisionNote:
            'O volume atual cabe no Basic. Reavaliamos quando a equipe crescer.',
        });
        world.auditAsMaster(
          master(2),
          this.org.id,
          'plan_change_request.rejected',
          'plan_change_request',
          this.lastId('plan_change_requests'),
          { requestedPlanId: world.plans.enterprise },
          rejectedAt,
        );
        break;
      }
      case 'expiring': {
        const renewedAt = world.ago(100);
        // Em producao o termo fica sem fim: o aviso de vencimento iria por
        // e-mail para enderecos ficticios.
        const endsAt = world.production
          ? null
          : brazilLocalToInstant(addDays(localDay(world.now), 5), '00:00');

        term({
          plan: 'basic',
          startsAt: created,
          origin: 'initial',
          supersededAt: renewedAt,
        });

        const termId = term({
          plan: 'basic',
          startsAt: renewedAt,
          endsAt,
          origin: 'assignment',
          reason: world.production
            ? 'Renovação do contrato.'
            : 'Contrato semestral com vencimento definido.',
          assignedBy: master(0),
        });

        world.auditAsMaster(
          master(0),
          this.org.id,
          'plan.assigned',
          'organization_plan_term',
          termId,
          {
            usagePlanId: world.plans.basic,
            endsAt: endsAt?.toISOString() ?? null,
            userLimit: null,
            patientLimit: null,
          },
          renewedAt,
        );
        request({
          current: 'basic',
          requested: 'enterprise',
          notes:
            'Chegamos ao limite de usuários e precisamos cadastrar mais familiares dos residentes.',
          createdAt: world.ago(3),
          status: 'pending',
        });
        break;
      }
      default:
        term({ plan: this.spec.plan, startsAt: created, origin: 'initial' });
    }
  }

  private lastId(table: TableName): string {
    const rows = this.world.tables.get(table)!;

    return rows[rows.length - 1].id as string;
  }

  // --------------------------------------------------------------- pacientes

  private pickConditions(): Set<ConditionKey> {
    const conditions = new Set<ConditionKey>();

    if (this.spec.diabetesClinic) {
      conditions.add(this.random.chance(0.15) ? 'diabetes1' : 'diabetes2');
      if (this.random.chance(0.55)) conditions.add('hypertension');
      if (this.random.chance(0.5)) conditions.add('dyslipidemia');
      if (this.random.chance(0.12)) conditions.add('hypothyroidism');
      if (this.random.chance(0.08)) conditions.add('ckd');

      return conditions;
    }

    for (const [key, probability] of Object.entries(
      ELDERLY_PREVALENCE,
    ) as Array<[ConditionKey, number]>) {
      if (this.random.chance(probability)) conditions.add(key);
    }

    if (conditions.size === 0) conditions.add('hypertension');
    if (conditions.size > 5) {
      return new Set(
        [...conditions]
          .sort((a, b) => CONDITIONS[a].priority - CONDITIONS[b].priority)
          .slice(0, 5),
      );
    }

    return conditions;
  }

  /** Garante pacientes suficientes para os formularios dirigidos. */
  private ensureCondition(
    patients: Array<{ conditions: Set<ConditionKey> }>,
    key: ConditionKey,
    minimum: number,
  ): void {
    const missing =
      minimum -
      patients.filter((patient) => patient.conditions.has(key)).length;

    for (const patient of this.random.sample(
      patients.filter((p) => !p.conditions.has(key)),
      Math.max(missing, 0),
    )) {
      patient.conditions.add(key);
    }
  }

  private createPatients(): void {
    const world = this.world;
    const spec = this.spec;
    const city = spec.city;
    const drafts = Array.from({ length: spec.patients }, () => ({
      conditions: this.pickConditions(),
    }));
    const uses = new Set(spec.forms.map((use) => use.template));

    if (uses.has('glycemia') && !spec.diabetesClinic)
      this.ensureCondition(drafts, 'diabetes2', Math.ceil(spec.patients * 0.3));
    if (uses.has('heart_failure'))
      this.ensureCondition(
        drafts,
        'heart_failure',
        Math.max(3, Math.ceil(spec.patients * 0.18)),
      );
    if (uses.has('respiratory'))
      this.ensureCondition(
        drafts,
        'copd',
        Math.max(3, Math.ceil(spec.patients * 0.14)),
      );

    const upgrade =
      PLAN_STORIES[spec.code] === 'upgrade'
        ? world.ago(UPGRADE_DAYS_AGO)
        : this.org.createdAt;
    const earliest = addMs(upgrade, 21 * DAY_MS);
    // Organizacao encerrada: todos os pacientes foram inativados antes dela.
    const latest = addMs(this.end, -(this.org.deactivatedAt ? 30 : 2) * DAY_MS);
    const responsibleChoices = (at: Date) => [
      ...this.activeStaff('professional', at),
      ...(spec.fixedAdminName ? this.activeStaff('admin', at) : []),
    ];
    let inactiveLeft = this.org.deactivatedAt
      ? drafts.length
      : (INACTIVE_PATIENTS[spec.code] ?? 0);

    for (const draft of drafts) {
      const sex: Sex = this.random.chance(0.6) ? 'female' : 'male';
      const age = this.random.int(spec.ageRange[0], spec.ageRange[1]);
      const createdAt = this.random.chance(0.7)
        ? world.between(earliest, minDate(world.windowStart, latest))
        : world.between(maxDate(earliest, world.windowStart), latest);
      const name = world.personName(
        sex,
        spec.diabetesClinic && age < 60 ? 'adult' : 'elderly',
      );
      const birthDate = addDays(
        localDay(world.now),
        -(age * 365 + this.random.int(0, 364)),
      );
      const conditions = [...draft.conditions].sort(
        (a, b) => CONDITIONS[a].priority - CONDITIONS[b].priority,
      );
      let deactivatedAt: Date | null = null;

      if (
        inactiveLeft > 0 &&
        (this.org.deactivatedAt !== null || createdAt < world.ago(40))
      ) {
        deactivatedAt = this.org.deactivatedAt
          ? world.between(
              addMs(this.org.deactivatedAt, -5 * DAY_MS),
              addMs(this.org.deactivatedAt, -DAY_MS),
            )
          : world.between(world.ago(35), world.ago(6));
        inactiveLeft -= 1;
      }

      const patient: PatientModel = {
        id: randomUUID(),
        name: name.full,
        sex,
        createdAt,
        deactivatedAt,
        conditions: draft.conditions,
        clinical: buildClinicalProfile(this.random, draft.conditions, sex, {
          start: world.windowStart.getTime(),
          end: (deactivatedAt ?? world.now).getTime(),
        }),
      };
      const hasAddress = this.random.chance(0.95);

      this.org.patients.push(patient);
      world.push('patients', {
        id: patient.id,
        organization_id: this.org.id,
        name: patient.name,
        birth_date: birthDate,
        sex,
        cpf: this.random.chance(0.92)
          ? generateCpf(this.random, this.patientCpfs)
          : null,
        phone: this.random.chance(0.75)
          ? this.random.chance(0.3)
            ? `${this.org.ddd}3${this.random.digits(7)}`
            : this.phone()
          : null,
        email: this.random.chance(0.12)
          ? `${ascii(name.first.split(' ')[0])}.${ascii(name.full.split(' ').pop()!)}${this.random.int(40, 99)}@${this.random.pick(PERSONAL_DOMAINS)}`
          : null,
        zip_code: hasAddress
          ? `${city.zipPrefix}${this.random.digits(5)}`
          : null,
        street: hasAddress ? this.random.pick(city.streets) : null,
        address_number: hasAddress ? String(this.random.int(12, 2890)) : null,
        address_complement:
          hasAddress && this.random.chance(0.25)
            ? this.random.pick([
                'Apto 32',
                'Casa 2',
                'Fundos',
                'Bloco B, apto 104',
                'Sobrado',
              ])
            : null,
        district: hasAddress ? this.random.pick(city.districts) : null,
        city: hasAddress ? city.name : null,
        state: hasAddress ? city.state : null,
        main_condition: CONDITIONS[conditions[0]].label,
        secondary_conditions: conditions
          .slice(1)
          .map((key) => CONDITIONS[key].label),
        health_plan: this.random.chance(0.9)
          ? this.random.pick(HEALTH_PLANS)
          : null,
        notes: this.random.chance(0.4) ? this.random.pick(PATIENT_NOTES) : null,
        status: deactivatedAt ? 'inactive' : 'active',
        created_at: createdAt,
        updated_at: deactivatedAt ?? createdAt,
        deleted_at: deactivatedAt,
      });

      const choices = responsibleChoices(createdAt);
      const responsible =
        spec.fixedAdminName && this.random.chance(0.75)
          ? this.staff('admin')[0]
          : this.random.pick(choices);
      const creator = this.random.chance(0.6)
        ? responsible
        : this.adminAt(createdAt);

      this.addLink(
        responsible,
        patient,
        'responsible_professional',
        null,
        null,
        createdAt,
      );
      world.audit(
        this.org.id,
        creator,
        creator.profile,
        'patient.created',
        'patient',
        patient.id,
        { responsibleUserId: responsible.id },
        createdAt,
      );

      if (deactivatedAt) {
        const by = this.adminAt(deactivatedAt);

        world.audit(
          this.org.id,
          by,
          by.profile,
          'patient.deactivated',
          'patient',
          patient.id,
          null,
          deactivatedAt,
        );
      }
    }

    if (spec.code === 'sao-lucas-atencao-domiciliar') this.changeResponsible();
  }

  /** Troca de profissional responsavel: o vinculo antigo e encerrado. */
  private changeResponsible(): void {
    const at = this.world.ago(40);
    const patient = this.org.patients.find(
      (p) => p.createdAt < this.world.ago(60) && !p.deactivatedAt,
    );

    if (!patient) return;

    const current = this.org.links.find(
      (link) =>
        link.patientId === patient.id &&
        link.role === 'responsible_professional',
    )!;
    const next = this.activeStaff('professional', at).find(
      (user) => user.id !== current.userId,
    );

    if (!next) return;

    current.revokedAt = at;
    this.addLink(next, patient, 'responsible_professional', null, null, at);
    this.world.audit(
      this.org.id,
      this.adminAt(at),
      'admin',
      'patient.responsible_changed',
      'patient',
      patient.id,
      { fromUserId: current.userId, toUserId: next.id },
      at,
    );
  }

  private addLink(
    user: UserModel,
    patient: PatientModel,
    role: LinkRole,
    linkType: string | null,
    note: string | null,
    createdAt: Date,
    primary = false,
  ): LinkModel {
    const link: LinkModel = {
      id: randomUUID(),
      userId: user.id,
      patientId: patient.id,
      role,
      linkType,
      note,
      primary,
      createdAt,
      revokedAt: null,
    };

    this.org.links.push(link);

    if (role !== 'responsible_professional') {
      const by = this.random.chance(0.5)
        ? this.adminAt(createdAt)
        : this.linkManagerAt(patient, createdAt);

      this.world.audit(
        this.org.id,
        by,
        by.profile,
        'patient_link.created',
        'patient_link',
        link.id,
        { patientId: patient.id, userId: user.id, role },
        createdAt,
      );
    }

    return link;
  }

  private linkManagerAt(patient: PatientModel, at: Date): UserModel {
    const responsible = this.org.links.find(
      (link) =>
        link.patientId === patient.id &&
        link.role === 'responsible_professional' &&
        linkAt(link, at),
    );
    const user =
      responsible && this.org.users.find((u) => u.id === responsible.userId);

    return user && activeAt(user, at) ? user : this.adminAt(at);
  }

  private createCareLinks(): void {
    const caregivers = this.staff('caregiver');
    const load = new Map<string, number>(
      caregivers.map((user) => [user.id, 0]),
    );
    const label = (user: UserModel, kind: 'principal' | 'de apoio') =>
      `${user.sex === 'female' ? 'Cuidadora' : 'Cuidador'} ${kind}`;

    for (const patient of this.org.patients) {
      if (this.spec.sharedCare) {
        for (const caregiver of caregivers) {
          const at = addMs(
            maxDate(patient.createdAt, caregiver.activatedAt!),
            30 * MINUTE_MS,
          );

          this.addLink(
            caregiver,
            patient,
            'caregiver',
            'Equipe de cuidado',
            null,
            at,
            true,
          );
        }

        continue;
      }

      const available = caregivers
        .filter((user) => activeAt(user, patient.createdAt))
        .sort((a, b) => load.get(a.id)! - load.get(b.id)!);
      const primary =
        available[0] ?? caregivers.find((user) => !user.deactivatedAt)!;
      const at = addMs(
        maxDate(patient.createdAt, primary.activatedAt!),
        40 * MINUTE_MS,
      );

      load.set(primary.id, load.get(primary.id)! + 1);
      this.addLink(
        primary,
        patient,
        'caregiver',
        label(primary, 'principal'),
        this.random.chance(0.15)
          ? this.random.pick([
              'Visitas pela manhã.',
              'Visita às segundas, quartas e sextas.',
              'Acompanha também as consultas.',
            ])
          : null,
        at,
        true,
      );

      if (this.random.chance(0.35) && available.length > 1) {
        const secondary = available[1];

        load.set(secondary.id, load.get(secondary.id)! + 1);
        this.addLink(
          secondary,
          patient,
          'caregiver',
          label(secondary, 'de apoio'),
          'Cobre folgas e fins de semana.',
          addMs(at, 10 * MINUTE_MS),
        );
      }
    }

    // Quem saiu tem os vinculos revogados e os pacientes passam a outra pessoa.
    for (const leaving of caregivers.filter((user) => user.deactivatedAt)) {
      const at = leaving.deactivatedAt!;
      const handoverAt = addMs(at, -DAY_MS);
      const replacement = caregivers
        .filter(
          (user) =>
            user.id !== leaving.id &&
            !user.deactivatedAt &&
            activeAt(user, handoverAt),
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];

      for (const link of this.org.links.filter(
        (l) => l.userId === leaving.id && l.role === 'caregiver',
      )) {
        link.revokedAt = at;
        this.world.audit(
          this.org.id,
          this.adminAt(at),
          'admin',
          'patient_link.revoked',
          'patient_link',
          link.id,
          { patientId: link.patientId, userId: leaving.id, role: 'caregiver' },
          at,
        );

        const patient = this.org.patients.find((p) => p.id === link.patientId)!;
        const covered = this.org.links.some(
          (l) =>
            l.patientId === patient.id &&
            l.role === 'caregiver' &&
            l.userId !== leaving.id &&
            linkAt(l, at),
        );

        if (replacement && !covered) {
          this.addLink(
            replacement,
            patient,
            'caregiver',
            label(replacement, 'principal'),
            null,
            handoverAt,
            true,
          );
        }
      }
    }
  }

  private createFamilies(): void {
    const world = this.world;
    const counted = () =>
      this.org.users.filter((user) => !user.deactivatedAt).length;
    const target = Math.round(this.spec.patients * this.spec.familyRatio);
    const upgrade =
      PLAN_STORIES[this.spec.code] === 'upgrade'
        ? world.ago(UPGRADE_DAYS_AGO - 1)
        : this.org.createdAt;
    const reserved = this.spec.code === 'santa-clara-geriatria' ? 2 : 0;
    const candidates = this.random.shuffle(this.org.patients);
    let created = 0;

    for (const patient of candidates) {
      if (created >= target || counted() + reserved >= this.spec.userCap) break;

      const sex: Sex = this.random.chance(0.65) ? 'female' : 'male';
      const surname = patient.name.split(' ').pop()!;
      const relation = this.random.pick(FAMILY_RELATIONS_BY_SEX[sex]);
      const spouse = relation === 'Esposa' || relation === 'Marido';
      const createdAt = minDate(
        maxDate(
          addMs(patient.createdAt, this.random.float(0.2, 10) * DAY_MS),
          addMs(upgrade, DAY_MS),
        ),
        addMs(this.end, -2 * DAY_MS),
      );

      if (patient.deactivatedAt && createdAt > patient.deactivatedAt) continue;

      const family = this.addUser({
        profile: 'family',
        sex,
        // Genro e nora nao carregam o sobrenome do paciente.
        name: world.personName(
          sex,
          spouse ? 'elderly' : 'adult',
          relation === 'Genro' || relation === 'Nora' ? undefined : surname,
        ),
        personal: true,
        createdAt,
        activatedAt: addMs(createdAt, this.random.float(2, 60) * HOUR_MS),
        createdBy: this.adminAt(createdAt),
      });

      this.addLink(
        family,
        patient,
        'family',
        relation,
        this.random.chance(0.2)
          ? 'Prefere contato por WhatsApp no fim da tarde.'
          : null,
        addMs(family.activatedAt!, 20 * MINUTE_MS),
      );
      world.accounts.push({
        organizationCode: this.spec.code,
        profile: 'family',
        name: family.name,
        email: family.email,
        status: 'active',
      });
      created += 1;
    }
  }

  // ------------------------------------------------------------ formularios

  private createForms(): void {
    const world = this.world;
    const author = (at: Date) =>
      this.activeStaff('professional', at)[0] ?? this.adminAt(at);

    for (const use of this.spec.forms) {
      const template = FORM_TEMPLATES[use.template];
      const firstAt = maxDate(
        addMs(this.org.createdAt, 2 * DAY_MS),
        world.ago(use.publishedDaysAgo),
      );
      const createdAt = addMs(firstAt, -this.random.float(2, 30) * HOUR_MS);
      const keys = new Map(
        template.fields.map((field) => [field.slug, randomUUID()]),
      );
      const form: FormModel = {
        id: randomUUID(),
        use,
        template,
        name: template.name,
        publishedAt: use.draftOnly ? null : firstAt,
        deactivatedAt: use.deactivatedDaysAgo
          ? world.ago(use.deactivatedDaysAgo)
          : null,
        versions: [],
        keys,
        assignments: new Map(),
      };
      const creator = author(createdAt);
      const addVersion = (
        number: number | null,
        publishedAt: Date | null,
        fields: DemoFieldTemplate[],
        versionCreatedAt: Date,
        publisher: UserModel | null,
      ) => {
        const version: VersionModel = {
          id: randomUUID(),
          number,
          publishedAt,
          fields: fields.map((field) => ({
            id: randomUUID(),
            key: keys.get(field.slug) ?? randomUUID(),
            template: field,
          })),
        };

        form.versions.push(version);
        world.push('follow_up_form_versions', {
          id: version.id,
          organization_id: this.org.id,
          form_id: form.id,
          version_number: number,
          status: number === null ? 'draft' : 'published',
          published_at: publishedAt,
          published_by_user_id: publisher?.id ?? null,
          created_at: versionCreatedAt,
          updated_at: publishedAt ?? versionCreatedAt,
          deleted_at: null,
        });
        version.fields.forEach((field, position) => {
          const t = field.template;

          world.push('follow_up_form_fields', {
            id: field.id,
            organization_id: this.org.id,
            form_id: form.id,
            version_id: version.id,
            field_key: field.key,
            name: t.name,
            field_type: t.type,
            required: t.required,
            active: true,
            position,
            section: t.section,
            unit: t.type === 'number' ? (t.unit ?? null) : null,
            decimal_places: t.type === 'number' ? (t.decimalPlaces ?? 0) : null,
            scale_min: t.type === 'scale' ? t.scale![0] : null,
            scale_max: t.type === 'scale' ? t.scale![1] : null,
            options: t.options ? JSON.stringify(t.options) : null,
            created_at: versionCreatedAt,
            updated_at: versionCreatedAt,
            deleted_at: null,
          });
        });

        return version;
      };
      const v1Fields = template.fields.filter((field) => !field.sinceVersion);
      let updatedAt = firstAt;

      world.audit(
        this.org.id,
        creator,
        creator.profile,
        'form.created',
        'follow_up_form',
        form.id,
        { audience: use.audience, fieldCount: v1Fields.length },
        createdAt,
      );

      if (use.draftOnly) {
        addVersion(null, null, v1Fields, createdAt, null);
        world.audit(
          this.org.id,
          creator,
          creator.profile,
          'form.draft_saved',
          'follow_up_form',
          form.id,
          { fieldCount: v1Fields.length },
          addMs(createdAt, 2 * HOUR_MS),
        );
        updatedAt = addMs(createdAt, 2 * HOUR_MS);
      } else {
        addVersion(1, firstAt, v1Fields, createdAt, creator);
        world.audit(
          this.org.id,
          creator,
          creator.profile,
          'form.published',
          'follow_up_form',
          form.id,
          { versionNumber: 1, impactConfirmed: false },
          firstAt,
        );

        if (use.secondVersionDaysAgo) {
          const at = world.ago(use.secondVersionDaysAgo);
          const publisher = author(at);

          addVersion(2, at, template.fields, addMs(at, -DAY_MS), publisher);
          world.audit(
            this.org.id,
            publisher,
            publisher.profile,
            'form.published',
            'follow_up_form',
            form.id,
            { versionNumber: 2, impactConfirmed: true },
            at,
          );
          updatedAt = at;
        }

        if (use.pendingDraft) {
          const at = world.ago(2.5);
          const editor = author(at);
          const extra: DemoFieldTemplate = {
            slug: 'consciousness',
            name: 'Nível de consciência',
            type: 'single_choice',
            required: false,
            section: 'Sinais vitais',
            options: ['Alerta', 'Sonolento', 'Confuso'],
          };
          const latest = form.versions[form.versions.length - 1].fields.map(
            (field) => field.template,
          );

          addVersion(null, null, [...latest, extra], at, null);
          world.audit(
            this.org.id,
            editor,
            editor.profile,
            'form.draft_saved',
            'follow_up_form',
            form.id,
            { fieldCount: latest.length + 1 },
            at,
          );
          updatedAt = at;
        }
      }

      if (form.deactivatedAt) {
        const by = author(form.deactivatedAt);

        world.audit(
          this.org.id,
          by,
          by.profile,
          'form.deactivated',
          'follow_up_form',
          form.id,
          null,
          form.deactivatedAt,
        );
        updatedAt = form.deactivatedAt;
      }

      if (use.audience === 'patients') {
        const required: Record<string, ConditionKey[]> = {
          glycemia: ['diabetes1', 'diabetes2'],
          heart_failure: ['heart_failure'],
          respiratory: ['copd'],
        };

        for (const patient of this.org.patients) {
          if (
            !(required[use.template] ?? []).some((key) =>
              patient.conditions.has(key),
            )
          )
            continue;

          const at = maxDate(
            addMs(patient.createdAt, 2 * HOUR_MS),
            addMs(firstAt, HOUR_MS),
          );

          if (patient.deactivatedAt && at >= patient.deactivatedAt) continue;

          form.assignments.set(patient.id, at);
          world.push('follow_up_form_patients', {
            id: randomUUID(),
            organization_id: this.org.id,
            form_id: form.id,
            patient_id: patient.id,
            created_at: at,
            updated_at: at,
            deleted_at: null,
          });
        }
      }

      world.push('follow_up_forms', {
        id: form.id,
        organization_id: this.org.id,
        name: template.name,
        description: template.description,
        tracking_type: template.trackingType,
        status: use.draftOnly
          ? 'draft'
          : form.deactivatedAt
            ? 'inactive'
            : 'active',
        audience: use.audience,
        frequency_interval: use.frequency?.interval ?? null,
        frequency_unit: use.frequency?.unit ?? null,
        created_at: createdAt,
        updated_at: updatedAt,
        deleted_at: form.deactivatedAt,
      });
      this.org.forms.push(form);
    }
  }

  private createRules(): void {
    const world = this.world;

    for (const form of this.org.forms) {
      if (!form.publishedAt) continue;

      const templates = RULE_TEMPLATES[form.use.template] ?? [];

      templates.forEach((template, index) => {
        // Algumas regras chegaram depois: leituras anteriores nao geram alerta.
        const late = index === templates.length - 1 && this.random.chance(0.6);
        const createdAt = late
          ? world.between(world.ago(50), world.ago(20))
          : addMs(form.publishedAt!, this.random.float(2, 72) * HOUR_MS);
        const deactivatedAt =
          this.spec.code === 'sao-lucas-atencao-domiciliar' &&
          template.fieldSlug === 'pain'
            ? world.ago(25)
            : null;

        this.addRule(
          form,
          template.fieldSlug,
          null,
          template.name,
          template.description,
          template.operator,
          template.reference,
          template.severity,
          createdAt,
          deactivatedAt,
        );
      });

      // Meta individual: paciente com DPOC tem saturacao habitual mais baixa.
      if (form.use.template === 'vitals') {
        for (const patient of this.org.patients
          .filter((p) => p.conditions.has('copd'))
          .slice(0, 3)) {
          const createdAt = maxDate(
            addMs(patient.createdAt, 2 * DAY_MS),
            addMs(form.publishedAt, DAY_MS),
          );

          if (createdAt > world.ago(3)) continue;

          this.addRule(
            form,
            'spo2',
            patient.id,
            'Saturação baixa (meta individual)',
            'Paciente com DPOC: meta de saturação definida pela pneumologia.',
            'lt',
            86,
            'critical',
            createdAt,
            null,
          );
        }
      }
    }
  }

  private addRule(
    form: FormModel,
    slug: string,
    patientId: string | null,
    name: string,
    description: string | null,
    operator: RuleModel['operator'],
    reference: number,
    severity: RuleModel['severity'],
    createdAt: Date,
    deactivatedAt: Date | null,
  ): void {
    const author =
      this.activeStaff('professional', createdAt)[0] ?? this.adminAt(createdAt);
    const rule: RuleModel = {
      id: randomUUID(),
      form,
      fieldKey: form.keys.get(slug)!,
      patientId,
      name,
      operator,
      reference,
      severity,
      createdAt,
      deactivatedAt,
    };

    this.org.rules.push(rule);
    this.world.push('alert_rules', {
      id: rule.id,
      organization_id: this.org.id,
      form_id: form.id,
      field_key: rule.fieldKey,
      patient_id: patientId,
      created_by_user_id: author.id,
      name,
      description,
      operator,
      reference_value: reference.toFixed(3),
      severity,
      status: deactivatedAt ? 'inactive' : 'active',
      created_at: createdAt,
      updated_at: deactivatedAt ?? createdAt,
      deleted_at: deactivatedAt,
    });
    this.world.audit(
      this.org.id,
      author,
      author.profile,
      'alert_rule.created',
      'alert_rule',
      rule.id,
      { formId: form.id, fieldKey: rule.fieldKey, patientId, severity },
      createdAt,
    );

    if (deactivatedAt) {
      this.world.audit(
        this.org.id,
        author,
        author.profile,
        'alert_rule.deactivated',
        'alert_rule',
        rule.id,
        null,
        deactivatedAt,
      );
    }
  }

  // --------------------------------------------------------------- registros

  /** Quando o par paciente x formulario passa a valer (inicio do monitoramento). */
  private pairWindow(
    patient: PatientModel,
    form: FormModel,
  ): { start: Date; end: Date } | null {
    if (!form.publishedAt) return null;
    if (form.use.audience === 'patients' && !form.assignments.has(patient.id))
      return null;

    const eligible = maxDate(
      patient.createdAt,
      form.publishedAt,
      form.assignments.get(patient.id) ?? form.publishedAt,
    );
    const start = maxDate(eligible, this.world.windowStart);
    const end = minDate(
      patient.deactivatedAt ?? this.world.now,
      form.deactivatedAt ?? this.world.now,
      this.end,
    );

    return start < end ? { start, end } : null;
  }

  /** Instantes das medicoes do par, no ritmo do formulario, com falhas ocasionais. */
  private plan(
    form: FormModel,
    window: { start: Date; end: Date },
  ): Array<{ at: Date; moment?: GlucoseMoment }> {
    const plan: Array<{ at: Date; moment?: GlucoseMoment }> = [];
    const cadence = form.use.cadence;
    const ilpi = this.spec.sharedCare === true;
    let day = localDay(
      addMs(
        window.start,
        cadence === 'weekly'
          ? this.random.int(1, 4) * DAY_MS
          : DAY_MS * (this.random.chance(0.5) ? 0 : 1),
      ),
    );
    const lastDay = localDay(window.end);

    while (day <= lastDay) {
      if (cadence === 'twice_daily') {
        if (!this.random.chance(0.012)) {
          if (this.random.chance(0.97))
            plan.push({
              at: localInstant(
                this.random,
                day,
                this.random.int(6 * 60 + 20, 7 * 60 + 40),
              ),
              moment: 'Jejum',
            });
          if (this.random.chance(0.96)) {
            const moment = this.random.pick<GlucoseMoment>([
              'Antes do almoço',
              '2 h após refeição',
              'Antes de dormir',
              'Antes de dormir',
            ]);
            const range: Record<GlucoseMoment, [number, number]> = {
              Jejum: [380, 460],
              'Antes do almoço': [11 * 60, 11 * 60 + 50],
              '2 h após refeição': [13 * 60 + 30, 14 * 60 + 40],
              'Antes de dormir': [21 * 60, 22 * 60 + 10],
            };

            plan.push({
              at: localInstant(
                this.random,
                day,
                this.random.int(range[moment][0], range[moment][1]),
              ),
              moment,
            });
          }
        }

        day = addDays(day, 1);
        continue;
      }

      const minutes =
        ilpi || cadence === 'daily'
          ? this.random.int(7 * 60, 10 * 60)
          : this.random.int(7 * 60 + 30, 17 * 60 + 30);

      plan.push({ at: localInstant(this.random, day, minutes) });

      let gap: number;

      if (cadence === 'weekly') {
        gap = this.random.chance(0.035)
          ? this.random.int(9, 12)
          : this.random.chance(0.92)
            ? this.random.int(5, 6)
            : 7;
      } else if (cadence === 'daily') {
        gap = this.random.chance(0.03)
          ? this.random.int(3, 4)
          : this.random.chance(0.06)
            ? 2
            : 1;
      } else {
        const [min, max] = this.spec.visitGapDays;
        const frequencyDays = form.use.frequency
          ? form.use.frequency.interval *
            (form.use.frequency.unit === 'weeks' ? 7 : 1)
          : max;

        // Falha longa (internacao, viagem, falta do cuidador): chance por dia, nao por visita.
        gap = this.random.chance(0.011 * ((min + max) / 2))
          ? Math.ceil(frequencyDays * this.random.float(1.4, 2.4))
          : this.random.int(
              min,
              Math.min(max, Math.max(min, frequencyDays - 1)),
            );
      }

      day = addDays(day, gap);
    }

    return plan.filter(
      (entry) => entry.at >= window.start && entry.at < window.end,
    );
  }

  private authorAt(patient: PatientModel, at: Date): UserModel | null {
    const links = this.org.links.filter(
      (link) =>
        link.patientId === patient.id &&
        link.role === 'caregiver' &&
        linkAt(link, at),
    );
    const users = links
      .map((link) => ({
        link,
        user: this.org.users.find((u) => u.id === link.userId)!,
      }))
      .filter(({ user }) => activeAt(user, at));

    if (users.length === 0) return null;
    if (this.spec.sharedCare) return this.random.pick(users).user;

    const primary = users.find(({ link }) => link.primary);

    return primary && this.random.chance(0.8)
      ? primary.user
      : this.random.pick(users).user;
  }

  private createRecords(): void {
    const span = this.world.now.getTime() - this.world.windowStart.getTime();

    for (const patient of this.org.patients) {
      for (const form of this.org.forms) {
        const window = this.pairWindow(patient, form);

        if (!window) continue;

        for (const entry of this.plan(form, window)) {
          const late = this.random.chance(0.08);
          const createdAt = addMs(
            entry.at,
            late
              ? this.random.float(2, 6) * HOUR_MS
              : this.random.float(1, 40) * MINUTE_MS,
          );

          if (
            createdAt >= minDate(window.end, addMs(this.world.now, -MINUTE_MS))
          )
            continue;

          const author = this.authorAt(patient, createdAt);

          if (!author) continue;

          const version = [...form.versions]
            .reverse()
            .find((v) => v.publishedAt && v.publishedAt <= createdAt);

          if (!version) continue;

          const progress =
            (createdAt.getTime() - this.world.windowStart.getTime()) / span;
          const answers = this.answer(
            form,
            version,
            patient.clinical,
            createdAt,
            progress,
            entry.moment,
          );

          if (this.random.chance(0.012) && form.use.template !== 'functional') {
            this.addWrongRecord(
              patient,
              form,
              version,
              author,
              entry.at,
              createdAt,
              answers,
            );
          }

          this.addRecord(
            patient,
            form,
            version,
            author,
            entry.at,
            createdAt,
            answers,
            null,
          );
        }
      }
    }
  }

  private answer(
    form: FormModel,
    version: VersionModel,
    clinical: ClinicalProfile,
    at: Date,
    progress: number,
    moment?: GlucoseMoment,
  ): Map<string, RawAnswer> {
    const answers = new Map<string, RawAnswer>();

    for (const field of version.fields) {
      const raw = measure(
        form.use.template,
        field.template,
        {
          random: this.random,
          profile: clinical,
          at: at.getTime(),
          progress,
          moment,
        },
        answers,
      );

      if (raw === undefined && field.template.required) {
        throw new Error(
          `Campo obrigatorio sem valor no seed: ${form.use.template}.${field.template.slug}`,
        );
      }

      answers.set(field.template.slug, raw);
    }

    return answers;
  }

  /** Registro errado, anulado minutos depois do certo (correcao por anulacao). */
  private addWrongRecord(
    patient: PatientModel,
    form: FormModel,
    version: VersionModel,
    author: UserModel,
    visitedAt: Date,
    rightCreatedAt: Date,
    answers: Map<string, RawAnswer>,
  ): void {
    const wrong = new Map(answers);
    const createdAt = addMs(
      rightCreatedAt,
      -this.random.float(4, 12) * MINUTE_MS,
    );

    if (createdAt <= visitedAt) return;

    let reason = ANNULMENT_REASONS[2];

    if (wrong.has('systolic')) {
      const digits = String(wrong.get('systolic'));

      wrong.set(
        'systolic',
        Number(
          digits.length === 3 ? `${digits[0]}${digits[2]}${digits[1]}` : digits,
        ) || Number(digits),
      );
      if (Number(wrong.get('systolic')) < 60)
        wrong.set('systolic', Number(wrong.get('systolic')) + 100);
      reason = ANNULMENT_REASONS[0];
    } else if (wrong.has('glucose')) {
      wrong.set(
        'moment',
        wrong.get('moment') === 'Jejum' ? '2 h após refeição' : 'Jejum',
      );
      reason = ANNULMENT_REASONS[3];
    }

    const byProfessional = this.random.chance(0.15);
    const annulAt = addMs(rightCreatedAt, this.random.float(1, 6) * MINUTE_MS);
    const annulledBy = byProfessional
      ? this.linkManagerAt(patient, annulAt)
      : author;

    if (annulAt >= this.world.now) return;

    this.addRecord(
      patient,
      form,
      version,
      author,
      visitedAt,
      createdAt,
      wrong,
      {
        at: annulAt,
        by: annulledBy,
        reason: byProfessional ? 'Medição repetida por engano.' : reason,
      },
    );
  }

  private addRecord(
    patient: PatientModel,
    form: FormModel,
    version: VersionModel,
    author: UserModel,
    visitedAt: Date,
    createdAt: Date,
    answers: Map<string, RawAnswer>,
    annulment: { at: Date; by: UserModel; reason: string } | null,
  ): void {
    const world = this.world;
    const record: RecordModel = {
      id: randomUUID(),
      patient,
      form,
      authorId: author.id,
      createdAt,
      annulledAt: annulment?.at ?? null,
      items: [],
    };
    const responseId = randomUUID();

    for (const field of version.fields) {
      const value = canonicalValue(
        field.template,
        answers.get(field.template.slug),
      );

      if (value !== null) record.items.push({ id: randomUUID(), field, value });
    }

    this.org.records.push(record);
    world.push('follow_up_records', {
      id: record.id,
      organization_id: this.org.id,
      patient_id: patient.id,
      author_user_id: author.id,
      visited_at: visitedAt,
      notes:
        form.use.template === 'vitals' && this.random.chance(0.05)
          ? this.random.pick(VISIT_NOTES)
          : null,
      status: annulment ? 'annulled' : 'valid',
      annulled_by_user_id: annulment?.by.id ?? null,
      annulment_reason: annulment?.reason ?? null,
      alerts_evaluated_at: addMs(createdAt, 1200),
      alerts_evaluation_failed_at: null,
      created_at: createdAt,
      updated_at: annulment?.at ?? createdAt,
      deleted_at: annulment?.at ?? null,
    });
    world.push('follow_up_responses', {
      id: responseId,
      organization_id: this.org.id,
      record_id: record.id,
      form_id: form.id,
      form_version_id: version.id,
      created_at: createdAt,
      updated_at: createdAt,
      deleted_at: null,
    });

    for (const item of record.items) {
      world.push('follow_up_response_items', {
        id: item.id,
        organization_id: this.org.id,
        response_id: responseId,
        form_version_id: version.id,
        field_id: item.field.id,
        value: item.value,
        created_at: createdAt,
        updated_at: createdAt,
        deleted_at: null,
      });
    }

    world.audit(
      this.org.id,
      author,
      'caregiver',
      'follow_up.created',
      'follow_up_record',
      record.id,
      {
        formId: form.id,
        formVersionId: version.id,
        itemCount: record.items.length,
      },
      createdAt,
    );

    if (annulment) {
      world.audit(
        this.org.id,
        annulment.by,
        annulment.by.profile,
        'follow_up.annulled',
        'follow_up_record',
        record.id,
        {
          ownRecord: annulment.by.id === author.id,
          reasonLength: annulment.reason.length,
        },
        annulment.at,
      );
    } else {
      this.maybeAttach(record, author, answers);
    }
  }

  private maybeAttach(
    record: RecordModel,
    author: UserModel,
    answers: Map<string, RawAnswer>,
  ): void {
    if (!this.world.attachments) return;

    const template = record.form.use.template;
    let file: {
      name: string;
      type: 'image/png' | 'application/pdf';
      content: () => Buffer | null;
      pdf?: { title: string; lines: string[] };
    } | null = null;

    if (
      template === 'functional' &&
      answers.get('skin') === true &&
      this.random.chance(0.35)
    ) {
      const region = this.random.pick([
        'calcaneo-esquerdo',
        'calcaneo-direito',
        'regiao-sacral',
        'trocanter-direito',
        'maleolo-esquerdo',
      ]);

      file = {
        name: `curativo-${region}.png`,
        type: 'image/png',
        content: () => woundImagePng(this.random),
      };
    } else if (template === 'vitals' && this.random.chance(0.007)) {
      const exam = this.random.pick([
        {
          name: 'hemograma.pdf',
          title: 'Resultado de exame - Hemograma completo',
          lines: [
            'Hemoglobina: 12,1 g/dL',
            'Leucócitos: 7.800 /mm³',
            'Plaquetas: 231.000 /mm³',
          ],
        },
        {
          name: 'eletrocardiograma.pdf',
          title: 'Laudo - Eletrocardiograma',
          lines: [
            'Ritmo sinusal.',
            'Frequência cardíaca: 72 bpm.',
            'Sem alterações agudas.',
          ],
        },
        {
          name: 'receita-atualizada.pdf',
          title: 'Receita médica atualizada',
          lines: [
            'Uso contínuo conforme prescrição anexa ao prontuário da clínica.',
            'Retorno em 30 dias.',
          ],
        },
        {
          name: 'hemoglobina-glicada.pdf',
          title: 'Resultado de exame - Hemoglobina glicada',
          lines: ['HbA1c: 7,4%', 'Glicemia média estimada: 166 mg/dL'],
        },
      ]);

      file = {
        name: exam.name,
        type: 'application/pdf',
        content: () => null,
        pdf: { title: exam.title, lines: exam.lines },
      };
    }

    if (!file) return;

    const id = randomUUID();
    const key = `attachments/${this.org.id}/${id}`;
    const createdAt = addMs(
      record.createdAt,
      this.random.float(1, 8) * MINUTE_MS,
    );

    if (createdAt >= this.world.now) return;

    const content = file.content();
    const entry = {
      id,
      key,
      createdAt,
      record,
      author,
      name: file.name,
      type: file.type,
      content,
      pdf: file.pdf,
    };

    this.pendingAttachments.push(entry);
  }

  readonly pendingAttachments: Array<{
    id: string;
    key: string;
    createdAt: Date;
    record: RecordModel;
    author: UserModel;
    name: string;
    type: 'image/png' | 'application/pdf';
    content: Buffer | null;
    pdf?: { title: string; lines: string[] };
  }> = [];

  /** Gera os PDFs (assincronos) e grava as linhas dos anexos. */
  async finishAttachments(): Promise<void> {
    for (const attachment of this.pendingAttachments) {
      const content =
        attachment.content ??
        (await simplePdf(attachment.pdf!.title, attachment.pdf!.lines));

      this.world.files.push({ key: attachment.key, content });
      this.world.push('follow_up_attachments', {
        id: attachment.id,
        organization_id: this.org.id,
        record_id: attachment.record.id,
        uploaded_by_user_id: attachment.author.id,
        file_name: attachment.name,
        content_type: attachment.type,
        storage_key: attachment.key,
        size_bytes: content.length,
        created_at: attachment.createdAt,
        updated_at: attachment.createdAt,
        deleted_at: null,
      });
      this.world.audit(
        this.org.id,
        attachment.author,
        'caregiver',
        'follow_up_attachment.created',
        'follow_up_attachment',
        attachment.id,
        {
          followUpId: attachment.record.id,
          fileName: attachment.name,
          contentType: attachment.type,
          sizeBytes: content.length,
        },
        attachment.createdAt,
      );
    }
  }

  // ----------------------------------------------------------------- alertas

  private addAlert(
    alert: Omit<AlertModel, 'id' | 'resolvedAt' | 'resolvedBy'>,
  ): AlertModel {
    const model: AlertModel = {
      ...alert,
      id: randomUUID(),
      resolvedAt: null,
      resolvedBy: null,
    };

    this.org.alerts.push(model);

    return model;
  }

  /** Mesmo criterio da consulta `MATCHES` do `AlertRepository`, no envio. */
  private createReadingAlerts(): void {
    for (const record of this.org.records) {
      const at = record.createdAt;
      const live = this.org.rules.filter(
        (rule) =>
          rule.form.id === record.form.id &&
          rule.createdAt <= at &&
          (rule.deactivatedAt === null || rule.deactivatedAt > at),
      );

      for (const item of record.items) {
        const type = item.field.template.type;

        if (type !== 'number' && type !== 'scale') continue;

        const ofField = live.filter((rule) => rule.fieldKey === item.field.key);
        const own = ofField.filter(
          (rule) => rule.patientId === record.patient.id,
        );
        const applicable =
          own.length > 0
            ? own
            : ofField.filter((rule) => rule.patientId === null);
        const value = Number(item.value);

        for (const rule of applicable.sort(
          (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
        )) {
          const hit =
            rule.operator === 'gt'
              ? value > rule.reference
              : rule.operator === 'gte'
                ? value >= rule.reference
                : rule.operator === 'lt'
                  ? value < rule.reference
                  : value <= rule.reference;

          if (!hit) continue;

          const reference = rule.reference.toFixed(3);
          const unit =
            item.field.template.type === 'number'
              ? (item.field.template.unit ?? null)
              : null;
          const generatedAt = addMs(at, 1000);

          this.addAlert({
            patient: record.patient,
            source: 'reading',
            severity: rule.severity,
            generatedAt,
            authorId: record.authorId,
            columns: {
              rule_id: rule.id,
              follow_up_record_id: record.id,
              response_item_id: item.id,
              title: rule.name,
              message: alertMessage({
                ruleId: rule.id,
                ruleName: rule.name,
                severity: rule.severity,
                operator: rule.operator,
                referenceValue: reference,
                responseItemId: item.id,
                fieldKey: item.field.key,
                fieldName: item.field.template.name,
                fieldUnit: unit,
                value: item.value,
              }),
              field_key: item.field.key,
              field_name: item.field.template.name,
              field_unit: unit,
              value: item.value,
              operator: rule.operator,
              reference_value: reference,
            },
            auditAfter: {
              ruleId: rule.id,
              followUpId: record.id,
              severity: rule.severity,
            },
          });
        }
      }
    }
  }

  /**
   * Reproduz a varredura de ausencia (BE-16): um alerta por prazo vencido sem
   * envio valido, com a ancora no inicio do monitoramento ou no ultimo envio,
   * e deixa o cursor em "agora" para o job continuar de onde a base parou.
   */
  private createAbsenceAlerts(): void {
    const world = this.world;

    for (const form of this.org.forms) {
      const frequency = form.use.frequency;

      if (!frequency || !form.publishedAt) continue;

      for (const patient of this.org.patients) {
        const window = this.pairWindow(patient, form);

        if (!window) continue;

        const startedAt = addMs(window.start, this.random.int(5, 55) * 1000);
        const submissions = this.org.records
          .filter(
            (record) =>
              record.patient.id === patient.id &&
              record.form.id === form.id &&
              record.annulledAt === null,
          )
          .map((record) => record.createdAt)
          .sort((a, b) => a.getTime() - b.getTime());
        const ended = window.end < world.now;
        const until = ended ? window.end : world.now;
        const anchors = [
          startedAt,
          ...submissions.filter((s) => s > startedAt),
        ];
        const freq = {
          interval: frequency.interval,
          unit: frequency.unit,
        };

        anchors.forEach((anchor, index) => {
          const next = anchors[index + 1] ?? null;
          const limit = next ? addMs(next, -1) : until;

          for (const due of absenceDueDates(
            anchor,
            freq,
            anchor,
            limit,
            10_000,
          )) {
            const generatedAt = minDate(
              addMs(due, this.random.int(5, 55) * 1000),
              world.now,
            );

            this.addAlert({
              patient,
              source: 'absence',
              severity: ABSENCE_SEVERITY,
              generatedAt,
              authorId: null,
              columns: {
                title: ABSENCE_TITLE,
                message: absenceMessage({
                  formName: form.name,
                  since: anchor,
                  frequency: freq,
                }),
                form_id: form.id,
                absence_since: anchor,
                due_at: due,
                frequency_interval: freq.interval,
                frequency_unit: freq.unit,
              },
              auditAfter: {
                source: 'absence',
                formId: form.id,
                dueAt: due.toISOString(),
                severity: ABSENCE_SEVERITY,
              },
            });
          }
        });

        const lastAnchor = anchors[anchors.length - 1];
        const endedAt = ended
          ? addMs(window.end, this.random.int(5, 55) * 1000)
          : null;
        const nextDue = ended
          ? null
          : (absenceDueDates(lastAnchor, freq, world.now, FAR_FUTURE, 1)[0] ??
            null);

        world.push('follow_up_absence_monitors', {
          id: randomUUID(),
          organization_id: this.org.id,
          patient_id: patient.id,
          form_id: form.id,
          started_at: startedAt,
          checked_through: ended ? maxDate(startedAt, window.end) : world.now,
          next_due_at: nextDue,
          status: ended ? 'ended' : 'active',
          created_at: startedAt,
          updated_at: endedAt ?? world.now,
          deleted_at: endedAt,
        });
      }
    }
  }

  // ------------------------------------------------------------ medicamentos

  private createMedications(): void {
    const world = this.world;

    for (const patient of this.org.patients) {
      const chosen: DemoMedicationTemplate[] = [];

      for (const key of [...patient.conditions]) {
        const options = MEDICATIONS[key] ?? [];

        if (options.length === 0) continue;

        chosen.push(this.random.pick(options));
        if (key === 'hypertension' && this.random.chance(0.4))
          chosen.push(this.random.pick(options));
      }

      if (this.random.chance(0.3))
        chosen.push(this.random.pick(COMMON_MEDICATIONS));

      const unique = [
        ...new Map(
          chosen.map((template) => [template.name, template]),
        ).values(),
      ].slice(0, 6);
      const start = maxDate(
        patient.createdAt,
        addMs(world.windowStart, -30 * DAY_MS),
      );

      for (const template of unique) {
        this.addMedication(
          patient,
          template,
          addMs(start, this.random.float(1, 72) * HOUR_MS),
          null,
        );
      }

      const fever = patient.clinical.episodes.find(
        (episode) => episode.kind === 'fever',
      );

      if (fever) {
        const prescribedAt = new Date(fever.from + DAY_MS);

        const inside =
          prescribedAt > addMs(patient.createdAt, HOUR_MS) &&
          (!patient.deactivatedAt || prescribedAt < patient.deactivatedAt);

        if (inside && prescribedAt < addMs(world.now, -HOUR_MS)) {
          this.addMedication(
            patient,
            this.random.pick(SHORT_COURSES),
            prescribedAt,
            7,
          );
        }
      }
    }
  }

  private addMedication(
    patient: PatientModel,
    template: DemoMedicationTemplate,
    createdAt: Date,
    courseDays: number | null,
  ): void {
    const world = this.world;
    const prescriber = this.linkManagerAt(patient, createdAt);
    const startDate = localDay(createdAt);
    const endDate = courseDays ? addDays(startDate, courseDays - 1) : null;
    const id = randomUUID();
    const patientEnd = patient.deactivatedAt ?? null;
    // Tratamento encerrado e suspensao ocasional viram inativacao.
    let deactivatedAt: Date | null = null;

    if (endDate) {
      const after = brazilLocalToInstant(
        addDays(endDate, 1),
        clock(this.random.int(9 * 60, 11 * 60)),
      );

      if (after < world.now) deactivatedAt = after;
    } else if (this.random.chance(0.05)) {
      const at = world.between(addMs(createdAt, 5 * DAY_MS), world.ago(1));

      if (at > createdAt) deactivatedAt = at;
    }

    if (patientEnd && deactivatedAt && deactivatedAt > patientEnd)
      deactivatedAt = null;

    const enabled =
      !patientEnd && !deactivatedAt
        ? this.random.chance(template.reminderCandidate ? 0.6 : 0.08)
        : courseDays !== null &&
          template.reminderCandidate === true &&
          !patientEnd;
    const enabledAt = enabled
      ? courseDays !== null
        ? createdAt
        : maxDate(createdAt, world.ago(this.random.float(6, 20)))
      : null;
    const edited =
      enabledAt !== null && enabledAt.getTime() - createdAt.getTime() > HOUR_MS;
    const updatedAt = deactivatedAt ?? (edited ? enabledAt : createdAt);

    world.push('medications', {
      id,
      organization_id: this.org.id,
      patient_id: patient.id,
      created_by_user_id: prescriber.id,
      name: template.name,
      dose_amount: template.dose.toFixed(3),
      dose_unit: template.unit,
      route: template.route,
      notes: template.notes ?? null,
      reminders_enabled: enabled,
      status: deactivatedAt ? 'inactive' : 'active',
      created_at: createdAt,
      updated_at: updatedAt,
      deleted_at: deactivatedAt,
    });
    world.audit(
      this.org.id,
      prescriber,
      prescriber.profile,
      'medication.created',
      'medication',
      id,
      {
        patientId: patient.id,
        remindersEnabled: edited ? false : enabled,
        timesCount: template.times.length,
      },
      createdAt,
    );

    const schedule = {
      startDate,
      endDate,
      intervalDays: template.intervalDays ?? 1,
    };
    const generation = (from: Date, to: Date | null, dispatched: Date | null) =>
      template.times.map((time) => {
        const rowId = randomUUID();

        world.push('medication_reminders', {
          id: rowId,
          organization_id: this.org.id,
          medication_id: id,
          start_date: startDate,
          end_date: endDate,
          interval_days: schedule.intervalDays,
          time_of_day: time,
          status: to ? 'ended' : 'active',
          dispatched_through: dispatched,
          next_dispatch_at: null,
          created_at: from,
          updated_at: to ?? dispatched ?? from,
          deleted_at: to,
        });

        return { rowId, time };
      });

    if (edited) {
      generation(createdAt, enabledAt, null);
      const editor = this.linkManagerAt(patient, enabledAt);

      world.audit(
        this.org.id,
        editor,
        editor.profile,
        'medication.updated',
        'medication',
        id,
        { patientId: patient.id, changedFields: ['remindersEnabled'] },
        enabledAt,
      );
    }

    const rowsFrom = edited ? enabledAt : createdAt;
    const rows = generation(
      rowsFrom,
      deactivatedAt,
      enabled && !deactivatedAt ? world.now : null,
    );

    if (deactivatedAt) {
      const by = this.linkManagerAt(patient, deactivatedAt);

      world.audit(
        this.org.id,
        by,
        by.profile,
        'medication.deactivated',
        'medication',
        id,
        null,
        deactivatedAt,
      );
    }

    if (!enabled || patientEnd) return;

    // Lembretes que o job teria gerado desde que a agenda vigente comecou.
    const until = deactivatedAt ?? world.now;

    for (const { rowId, time } of rows) {
      for (const scheduledAt of reminderOccurrences(
        { ...schedule, times: [time] },
        rowsFrom,
        until,
        10_000,
      )) {
        this.addAlert({
          patient,
          source: 'medication_reminder',
          severity: REMINDER_SEVERITY,
          generatedAt: minDate(
            addMs(scheduledAt, this.random.int(3, 55) * 1000),
            world.now,
          ),
          authorId: null,
          columns: {
            title: REMINDER_TITLE,
            message: reminderMessage({
              medicationName: template.name,
              doseAmount: template.dose.toFixed(3),
              doseUnit: template.unit,
              scheduledAt,
            }),
            medication_id: id,
            medication_reminder_id: rowId,
            scheduled_at: scheduledAt,
          },
          auditAfter: {
            source: 'medication_reminder',
            medicationId: id,
            reminderId: rowId,
            scheduledAt: scheduledAt.toISOString(),
            severity: REMINDER_SEVERITY,
          },
        });
      }
    }
  }

  // ------------------------------------------------- resolucao e notificacao

  private resolveAlerts(): void {
    const world = this.world;
    const limit = addMs(this.end, -MINUTE_MS);

    for (const alert of this.org.alerts) {
      const age = (world.now.getTime() - alert.generatedAt.getTime()) / HOUR_MS;
      const settled =
        alert.source === 'reading'
          ? alert.severity === 'critical'
            ? age > 6
            : age > 24
          : alert.source === 'absence'
            ? age > 24
            : age > 3;
      const probability =
        alert.source === 'reading'
          ? settled
            ? alert.severity === 'critical'
              ? 0.95
              : alert.severity === 'warning'
                ? 0.85
                : 0.6
            : 0.25
          : alert.source === 'absence'
            ? settled
              ? 0.7
              : 0.15
            : settled
              ? 0.85
              : 0.2;

      if (!this.random.chance(probability)) continue;

      const delayHours =
        alert.source === 'medication_reminder'
          ? this.random.float(0.05, 0.8)
          : alert.source === 'absence'
            ? this.random.float(1, 30)
            : alert.severity === 'critical'
              ? this.random.float(0.08, 3)
              : this.random.float(0.3, 26);
      const resolvedAt = addMs(alert.generatedAt, delayHours * HOUR_MS);

      if (resolvedAt > limit) continue;

      const resolver = this.resolverAt(alert, resolvedAt);

      if (!resolver) continue;

      alert.resolvedAt = resolvedAt;
      alert.resolvedBy = resolver.id;
      world.audit(
        this.org.id,
        resolver,
        resolver.profile,
        'alert.resolved',
        'alert',
        alert.id,
        { status: 'resolved' },
        resolvedAt,
      );
    }
  }

  private resolverAt(alert: AlertModel, at: Date): UserModel | null {
    const linked = (role: LinkRole) =>
      this.org.links
        .filter(
          (link) =>
            link.patientId === alert.patient.id &&
            link.role === role &&
            linkAt(link, at),
        )
        .map((link) => this.org.users.find((user) => user.id === link.userId)!)
        .filter(
          (user) =>
            activeAt(user, at) &&
            (role !== 'responsible_professional' ||
              user.profile === 'professional' ||
              user.profile === 'admin'),
        );
    const caregivers = linked('caregiver');
    const author = caregivers.find((user) => user.id === alert.authorId);
    const roll = this.random.next();
    const options =
      alert.source === 'medication_reminder'
        ? roll < 0.9
          ? caregivers
          : linked('responsible_professional')
        : alert.source === 'absence'
          ? roll < 0.6
            ? linked('responsible_professional')
            : caregivers
          : roll < 0.55
            ? linked('responsible_professional')
            : roll < 0.85
              ? author
                ? [author]
                : caregivers
              : this.activeStaff('admin', at);

    return options.length > 0
      ? this.random.pick(options)
      : (linked('responsible_professional')[0] ?? null);
  }

  private createPreferences(): void {
    const all = () => ({ inApp: true, push: true, email: true });
    const base = (): PreferenceModel => ({
      organizationAlerts: false,
      channels: { reading: all(), absence: all(), medication_reminder: all() },
    });
    const optInAdmin: Record<string, number> = {
      'santa-clara-geriatria': 1,
      'sao-lucas-atencao-domiciliar': 0,
      'recanto-dos-ipes': 0,
    };

    const production = this.world.production;

    for (const user of this.org.users.filter(
      (u) => u.pending === null || production,
    )) {
      let preference: PreferenceModel | null = null;

      if (
        user.profile === 'admin' &&
        this.staff('admin').indexOf(user) === optInAdmin[this.spec.code]
      ) {
        preference = base();
        preference.organizationAlerts = true;
        preference.channels.medication_reminder = {
          inApp: false,
          push: false,
          email: false,
        };
      } else if (user.profile === 'professional' && this.random.chance(0.4)) {
        preference = base();
        preference.channels.medication_reminder = {
          inApp: false,
          push: false,
          email: false,
        };
      } else if (user.profile === 'caregiver' && this.random.chance(0.35)) {
        preference = base();
        preference.channels.medication_reminder.email = false;
        preference.channels.absence.email = false;
      } else if (user.profile === 'family' && this.random.chance(0.4)) {
        preference = base();
        preference.channels.medication_reminder = {
          inApp: true,
          push: false,
          email: false,
        };
        preference.channels.absence.email = false;
      }

      // Em producao todo usuario ficticio, inclusive o pendente, fica sem e-mail.
      if (production) {
        preference ??= base();

        for (const channel of Object.values(preference.channels)) {
          channel.email = false;
        }
      }

      if (!preference) continue;

      const at = minDate(
        addMs(
          user.activatedAt ?? user.createdAt,
          this.random.float(1, 72) * HOUR_MS,
        ),
        addMs(this.world.now, -MINUTE_MS),
      );

      this.org.preferences.set(user.id, preference);
      this.world.push('notification_preferences', {
        id: randomUUID(),
        organization_id: this.org.id,
        user_id: user.id,
        organization_alerts: preference.organizationAlerts,
        reading_in_app: preference.channels.reading.inApp,
        reading_push: preference.channels.reading.push,
        reading_email: preference.channels.reading.email,
        absence_in_app: preference.channels.absence.inApp,
        absence_push: preference.channels.absence.push,
        absence_email: preference.channels.absence.email,
        medication_reminder_in_app:
          preference.channels.medication_reminder.inApp,
        medication_reminder_push: preference.channels.medication_reminder.push,
        medication_reminder_email:
          preference.channels.medication_reminder.email,
        created_at: at,
        updated_at: at,
        deleted_at: null,
      });
      // Quem ainda nao entrou nao alterou nada: sem evento de auditoria.
      if (user.activatedAt) {
        this.world.audit(
          this.org.id,
          user,
          user.profile,
          'notification_preferences.updated',
          'notification_preferences',
          user.id,
          { changed: ['channels'] },
          at,
        );
      }
    }
  }

  /**
   * Destinatarios como `insertAlertNotifications`, mas no instante da geracao:
   * vinculos vigentes e autorizados naquele momento e admins com opt-in.
   */
  private createNotifications(): void {
    const world = this.world;

    for (const alert of this.org.alerts) {
      const at = alert.generatedAt;

      if (this.org.deactivatedAt && at >= this.org.deactivatedAt) continue;

      const recipients = new Map<
        string,
        'patient_link' | 'organization_admin'
      >();

      for (const link of this.org.links) {
        if (link.patientId !== alert.patient.id || !linkAt(link, at)) continue;

        const user = this.org.users.find((u) => u.id === link.userId)!;
        const authorized =
          link.role === user.profile ||
          (link.role === 'responsible_professional' &&
            (user.profile === 'professional' || user.profile === 'admin'));

        if (authorized && activeAt(user, at))
          recipients.set(user.id, 'patient_link');
      }

      for (const [userId, preference] of this.org.preferences) {
        const user = this.org.users.find((u) => u.id === userId)!;

        if (
          preference.organizationAlerts &&
          user.profile === 'admin' &&
          activeAt(user, at) &&
          !recipients.has(userId)
        ) {
          recipients.set(userId, 'organization_admin');
        }
      }

      for (const [userId, reason] of recipients) {
        const channels = this.org.preferences.get(userId)?.channels[
          alert.source
        ] ?? { inApp: true, push: true, email: true };

        if (!channels.inApp && !channels.push && !channels.email) continue;

        const id = randomUUID();
        const old = world.now.getTime() - at.getTime() > 2 * DAY_MS;
        let readAt: Date | null = null;

        if (channels.inApp) {
          if (alert.resolvedBy === userId) {
            readAt = maxDate(
              at,
              addMs(alert.resolvedAt!, -this.random.float(0, 20) * MINUTE_MS),
            );
          } else if (this.random.chance(old ? 0.75 : 0.3)) {
            readAt = minDate(
              addMs(at, this.random.float(0.1, 20) * HOUR_MS),
              addMs(world.now, -MINUTE_MS),
            );
          }
        }

        world.push('alert_notifications', {
          id,
          organization_id: this.org.id,
          alert_id: alert.id,
          user_id: userId,
          reason,
          in_app: channels.inApp,
          read_at: readAt,
          created_at: at,
          updated_at: readAt ?? at,
          deleted_at: null,
        });

        if (channels.email) {
          const sentAt = addMs(at, this.random.int(8, 70) * 1000);

          world.push('notification_deliveries', {
            id: randomUUID(),
            organization_id: this.org.id,
            notification_id: id,
            channel: 'email',
            push_subscription_id: null,
            status: 'sent',
            attempts: 1,
            next_attempt_at: at,
            last_error_code: null,
            sent_at: sentAt,
            created_at: at,
            updated_at: sentAt,
            deleted_at: null,
          });
        }
      }
    }
  }

  // ------------------------------------------------- acessos e exportacoes

  private createLoginsAndExports(): void {
    const world = this.world;
    const recordDays = new Map<string, Map<string, Date>>();

    for (const record of this.org.records) {
      const day = localDay(record.createdAt);
      const days = recordDays.get(record.authorId) ?? new Map<string, Date>();

      if (!days.has(day) || days.get(day)! > record.createdAt)
        days.set(day, record.createdAt);
      recordDays.set(record.authorId, days);
    }

    for (const user of this.org.users) {
      if (!user.activatedAt) continue;

      const from = maxDate(user.activatedAt, world.windowStart);
      const to = minDate(user.deactivatedAt ?? world.now, this.end);
      const logins: Date[] = [];

      if (user.profile === 'caregiver') {
        for (const first of recordDays.get(user.id)?.values() ?? []) {
          const at = addMs(first, -this.random.float(5, 40) * MINUTE_MS);

          if (at > from) logins.push(at);
        }
      } else {
        const everyDays =
          user.profile === 'family'
            ? [3, 8]
            : user.profile === 'admin'
              ? [1, 2]
              : [1, 1];

        for (
          let day = localDay(from);
          day <= localDay(to);
          day = addDays(day, this.random.int(everyDays[0], everyDays[1]))
        ) {
          const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();

          if (
            user.profile !== 'family' &&
            (weekday === 0 || weekday === 6) &&
            this.random.chance(0.85)
          )
            continue;

          const at =
            user.profile === 'family'
              ? localInstant(
                  this.random,
                  day,
                  this.random.int(18 * 60, 22 * 60),
                )
              : localInstant(
                  this.random,
                  day,
                  this.random.int(7 * 60 + 30, 10 * 60),
                );

          if (at > from && at < to) logins.push(at);
        }
      }

      for (const at of logins) {
        world.audit(
          this.org.id,
          user,
          user.profile,
          'auth.login_succeeded',
          'user',
          user.id,
          null,
          at,
        );
      }

      const last = logins.reduce<Date | null>(
        (latest, at) => (!latest || at > latest ? at : latest),
        null,
      );

      user.lastAccessAt = last ?? user.activatedAt;
    }

    // Exportacoes que alimentam "Relatorios recentes" (BE-30).
    const professionals = this.staff('professional');
    const reportCount = this.spec.plan === 'enterprise' ? 10 : 4;

    for (let index = 0; index < reportCount; index += 1) {
      const at = this.atLocal(
        world.between(world.windowStart, addMs(this.end, -HOUR_MS)),
        9 * 60,
        17 * 60,
      );
      const by = professionals.filter((user) => activeAt(user, at));
      const patient = this.random.pick(
        this.org.patients.filter((p) => p.createdAt < at),
      );

      if (!by.length || !patient || at >= this.end) continue;

      const to = localDay(at);
      const user = this.random.pick(by);

      world.audit(
        this.org.id,
        user,
        user.profile,
        'patient_report.exported',
        'patient',
        patient.id,
        { from: addDays(to, -29), to },
        at,
      );
    }

    if (this.spec.plan === 'enterprise' && !this.org.deactivatedAt) {
      for (let index = 0; index < 4; index += 1) {
        const at = this.atLocal(
          world.ago(this.random.float(1, 60)),
          9 * 60,
          18 * 60,
        );
        const admin = this.adminAt(at);
        const to = localDay(at);

        if (at >= world.now) continue;

        world.audit(
          this.org.id,
          admin,
          'admin',
          'management_report.exported',
          'organization',
          this.org.id,
          {
            type: index % 2 === 0 ? 'alerts' : 'caregiver_activity',
            format: 'pdf',
            from: addDays(to, -29),
            to,
            condition: index === 2 ? 'diabetes' : null,
          },
          at,
        );
      }
    }
  }

  private atLocal(at: Date, fromMinutes: number, toMinutes: number): Date {
    return this.world.atLocal(at, fromMinutes, toMinutes);
  }

  // --------------------------------------------------------------- gravacao

  private writeRows(): void {
    const world = this.world;

    for (const user of this.org.users) {
      const status = user.pending
        ? 'pending'
        : user.deactivatedAt
          ? 'inactive'
          : 'active';

      world.push('users', {
        id: user.id,
        organization_id: this.org.id,
        profile_id: this.org.profiles[user.profile as ProfileCode],
        name: user.name,
        email: user.email,
        cpf: generateCpf(this.random, this.cpfs),
        phone: this.phone(),
        password_hash: user.pending === 'link' ? null : world.passwordHash,
        status,
        last_access_at: user.lastAccessAt,
        must_change_password: user.pending === 'temporary_password',
        password_changed_at: user.activatedAt,
        temporary_password_expires_at:
          user.pending === 'temporary_password'
            ? addMs(user.createdAt, 24 * HOUR_MS)
            : null,
        created_at: user.createdAt,
        updated_at:
          user.deactivatedAt ??
          user.lastAccessAt ??
          user.activatedAt ??
          user.createdAt,
        deleted_at: user.deactivatedAt,
      });

      if (world.terms && status === 'active' && !this.org.deactivatedAt) {
        const acceptedAt = world.between(
          maxDate(world.terms.publishedAt, user.activatedAt!),
          world.now,
        );

        world.push('terms_acceptances', {
          id: randomUUID(),
          organization_id: this.org.id,
          user_id: user.id,
          terms_version_id: world.terms.id,
          terms_version: world.terms.version,
          content_hash: world.terms.contentHash,
          profile_code: user.profile,
          accepted_at: acceptedAt,
          ip_address: user.ip,
          user_agent: this.random.pick(USER_AGENTS),
          request_id: randomUUID(),
          created_at: acceptedAt,
          updated_at: acceptedAt,
          deleted_at: null,
        });
        world.audit(
          this.org.id,
          user,
          user.profile,
          'terms.accepted',
          'terms_version',
          world.terms.id,
          { version: world.terms.version },
          acceptedAt,
        );
      }
    }

    for (const link of this.org.links) {
      world.push('user_patients', {
        id: link.id,
        organization_id: this.org.id,
        user_id: link.userId,
        patient_id: link.patientId,
        role: link.role,
        link_type: link.linkType,
        note: link.note,
        created_at: link.createdAt,
        updated_at: link.revokedAt ?? link.createdAt,
        deleted_at: link.revokedAt,
      });
    }

    for (const alert of this.org.alerts) {
      world.push('alerts', {
        id: alert.id,
        organization_id: this.org.id,
        patient_id: alert.patient.id,
        source: alert.source,
        rule_id: null,
        follow_up_record_id: null,
        response_item_id: null,
        title: '',
        message: '',
        severity: alert.severity,
        status: alert.resolvedAt ? 'resolved' : 'open',
        field_key: null,
        field_name: null,
        field_unit: null,
        value: null,
        operator: null,
        reference_value: null,
        form_id: null,
        absence_since: null,
        due_at: null,
        frequency_interval: null,
        frequency_unit: null,
        medication_id: null,
        medication_reminder_id: null,
        scheduled_at: null,
        resolved_at: alert.resolvedAt,
        resolved_by_user_id: alert.resolvedBy,
        generated_at: alert.generatedAt,
        created_at: alert.generatedAt,
        updated_at: alert.resolvedAt ?? alert.generatedAt,
        deleted_at: null,
        ...alert.columns,
      });
      world.audit(
        this.org.id,
        null,
        null,
        'alert.generated',
        'alert',
        alert.id,
        alert.auditAfter,
        alert.generatedAt,
      );
    }
  }
}

// ------------------------------------------------------------ plataforma

const ensurePlatform = async (
  manager: EntityManager,
  now: Date,
): Promise<{ id: string; profileId: string }> => {
  const [existing] = await manager.query<Array<{ id: string }>>(
    `SELECT id FROM organizations WHERE kind = 'platform'`,
  );
  let id = existing?.id;

  if (!id) {
    const createdAt = addMs(now, -330 * DAY_MS);

    [{ id }] = await manager.query<Array<{ id: string }>>(
      `INSERT INTO organizations (kind, code, trade_name, created_at, updated_at)
       VALUES ('platform', $1, 'VitaCare', $2, $2)
       RETURNING id`,
      [PLATFORM_CODE, createdAt],
    );
    await manager.query(
      `INSERT INTO audit_events (organization_id, actor_type, action, entity_type, entity_id, occurred_at, created_at)
       VALUES ($1, 'system', 'organization.platform_seeded', 'organization', $1, $2, $2)`,
      [id, createdAt],
    );
  }

  const [profile] = await manager.query<Array<{ id: string }>>(
    `SELECT id FROM access_profiles WHERE organization_id = $1 AND code = 'platform_admin'`,
    [id],
  );
  const profileId =
    profile?.id ??
    (
      await manager.query<Array<{ id: string }>>(
        `INSERT INTO access_profiles (organization_id, code, name, description)
         VALUES ($1, 'platform_admin', 'Administrador master', 'Administracao da plataforma VitaCare')
         RETURNING id`,
        [id],
      )
    )[0].id;

  await grantPermissions(manager, id, profileId, PLATFORM_ADMIN_PERMISSIONS);

  return { id, profileId };
};

/** Os masters pedidos entram ativos; conta existente nao e alterada. */
const ensureMasters = async (
  manager: EntityManager,
  random: DemoRandom,
  platform: { id: string; profileId: string },
  passwordHash: string,
  now: Date,
): Promise<{ masters: MasterModel[]; created: number }> => {
  const cpfs = new Set(
    (
      await manager.query<Array<{ cpf: string }>>(
        `SELECT cpf FROM users WHERE organization_id = $1`,
        [platform.id],
      )
    ).map((row) => row.cpf),
  );
  const masters: MasterModel[] = [];
  let created = 0;

  for (const [index, master] of DEMO_MASTERS.entries()) {
    const [existing] = await manager.query<Array<{ id: string }>>(
      `SELECT id FROM users WHERE organization_id = $1 AND email = $2`,
      [platform.id, master.email],
    );
    const ip = `203.0.113.${200 + index}`;

    if (existing) {
      masters.push({ id: existing.id, name: master.name, ip });
      continue;
    }

    const createdAt = addMs(now, -(320 - index) * DAY_MS);
    const [{ id }] = await manager.query<Array<{ id: string }>>(
      `INSERT INTO users
         (organization_id, profile_id, name, email, cpf, password_hash, status,
          must_change_password, password_changed_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'active', false, $7, $7, $7)
       RETURNING id`,
      [
        platform.id,
        platform.profileId,
        master.name,
        master.email,
        generateCpf(random, cpfs),
        passwordHash,
        createdAt,
      ],
    );

    masters.push({ id, name: master.name, ip });
    created += 1;
  }

  return { masters, created };
};

// ---------------------------------------------------------------- entrada

/**
 * Base de demonstracao: seis organizacoes ficticias com ~90 dias de uso
 * simulado (pacientes, vinculos, formularios versionados, registros com
 * medicoes plausiveis, anexos, medicamentos com agenda, alertas das tres
 * origens, resolucoes, notificacoes, termo aceito e trilha de auditoria) e os
 * administradores master pedidos. Tudo numa transacao: ou entra inteiro, ou
 * nada. Os cursores dos jobs (`checked_through`, `dispatched_through`,
 * `alerts_evaluated_at`) ficam em "agora", entao a API nao gera atrasados ao
 * subir. Rodar de novo nao duplica: as organizacoes ja existentes encerram a
 * execucao, e so os masters ausentes sao criados.
 */
export const runDemoSeed = async (
  dataSource: DataSource,
  passwords: PasswordHasher,
  options: DemoSeedOptions,
): Promise<DemoSeedResult> => {
  const passwordHash = await passwords.hash(options.password ?? DEMO_PASSWORD);
  const root = resolve(options.storagePath);
  const written: string[] = [];

  try {
    return await dataSource.transaction(async (manager) => {
      await manager.query(
        `SELECT pg_advisory_xact_lock(hashtext('vitacare-demo-seed'))`,
      );

      const [{ now }] = await manager.query<Array<{ now: Date }>>(
        'SELECT now() AS now',
      );
      const random = new DemoRandom(SEED + 1);
      const platform = await ensurePlatform(manager, now);
      const { masters, created } = await ensureMasters(
        manager,
        random,
        platform,
        passwordHash,
        now,
      );
      const existing = await manager.query<Array<{ code: string }>>(
        `SELECT code FROM organizations WHERE code = ANY($1::varchar[])`,
        [DEMO_ORGANIZATION_CODES],
      );

      if (existing.length > 0) {
        return {
          applied: false,
          mastersCreated: created,
          counts: [],
          files: 0,
          accounts: [],
        };
      }

      const planRows = await manager.query<Array<{ id: string; code: string }>>(
        `SELECT id, code FROM usage_plans WHERE code IN ('basic', 'enterprise')`,
      );
      const plans = Object.fromEntries(
        planRows.map((row) => [row.code, row.id]),
      ) as Record<'basic' | 'enterprise', string>;

      if (!plans.basic || !plans.enterprise) {
        throw new Error(
          'Catalogo de planos ausente: rode as migrations antes do seed.',
        );
      }

      const [terms] = await manager.query<
        Array<{
          id: string;
          version: number;
          contentHash: string;
          publishedAt: Date;
        }>
      >(
        `SELECT id, version, content_hash AS "contentHash", published_at AS "publishedAt"
           FROM terms_versions ORDER BY version DESC LIMIT 1`,
      );
      const world = new DemoWorld(
        now,
        passwordHash,
        plans,
        platform.id,
        masters,
        terms ?? null,
        options.attachments,
        options.production === true,
      );
      const orgs: OrgModel[] = [];

      for (const [index, spec] of DEMO_ORGANIZATIONS.entries()) {
        const createdAt = world.atLocal(
          world.ago(spec.createdDaysAgo),
          9 * 60,
          11 * 60,
        );
        const deactivatedAt = spec.deactivatedDaysAgo
          ? world.atLocal(world.ago(spec.deactivatedDaysAgo), 10 * 60, 16 * 60)
          : null;
        const org: OrgModel = {
          id: randomUUID(),
          spec,
          createdAt,
          deactivatedAt,
          profiles: {} as Record<ProfileCode, string>,
          ddd: spec.phone.slice(0, 2),
          users: [],
          patients: [],
          links: [],
          forms: [],
          rules: [],
          records: [],
          alerts: [],
          preferences: new Map(),
        };
        const current =
          PLAN_STORIES[spec.code] === 'upgrade' ? 'enterprise' : spec.plan;

        await insertRows(manager, 'organizations', [
          {
            id: org.id,
            kind: 'tenant',
            usage_plan_id: plans[current],
            code: spec.code,
            trade_name: spec.tradeName,
            legal_name: spec.legalName,
            document: world.cnpj(),
            phone: spec.phone,
            email: `contato@${spec.domain}`,
            status: deactivatedAt ? 'inactive' : 'active',
            created_at: createdAt,
            updated_at: deactivatedAt ?? createdAt,
            deleted_at: deactivatedAt,
          },
        ]);
        org.profiles = await provisionTenantProfiles(manager, org.id);

        const master = masters[index % masters.length];

        world.auditAsMaster(
          master,
          org.id,
          'organization.created',
          'organization',
          org.id,
          null,
          createdAt,
        );

        if (deactivatedAt) {
          world.auditAsMaster(
            masters[(index + 1) % masters.length],
            org.id,
            'organization.deactivated',
            'organization',
            org.id,
            null,
            deactivatedAt,
          );
        }

        orgs.push(org);
      }

      const totals = new Map<string, number>([['organizations', orgs.length]]);
      let files = 0;

      // Uma organizacao por vez, gravada e liberada antes da proxima: o pico
      // de memoria e o da maior, nao o da base inteira (o container de
      // producao tem 512 MiB divididos com a API).
      for (const org of orgs) {
        const simulator = new OrganizationSimulator(world, org);

        simulator.run();
        await simulator.finishAttachments();

        for (const table of TABLE_ORDER) {
          const rows = world.tables.get(table)!;

          totals.set(
            table,
            (totals.get(table) ?? 0) + (await insertRows(manager, table, rows)),
          );
          rows.length = 0;
        }

        for (const file of world.files) {
          const path = join(root, file.key);

          await mkdir(dirname(path), { recursive: true });
          written.push(path);
          await writeFile(path, file.content);
          await chmod(path, 0o640);
        }

        files += world.files.length;
        world.files.length = 0;
        org.users = [];
        org.patients = [];
        org.links = [];
        org.forms = [];
        org.rules = [];
        org.records = [];
        org.alerts = [];
        org.preferences.clear();
      }

      return {
        applied: true,
        mastersCreated: created,
        counts: [...totals.entries()],
        files,
        accounts: world.accounts,
      };
    });
  } catch (error) {
    await Promise.all(written.map((path) => rm(path, { force: true })));
    throw error;
  }
};
