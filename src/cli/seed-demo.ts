import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';

import databaseConfig from '@/config/database.config';
import { DEMO_MASTERS } from '@/database/seeds/demo/demoCatalog';
import {
  DEMO_ORGANIZATION_CODES,
  DEMO_PASSWORD,
  type DemoAccount,
  runDemoSeed,
} from '@/database/seeds/demo/demoSeed';
import { buildDataSourceOptions } from '@/database/typeorm.options';
import { PasswordHasher } from '@/modules/Auth/security/passwordHasher';

const USAGE = `Uso:
  npm run seed:demo [-- --no-attachments]
  node dist/cli/seed-demo.js [--no-attachments]   (dentro do container)

Popula o banco com organizacoes, usuarios, pacientes e ~90 dias de uso
ficticio, alem dos administradores master. Rode onde a API le os anexos
(STORAGE_PATH): com a API no Docker, rode dentro do container; sem isso, use
--no-attachments para nao deixar anexo sem arquivo.`;

const required = (name: string, value: string | undefined): string => {
  if (!value) {
    throw new Error(`Variavel de ambiente obrigatoria ausente: ${name}`);
  }

  return value;
};

/**
 * Senha conhecida e contas de pessoas reais do time (os masters): fora de
 * desenvolvimento isso e incidente, como no `seed:dev`.
 */
const assertDevelopment = (): void => {
  const environment = process.env.NODE_ENV ?? 'development';

  if (environment !== 'development' && environment !== 'test') {
    throw new Error(
      `Seed de demonstracao bloqueado em NODE_ENV=${environment}. ` +
        'Ele cria contas com senha conhecida e nao deve existir fora do ambiente local.',
    );
  }
};

const parseArguments = (argv: string[]): { attachments: boolean } => {
  for (const argument of argv) {
    if (argument !== '--no-attachments') {
      throw new Error(`Argumento nao reconhecido: ${argument}.\n\n${USAGE}`);
    }
  }

  return { attachments: !argv.includes('--no-attachments') };
};

/** Uma conta por perfil e organizacao, para nao listar ~170 usuarios. */
const sampleAccounts = (accounts: DemoAccount[]): DemoAccount[] => {
  const seen = new Set<string>();

  return accounts.filter((account) => {
    const key = `${account.organizationCode}:${account.profile}:${account.status}`;

    if (seen.has(key)) return false;
    seen.add(key);

    return true;
  });
};

const main = async (): Promise<void> => {
  loadEnv({ path: process.env.ENV_FILE ?? '.env', quiet: true });

  assertDevelopment();

  const { attachments } = parseArguments(process.argv.slice(2));
  const settings = databaseConfig();
  const storagePath = process.env.STORAGE_PATH ?? './storage';

  const dataSource = new DataSource(
    buildDataSourceOptions({
      ...settings,
      host: required('DB_HOST', settings.host),
      username: required('DB_USERNAME', settings.username),
      password: required('DB_PASSWORD', settings.password),
      database: required('DB_DATABASE', settings.database),
    }),
  );

  await dataSource.initialize();

  try {
    const result = await runDemoSeed(dataSource, new PasswordHasher(), {
      attachments,
      storagePath,
    });

    const lines = [
      result.applied
        ? 'Seed de demonstracao aplicado.'
        : `Organizacoes de demonstracao ja existiam (${DEMO_ORGANIZATION_CODES.join(', ')}); nada foi recriado.`,
      `masters criados agora: ${result.mastersCreated}`,
      '',
      'Administradores master (organizacao vitacare):',
      ...DEMO_MASTERS.map((master) => `  ${master.email}`),
    ];

    if (result.applied) {
      lines.push(
        '',
        'Linhas gravadas:',
        ...result.counts.map(
          ([table, count]) => `  ${table.padEnd(28)} ${count}`,
        ),
        `  arquivos de anexo            ${result.files}${attachments ? ` (em ${storagePath})` : ' (desligado)'}`,
        '',
        'Contas de exemplo (todas as contas usam a mesma senha):',
        ...sampleAccounts(result.accounts).map(
          (account) =>
            `  ${account.organizationCode.padEnd(30)} ${account.profile.padEnd(13)} ${account.status.padEnd(9)} ${account.email}`,
        ),
      );
    }

    lines.push(
      '',
      `senha de todas as contas criadas pelo seed: ${DEMO_PASSWORD}`,
      'Masters que ja existiam mantem a senha atual.',
      '',
    );

    process.stdout.write(lines.join('\n'));
  } finally {
    await dataSource.destroy();
  }
};

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : 'Falha inesperada no seed.';

  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
