import type { DataSource } from 'typeorm';

import { PublishTermsOfUseV11792200000001 } from '@/database/migrations/1792200000001-PublishTermsOfUseV1';
import { PublishTermsOfUseV21792300000000 } from '@/database/migrations/1792300000000-PublishTermsOfUseV2';
import { PublishTermsOfUseV31792400000000 } from '@/database/migrations/1792400000000-PublishTermsOfUseV3';
import { DEMO_MASTERS } from '@/database/seeds/demo/demoCatalog';
import { DEMO_PASSWORD, runDemoSeed } from '@/database/seeds/demo/demoSeed';
import { LoginUseCase } from '@/modules/Auth/Login/login.useCase';
import { AuthIdentityRepository } from '@/modules/Auth/repositories/authIdentity.repository';
import { AuthTransactionRepository } from '@/modules/Auth/repositories/authTransaction.repository';
import { PasswordHasher } from '@/modules/Auth/security/passwordHasher';
import { TokenService } from '@/modules/Auth/security/token.service';
import { insertAlertNotifications } from '@/modules/Notification/repositories/alertNotification.query';

import {
  ALL_MIGRATIONS,
  testDataSource,
  TRUNCATE_AUTOMATION,
} from '../modules/Automation/automation.fixtures';

const databaseUrl = process.env.VITACARE_TEST_DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

const PASSWORD = 'Demo-Producao-2026';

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

describeWithDatabase('seed de demonstracao no modo producao', () => {
  let dataSource: DataSource;
  let migrated = 0;

  const scalar = async (sql: string) => {
    const rows: Array<{ value: string | null }> = await dataSource.query(sql);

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
    migrated = (await dataSource.runMigrations()).length;

    const result = await runDemoSeed(dataSource, new PasswordHasher(), {
      attachments: false,
      storagePath: '/nao-usado',
      password: PASSWORD,
      production: true,
    });

    expect(result.applied).toBe(true);
  }, 300000);

  afterAll(async () => {
    if (!dataSource?.isInitialized) return;

    await dataSource.query(TRUNCATE_AUTOMATION);

    for (let index = 0; index < migrated; index += 1) {
      await dataSource.undoLastMigration();
    }

    await dataSource.destroy();
  }, 120000);

  it('desliga o e-mail de todo usuario ficticio, inclusive o pendente', async () => {
    expect(
      await scalar(
        `SELECT count(*) AS value FROM users u
           JOIN organizations o ON o.id = u.organization_id AND o.kind = 'tenant'
          WHERE NOT EXISTS (
                  SELECT 1 FROM notification_preferences p
                   WHERE p.user_id = u.id
                     AND NOT (p.reading_email OR p.absence_email OR p.medication_reminder_email))`,
      ),
    ).toBe(0);
    expect(
      await scalar('SELECT count(*) AS value FROM notification_deliveries'),
    ).toBe(0);
  }, 60000);

  it('nao cria entrega de e-mail para um alerta novo', async () => {
    const [alert] = await dataSource.query<
      Array<{ id: string; organizationId: string }>
    >(
      `SELECT a.id, a.organization_id AS "organizationId"
         FROM alerts a
         JOIN organizations o ON o.id = a.organization_id AND o.status = 'active'
        ORDER BY a.generated_at DESC LIMIT 1`,
    );

    // Refaz a distribuicao como a API faria com um alerta recem-gerado.
    await dataSource.query(
      'DELETE FROM alert_notifications WHERE alert_id = $1',
      [alert.id],
    );
    await insertAlertNotifications(dataSource.manager, alert.organizationId, [
      alert.id,
    ]);

    expect(
      await scalar(
        `SELECT count(*) AS value FROM notification_deliveries WHERE channel = 'email'`,
      ),
    ).toBe(0);
  }, 60000);

  it('nao deixa termo de plano com data de fim', async () => {
    expect(
      await scalar(
        'SELECT count(*) AS value FROM organization_plan_terms WHERE ends_at IS NOT NULL',
      ),
    ).toBe(0);
  }, 30000);

  it('usa a senha informada e recusa a de desenvolvimento', async () => {
    const login = new LoginUseCase(
      new AuthIdentityRepository(dataSource),
      new AuthTransactionRepository(dataSource),
      allowAllLimiter as never,
      new PasswordHasher(),
      new TokenService(),
      { getOrThrow: (key: string) => SETTINGS[key] } as never,
    );
    const master = {
      organizationCode: 'vitacare',
      email: DEMO_MASTERS[1].email,
    };

    await expect(
      login.execute({ ...master, password: PASSWORD }, { ip: '127.0.0.1' }),
    ).resolves.toMatchObject({ state: 'terms_acceptance_required' });
    await expect(
      login.execute(
        { ...master, password: DEMO_PASSWORD },
        { ip: '127.0.0.1' },
      ),
    ).rejects.toMatchObject({ code: 'AUTH_INVALID_CREDENTIALS' });
  }, 60000);
});
