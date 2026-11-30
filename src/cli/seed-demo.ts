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

  Producao (dentro do container app-vitacare, como usuario node):
  DEMO_SEED_PASSWORD='<senha forte>' node dist/cli/seed-demo.js --allow-production

Popula o banco com organizacoes, usuarios, pacientes e ~90 dias de uso
ficticio, alem dos administradores master. Rode onde a API le os anexos
(STORAGE_PATH): com a API no Docker, rode dentro do container; sem isso, use
--no-attachments para nao deixar anexo sem arquivo.

Em producao exige --allow-production e DEMO_SEED_PASSWORD (8 a 128
caracteres, diferente da senha de desenvolvimento). Nenhum usuario ficticio
recebe e-mail e nenhum plano vence.`;

const OPTIONS = ['--no-attachments', '--allow-production'];

const required = (name: string, value: string | undefined): string => {
  if (!value) {
    throw new Error(`Variavel de ambiente obrigatoria ausente: ${name}`);
  }

  return value;
};

interface SeedMode {
  attachments: boolean;
  production: boolean;
  password: string;
}

/**
 * Fora de desenvolvimento a senha conhecida seria incidente. Producao so com
 * pedido explicito (decisao de Mateus em 2026-11-30) e senha propria; nesse
 * modo o seed tambem desliga o e-mail dos usuarios ficticios.
 */
const resolveMode = (argv: string[]): SeedMode => {
  for (const argument of argv) {
    if (!OPTIONS.includes(argument)) {
      throw new Error(`Argumento nao reconhecido: ${argument}.\n\n${USAGE}`);
    }
  }

  const environment = process.env.NODE_ENV ?? 'development';
  const local = environment === 'development' || environment === 'test';
  const production = argv.includes('--allow-production');
  const password = process.env.DEMO_SEED_PASSWORD ?? '';

  if (!local && !production) {
    throw new Error(
      `Seed de demonstracao bloqueado em NODE_ENV=${environment}. ` +
        'Para popular este ambiente, use --allow-production com DEMO_SEED_PASSWORD.',
    );
  }

  if (
    production &&
    (password.length < 8 || password.length > 128 || password === DEMO_PASSWORD)
  ) {
    throw new Error(
      'DEMO_SEED_PASSWORD obrigatoria com --allow-production: 8 a 128 caracteres, diferente da senha de desenvolvimento.',
    );
  }

  return {
    attachments: !argv.includes('--no-attachments'),
    production,
    password: production ? password : password || DEMO_PASSWORD,
  };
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

  const { attachments, production, password } = resolveMode(
    process.argv.slice(2),
  );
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
      password,
      production,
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
      production
        ? 'senha de todas as contas criadas: a de DEMO_SEED_PASSWORD (nao exibida). E-mail desligado para os usuarios ficticios.'
        : `senha de todas as contas criadas pelo seed: ${password}`,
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
