import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DataSource } from 'typeorm';

import { PublishTermsOfUseV11792200000001 } from '@/database/migrations/1792200000001-PublishTermsOfUseV1';
import { PublishTermsOfUseV21792300000000 } from '@/database/migrations/1792300000000-PublishTermsOfUseV2';
import { PublishTermsOfUseV31792400000000 } from '@/database/migrations/1792400000000-PublishTermsOfUseV3';
import { DEMO_MASTERS } from '@/database/seeds/demo/demoCatalog';
import {
  DEMO_ORGANIZATION_CODES,
  DEMO_PASSWORD,
  runDemoSeed,
} from '@/database/seeds/demo/demoSeed';
import { AlertRepository } from '@/modules/Alert/repositories/alert.repository';
import { LoginUseCase } from '@/modules/Auth/Login/login.useCase';
import { AuthIdentityRepository } from '@/modules/Auth/repositories/authIdentity.repository';
import { AuthTransactionRepository } from '@/modules/Auth/repositories/authTransaction.repository';
import { PasswordHasher } from '@/modules/Auth/security/passwordHasher';
import { TokenService } from '@/modules/Auth/security/token.service';
import { AbsenceMonitorRepository } from '@/modules/Automation/repositories/absenceMonitor.repository';
import { MedicationReminderDispatchRepository } from '@/modules/Automation/repositories/medicationReminderDispatch.repository';

import {
  ALL_MIGRATIONS,
  testDataSource,
  TRUNCATE_AUTOMATION,
} from '../modules/Automation/automation.fixtures';

const databaseUrl = process.env.VITACARE_TEST_DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

const SETTINGS: Record<string, number> = {
  'auth.sessionIdleSeconds': 1800,
  'auth.sessionAbsoluteSeconds': 43200,
  'auth.firstAccessSeconds': 600,
};

const allowAllLimiter = {
  assertLoginAllowed: jest.fn().mockResolvedValue(undefined),
  recordLoginFailure: jest.fn().mockResolvedValue(undefined),
  clearLoginFailures: jest.fn().mockResolvedValue(undefined),
};

/** Mesma consulta `MATCHES` do `AlertRepository`, sobre todos os registros. */
const EXPECTED_READING_ALERTS = `
  SELECT ar.id AS rule_id, i.id AS item_id
    FROM follow_up_records rec
    JOIN follow_up_responses resp ON resp.record_id = rec.id
    JOIN follow_up_response_items i ON i.response_id = resp.id
    JOIN follow_up_form_fields ff ON ff.id = i.field_id
    JOIN alert_rules ar
      ON ar.organization_id = resp.organization_id
     AND ar.form_id = resp.form_id
     AND ar.field_key = ff.field_key
     AND ar.created_at <= rec.created_at
     AND (ar.deleted_at IS NULL OR ar.deleted_at > rec.created_at)
     AND (ar.patient_id = rec.patient_id
          OR (ar.patient_id IS NULL AND NOT EXISTS (
                SELECT 1 FROM alert_rules own
                 WHERE own.organization_id = ar.organization_id
                   AND own.form_id = ar.form_id
                   AND own.field_key = ar.field_key
                   AND own.patient_id = rec.patient_id
                   AND own.created_at <= rec.created_at
                   AND (own.deleted_at IS NULL OR own.deleted_at > rec.created_at))))
   WHERE ff.field_type IN ('number', 'scale')
     AND CASE ar.operator
           WHEN 'gt' THEN i.value::numeric > ar.reference_value
           WHEN 'gte' THEN i.value::numeric >= ar.reference_value
           WHEN 'lt' THEN i.value::numeric < ar.reference_value
           ELSE i.value::numeric <= ar.reference_value
         END`;

describeWithDatabase('seed de demonstracao em PostgreSQL descartavel', () => {
  let dataSource: DataSource;
  let migrated = 0;
  let storage: string;
  let firstRun: Awaited<ReturnType<typeof runDemoSeed>>;

  const scalar = async (sql: string, parameters: unknown[] = []) => {
    const rows: Array<{ value: string | null }> = await dataSource.query(
      sql,
      parameters,
    );

    return Number(rows[0]?.value ?? 0);
  };

  beforeAll(async () => {
    const parsed = new URL(databaseUrl!);

    if (
      !['127.0.0.1', 'localhost'].includes(parsed.hostname) ||
      parsed.pathname !== '/vitacare_schema_test'
    ) {
      throw new Error(
        'O teste do seed exige um banco local vitacare_schema_test.',
      );
    }

    dataSource = testDataSource(databaseUrl!, [
      ...ALL_MIGRATIONS,
      PublishTermsOfUseV11792200000001,
      PublishTermsOfUseV21792300000000,
      PublishTermsOfUseV31792400000000,
    ]);
    await dataSource.initialize();

    const [{ table }]: Array<{ table: string | null }> = await dataSource.query(
      "SELECT to_regclass('public.organizations')::text AS table",
    );

    if (table !== null) {
      throw new Error('O banco de teste ja contem a tabela organizations.');
    }

    migrated = (await dataSource.runMigrations()).length;
    storage = await mkdtemp(join(tmpdir(), 'vitacare-demo-seed-'));
    firstRun = await runDemoSeed(dataSource, new PasswordHasher(), {
      attachments: true,
      storagePath: storage,
    });
  }, 300000);

  afterAll(async () => {
    if (storage) await rm(storage, { recursive: true, force: true });
    if (!dataSource?.isInitialized) return;

    await dataSource.query(TRUNCATE_AUTOMATION);

    for (let index = 0; index < migrated; index += 1) {
      await dataSource.undoLastMigration();
    }

    await dataSource.destroy();
  }, 120000);

  it('cria as organizacoes, o uso simulado e os tres masters', async () => {
    expect(firstRun.applied).toBe(true);
    expect(firstRun.mastersCreated).toBe(DEMO_MASTERS.length);

    const counts = Object.fromEntries(firstRun.counts);

    expect(counts.organizations).toBe(DEMO_ORGANIZATION_CODES.length);
    expect(counts.patients).toBeGreaterThan(150);
    expect(counts.follow_up_records).toBeGreaterThan(10000);
    expect(counts.alerts).toBeGreaterThan(1000);
    expect(counts.alert_notifications).toBeGreaterThan(1000);
    expect(firstRun.files).toBe(counts.follow_up_attachments);

    const masters = await dataSource.query<Array<{ email: string }>>(
      `SELECT u.email FROM users u
         JOIN organizations o ON o.id = u.organization_id AND o.kind = 'platform'
         JOIN access_profiles p ON p.id = u.profile_id AND p.code = 'platform_admin'
        WHERE u.status = 'active'
        ORDER BY u.email`,
    );

    expect(masters.map((row) => row.email)).toEqual(
      DEMO_MASTERS.map((master) => master.email).sort(),
    );

    for (const source of ['reading', 'absence', 'medication_reminder']) {
      expect(
        await scalar(`SELECT count(*) AS value FROM alerts WHERE source = $1`, [
          source,
        ]),
      ).toBeGreaterThan(50);
    }
  }, 60000);

  it('nao duplica nada quando roda de novo', async () => {
    const before = await scalar('SELECT count(*) AS value FROM users');
    const again = await runDemoSeed(dataSource, new PasswordHasher(), {
      attachments: true,
      storagePath: storage,
    });

    expect(again).toMatchObject({ applied: false, mastersCreated: 0 });
    expect(await scalar('SELECT count(*) AS value FROM users')).toBe(before);
  }, 120000);

  it('gera exatamente os alertas por leitura que a avaliacao da API geraria', async () => {
    const missing = await scalar(
      `SELECT count(*) AS value FROM (
         ${EXPECTED_READING_ALERTS}
         EXCEPT SELECT rule_id, response_item_id FROM alerts WHERE source = 'reading') x`,
    );
    const extra = await scalar(
      `SELECT count(*) AS value FROM (
         SELECT rule_id, response_item_id FROM alerts WHERE source = 'reading'
         EXCEPT ${EXPECTED_READING_ALERTS}) x`,
    );

    expect({ missing, extra }).toEqual({ missing: 0, extra: 0 });
  }, 60000);

  it('deixa os jobs sem atraso para gerar: avaliacao, ausencia e lembretes', async () => {
    const [{ now }] = await dataSource.query<Array<{ now: Date }>>(
      'SELECT now() AS now',
    );
    const pending = await new AlertRepository(dataSource).findPendingRecords(
      0,
      10,
    );

    expect(pending).toHaveLength(0);

    const absences = new AbsenceMonitorRepository(dataSource);
    const reminders = new MedicationReminderDispatchRepository(dataSource);
    let generated = 0;

    for (const repository of [absences, reminders]) {
      for (const item of await repository.findDue(now, 1000, [])) {
        const outcome = await repository.dispatch(
          item.organizationId,
          item.id,
          now,
        );

        if (outcome.kind === 'dispatched') generated += outcome.alerts;
      }
    }

    // So o que venceu entre o fim do seed e agora (segundos) pode sair.
    expect(generated).toBeLessThanOrEqual(2);
  }, 120000);

  it('respeita limites de plano, vinculos e autoria', async () => {
    const overLimit = await scalar(
      `SELECT count(*) AS value
         FROM organizations o
         JOIN organization_plan_terms t
           ON t.organization_id = o.id AND t.superseded_at IS NULL
         JOIN usage_plans p ON p.id = t.usage_plan_id
        WHERE (SELECT count(*) FROM users u
                WHERE u.organization_id = o.id AND u.status IN ('active', 'pending'))
              > coalesce(t.user_limit, p.user_limit)`,
    );
    const withoutResponsible = await scalar(
      `SELECT count(*) AS value FROM patients p
        WHERE (SELECT count(*) FROM user_patients l
                WHERE l.patient_id = p.id
                  AND l.role = 'responsible_professional'
                  AND l.deleted_at IS NULL) <> 1`,
    );
    const authorWithoutLink = await scalar(
      `SELECT count(*) AS value FROM follow_up_records r
        WHERE NOT EXISTS (
          SELECT 1 FROM user_patients l
           WHERE l.patient_id = r.patient_id
             AND l.user_id = r.author_user_id
             AND l.role = 'caregiver'
             AND l.created_at <= r.created_at
             AND (l.deleted_at IS NULL OR l.deleted_at > r.created_at))`,
    );
    const recordsOfInactive = await scalar(
      `SELECT count(*) AS value FROM follow_up_records r
         JOIN patients p ON p.id = r.patient_id
        WHERE p.deleted_at IS NOT NULL AND r.created_at >= p.deleted_at`,
    );

    expect({
      overLimit,
      withoutResponsible,
      authorWithoutLink,
      recordsOfInactive,
    }).toEqual({
      overLimit: 0,
      withoutResponsible: 0,
      authorWithoutLink: 0,
      recordsOfInactive: 0,
    });
  }, 60000);

  it('grava o arquivo de cada anexo no armazenamento', async () => {
    const attachments = await dataSource.query<
      Array<{ storageKey: string; sizeBytes: number }>
    >(
      `SELECT storage_key AS "storageKey", size_bytes AS "sizeBytes"
         FROM follow_up_attachments`,
    );

    expect(attachments.length).toBeGreaterThan(0);

    for (const attachment of attachments) {
      const file = await stat(join(storage, attachment.storageKey));

      expect(file.size).toBe(attachment.sizeBytes);
    }
  }, 60000);

  it('autentica o master (termo pendente) e o admin (termo aceito)', async () => {
    const config = { getOrThrow: (key: string) => SETTINGS[key] } as never;
    const login = new LoginUseCase(
      new AuthIdentityRepository(dataSource),
      new AuthTransactionRepository(dataSource),
      allowAllLimiter as never,
      new PasswordHasher(),
      new TokenService(),
      config,
    );
    const [admin] = await dataSource.query<Array<{ email: string }>>(
      `SELECT u.email FROM users u
         JOIN organizations o ON o.id = u.organization_id AND o.code = $1
         JOIN access_profiles p ON p.id = u.profile_id AND p.code = 'admin'
        WHERE u.status = 'active'
        ORDER BY u.created_at LIMIT 1`,
      [DEMO_ORGANIZATION_CODES[0]],
    );

    const masterSession = await login.execute(
      {
        organizationCode: 'vitacare',
        email: DEMO_MASTERS[0].email,
        password: DEMO_PASSWORD,
      },
      { ip: '127.0.0.1' },
    );
    const adminSession = await login.execute(
      {
        organizationCode: DEMO_ORGANIZATION_CODES[0],
        email: admin.email,
        password: DEMO_PASSWORD,
      },
      { ip: '127.0.0.1' },
    );

    expect(masterSession.state).toBe('terms_acceptance_required');
    expect(adminSession.state).toBe('authenticated');
  }, 60000);
});
