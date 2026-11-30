# Banco de dados e migrations

Convencoes decididas em 2026-09-17, registradas no vault em
`14-decisoes-tecnicas/vitacare-decisao-convencoes-backend.md`.

O PostgreSQL e **externo**: `synchronize: false` e `migrationsRun: false` sao
intencionais e nao devem ser alterados. Toda mudanca de schema passa por
migration explicita.

## Processo

1. **Nome:** `<timestamp>-<VerboObjeto>.ts`, ex. `1758042000000-CreateOrganizationAndUser.ts`.
   Uma migration por fatia funcional do backlog, nao uma por tabela.
2. `npm run migration:generate` produz o **rascunho**. O arquivo e sempre lido e
   ajustado antes do commit: o TypeORM erra em `CHECK`, indice parcial,
   `ON DELETE` e FK composta.
3. **`down` sempre funcional**, validado com `npm run migration:revert` em base
   descartavel.
4. **Migration ja aplicada em ambiente compartilhado nunca e editada.** Correcao
   entra como migration nova.
5. Nenhuma migration roda em base real sem validacao previa em ambiente
   controlado. Execucao nao e declarada sem evidencia.

A CLI TypeORM em TypeScript pre-carrega `tsconfig-paths/register` para resolver
os imports `@/` das entidades. `tsconfig-paths` e dependencia de desenvolvimento;
a migration de producao usa o build em `dist/`. Validar `migration:show`,
`migration:run` e `migration:revert` somente em banco descartavel antes de
aplicar qualquer migration no ambiente alvo.

Na imagem, `docker-entrypoint.sh migrate` aplica e `docker-entrypoint.sh revert`
desfaz **uma** migration (a ultima), com conexao unica e sem timeout.
`scripts/ops/ci-homologation.sh`, rodado a mao antes de merge na `main` que
mexa em schema, exercita `revert` + `migrate` e o rollback da imagem anterior
sobre o schema novo (o CI nao roda mais esse ensaio). Em producao, revert nunca e
automatico: backup antes (`scripts/ops/backup.sh`) e o plano de
[docs/deploy-vps.md](../../docs/deploy-vps.md#migrations-e-rollback).

```bash
npm run migration:create -- src/database/migrations/CreateAlgo
npm run migration:generate -- src/database/migrations/CreateAlgo
npm run migration:show
npm run migration:run
npm run migration:revert
```

## Nomenclatura

`SnakeNamingStrategy` (em `snakeNaming.strategy.ts`) mantem o codigo em
`camelCase` e o banco em `snake_case`, sem repetir `name:` em cada `@Column`.
Escrita a mao para nao adicionar dependencia. `organizationId` vira
`organization_id` automaticamente.

## Tipos fisicos

Fecha as pendencias P13 e P14. **Nao copiar os tipos do MER para o PostgreSQL.**

| Uso                  | Tipo                                                                       | Motivo                                                                                   |
| -------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Chave primaria       | `uuid` com `gen_random_uuid()`                                             | Nao revela volume entre tenants. Nativo no PostgreSQL 13+.                               |
| Data e hora          | `timestamptz`                                                              | Substitui `DATETIME` e os `INT` de timestamp do MER.                                     |
| Data sem hora        | `date`                                                                     | Nascimento, vigencia.                                                                    |
| Dinheiro             | `numeric(12,2)`                                                            | `INT` do MER perde centavos.                                                             |
| Dose e valor clinico | `numeric(10,3)` + coluna de unidade                                        | `INT` do MER nao representa 2,5 mg.                                                      |
| Status e opcoes      | `varchar` + `CHECK`                                                        | Aceita valor novo sem `ALTER TYPE` travando a tabela. Substitui os `ENUM` vazios do MER. |
| E-mail               | `citext` + indice unico                                                    | Resolve case-insensitive no banco.                                                       |
| Texto livre          | `text`                                                                     | `VARCHAR` sem tamanho do MER nao tem vantagem no PostgreSQL.                             |
| Autoria e datas      | `created_at`/`updated_at` `timestamptz` + `created_by`/`updated_by` `uuid` | Autoria vem da sessao, nunca do corpo da requisicao.                                     |
| Exclusao logica      | `deleted_at timestamptz` nulo em toda tabela                               | Convencao de Mateus em 2026-09-18; substitui `deactivated_at`.                           |

`citext` exige `CREATE EXTENSION IF NOT EXISTS citext` na primeira migration que
o usar, e o `down` dessa migration **nao** remove a extensao.
`gen_random_uuid()` e nativo a partir do PostgreSQL 13 e dispensa `pgcrypto`.
`deleted_at` e coluna comum nas entidades (`deletedAt`), sem filtro automatico
do TypeORM. Organizacoes e usuarios vinculam a coluna ao status `inactive`
por `CHECK`; os demais dominios definirao suas regras de exclusao e leitura
quando forem implementados. Preservar historico e autorizacao continua sendo
responsabilidade dos casos de uso e repositorios.

## Isolamento entre organizacoes no schema

Fecha a pendencia P16. Alem do `TenantScopedRepository` na aplicacao, o banco
impede referencia cruzada:

- Tabela pai recebe `UNIQUE (id, organization_id)` alem da PK.
- Tabela filha carrega `organization_id` e usa **FK composta**:
  `(patient_id, organization_id) -> patients (id, organization_id)`.

Assim um registro da organizacao A referenciando paciente da organizacao B e
rejeitado pelo banco, nao pela aplicacao. O `organization_id` redundante nas
filhas e o custo aceito por essa garantia.

## Primeira migration de identidade e auditoria

`migrations/1789674300000-CreateInitialIdentitySchema.ts` cria `usage_plans`,
`organizations`, `access_profiles`, `permissions`, `profile_permissions`,
`users` e `audit_events`. O mapeamento TypeORM fica em
`src/modules/{Plan,Organization,Access,User,Audit}/entities/`. Nao ha endpoints
nem dados iniciais de planos, perfis ou permissoes nesta fatia.

As FKs compostas de usuario/perfil, perfil/permissao e auditoria/ator impedem
referencias a outra organizacao no PostgreSQL. `permissions` e catalogo global;
as concessoes pertencem ao perfil de uma organizacao. Os testes em
`tests/database/initialSchema.e2e-spec.ts` usam PostgreSQL **descartavel** e exigem
`VITACARE_TEST_DATABASE_URL` apontando para `vitacare_schema_test` em
`localhost`/`127.0.0.1`, sem tabela `organizations` preexistente.

## Seed de desenvolvimento

`seeds/devSeed.ts` cria planos, organizacoes, perfis e usuarios de
desenvolvimento, e roda por `npm run seed:dev`. E idempotente: consulta pela
chave natural antes de inserir, porque `usage_plans` nao tem restricao de
unicidade que sirva de chave — um `ON CONFLICT` la nunca conflitaria e o seed
duplicaria os planos. Evidencia em `tests/database/devSeed.e2e-spec.ts`, que
roda o seed duas vezes em PostgreSQL descartavel e confere contagens, login de
cada conta e isolamento entre as duas organizacoes.

Seed nao e migration: ele **nao** altera schema e nao entra no historico de
migrations. Nenhum dado de desenvolvimento deve chegar a homologacao ou
producao.

## Seed de demonstracao

`seeds/demo/` (2026-11-30) popula um banco migrado com uso ficticio, para
testar telas, relatorios, painel e jobs com volume. Roda por `npm run seed:demo`
ou, na imagem, `node dist/cli/seed-demo.js`; `--no-attachments` pula os
arquivos. Mesmas guardas do seed de desenvolvimento: so `NODE_ENV`
`development`/`test`, senha unica `12345678`.

**Producao (decisao de Mateus em 2026-11-30):** so com `--allow-production` e
`DEMO_SEED_PASSWORD` (8 a 128 caracteres, diferente de `12345678`). Nesse modo
todo usuario ficticio, inclusive o pendente, fica com o e-mail desligado nas
preferencias (os enderecos `.test` nao existem e o SMTP de producao esta
ligado), nao ha entrega de e-mail historica e nenhum termo de plano tem data de
fim (o aviso de vencimento iria por e-mail). As organizacoes sao gravadas e
liberadas uma por vez: o pico fica em ~200 MB, para caber ao lado da API nos
512 MiB do container. Roteiro em `docs/deploy-vps.md` (secao 9a).

- **Plataforma:** reaproveita a organizacao `vitacare` (ou a cria) e garante os
  tres masters do time (`DEMO_MASTERS` em `demoCatalog.ts`, com os e-mails
  reais pedidos por Mateus). Master ja existente nao e alterado. Os masters
  nao tem o termo aceito: aceitam no primeiro login.
- **Seis organizacoes** (`demoCatalog.ts`): Santa Clara Geriatria (Ribeirao
  Preto, Enterprise, cuidadora desligada com pacientes repassados, convite por
  link pendente e familiar com senha provisoria valida, rascunho de formulario),
  Bem Viver Home Care (Franca, Basic que virou Enterprise por solicitacao
  aprovada, formulario desativado), Hospital Sao Lucas - Atencao Domiciliar
  (Araraquara, Enterprise com limites expandidos para 80/1.500, troca de
  responsavel, regra inativa), Consultorio Dra. Helena Prado (Sao Carlos, Basic,
  so diabeticos, solicitacao recusada), Residencial Recanto dos Ipes (Barretos,
  ILPI no limite de 10 usuarios, termo que vence em 5 dias e solicitacao
  pendente) e Cuidar Mais (Bebedouro, organizacao inativa com pacientes
  inativados antes).
- **Uso simulado de 90 dias** (`demoSeed.ts`, `demoClinical.ts`): pacientes com
  condicoes cronicas coerentes, medicoes com ruido, tendencia e episodios
  (febre, descompensacao cardiaca, exacerbacao de DPOC), registros anulados e
  refeitos, anexos PNG/PDF sinteticos, medicamentos com agenda (tratamentos
  curtos encerrados, lembretes ligados depois por edicao), regras gerais e
  individuais, alertas das tres origens, resolucoes, notificacoes com leitura,
  preferencias, acessos, exportacoes e o aceite do termo vigente.
- **Coerencia com a aplicacao:** os alertas por leitura seguem a consulta
  `MATCHES` do `AlertRepository`; ausencia e lembrete usam as mesmas funcoes da
  automacao (`absenceDueDates`, `reminderOccurrences`, mensagens); respostas
  saem na forma de `parseFieldAnswer`; destinatarios seguem a regra de
  `insertAlertNotifications` no instante de cada alerta. Os cursores dos jobs
  (`alerts_evaluated_at`, `checked_through`, `next_due_at`,
  `dispatched_through`) ficam no instante do seed, entao a API nao gera
  atrasados ao subir. Datas sao relativas a execucao, com semente fixa.
- **Uma transacao:** ou entra tudo, ou nada (os arquivos ja gravados sao
  apagados na falha). Rodar de novo encerra sem recriar quando as organizacoes
  ja existem; so cria master ausente. Para recomecar, recrie o banco e aplique
  as migrations: a trilha de auditoria e imutavel e nao se apaga.
- **Anexos:** os arquivos vao para `STORAGE_PATH`, que precisa ser o mesmo
  diretorio que a API le. Com a API no Docker, rode o seed dentro do container
  (`docker compose exec api node dist/cli/seed-demo.js`); do host, rode com
  `--no-attachments` para nao deixar anexo sem arquivo.

Evidencia em `tests/database/demoSeed.e2e-spec.ts` (PostgreSQL descartavel:
contagens, segunda execucao sem duplicar, alertas iguais a `MATCHES`, jobs reais
de ausencia e lembrete sem atraso, limites de plano, vinculos e autoria,
arquivos dos anexos e login), `tests/database/demoSeedProduction.e2e-spec.ts`
(modo producao: e-mail desligado inclusive para alerta novo, nenhum plano
vencendo, senha informada aceita e a de desenvolvimento recusada) e
`tests/database/demoSeedData.spec.ts` (respostas geradas = `parseFieldAnswer`,
CPFs validos).

## Migration de autenticacao

`migrations/1790000000000-CreateAuthSchema.ts` acrescenta `organizations.code`
(unico, com CHECK de formato), `users.must_change_password` e
`users.password_changed_at`, e cria `auth_sessions` e `password_reset_tokens`.
As duas tabelas novas guardam apenas o SHA-256 do token, em coluna `char(64)`
unica e marcada `select: false` na entidade, e seguem a convencao de
`deleted_at timestamptz` anulavel. As FKs compostas `(user_id,
organization_id)` impedem sessao ou token apontando para usuario de outra
organizacao. Mapeamento em `src/modules/Auth/entities/`.

Validacao executada em PostgreSQL descartavel: `migration:show`,
`migration:run`, `migration:revert` e `migration:run` novamente, mais
`tests/modules/Auth/authSchema.e2e-spec.ts`, que roda as duas migrations, exercita
isolamento entre organizacoes, inatividade e revogacao de sessao e reverte
tudo no final. Em 2026-09-22 o banco configurado em `.env` (PostgreSQL local em
`127.0.0.1:5432`, base `vitacare`) foi conferido: as duas migrations constam
como aplicadas (a inicial em 2026-09-17, a de autenticacao em 2026-09-21) e o
comparador de schema do TypeORM nao aponta nenhuma divergencia estrutural
frente as nove entidades. **Nenhuma migration foi aplicada em ambiente de
producao ou em base com dado real.**

```bash
VITACARE_TEST_DATABASE_URL="postgresql://<usuario>:<senha>@127.0.0.1:<porta>/vitacare_schema_test" \
  npm run test:e2e -- --runInBand tests/modules/Auth/authSchema.e2e-spec.ts
```

## Organizacao de plataforma

`migrations/1790100000000-AddOrganizationKind.ts` (tarefa 3, 2026-09-22)
acrescenta `organizations.kind varchar(16) NOT NULL DEFAULT 'tenant'`, com CHECK
`tenant`/`platform`, e torna `usage_plan_id` anulavel. Tres travas mantem a
organizacao de plataforma dos administradores master: `(kind = 'platform') =
(usage_plan_id IS NULL)` (cliente sempre com plano, plataforma nunca),
`kind = 'tenant' OR status = 'active'` (a plataforma nao e inativada) e o indice
unico parcial `organizations_single_platform_unique`, que admite uma so
plataforma. O `down` recusa reverter enquanto existir a plataforma, que nao
cabe no schema anterior, em vez de falhar no meio. A plataforma e o primeiro
master nascem de `npm run seed:platform` (`seeds/platformSeed.ts`; na imagem,
`node dist/cli/seed-platform.js`), que roda uma vez por banco. Evidencia em
`tests/modules/Organization/organizationSchema.e2e-spec.ts`. **Nao aplicada no
banco local de `.env` nem em producao.**

## Prazo da senha temporaria

`migrations/1790200000000-AddTemporaryPasswordExpiry.ts` (BE-03, 2026-10-29)
acrescenta `users.temporary_password_expires_at timestamptz` anulavel e a
constraint `users_temporary_password_expiry_check`: o prazo so existe enquanto
`must_change_password` e verdadeiro. A redefinicao administrativa grava o prazo
de 24 horas; toda troca definitiva de senha o limpa. `NULL` significa sem
prazo, o que preserva contas criadas com troca obrigatoria fora desse fluxo.
Validada em PostgreSQL 16 descartavel com `migration:run`, `migration:show`,
`migration:revert` e `migration:run` pela CLI e pelo entrypoint da imagem
(`RUN_MIGRATIONS=true`, arquivos de `dist/`). **Nao aplicada no banco local de
`.env` nem em producao.**

## Perfis fixos e matriz

Toda organizacao cliente tem os quatro perfis fixos `admin`, `professional`,
`caregiver` e `family`, com as concessoes da matriz do BE-05 (RF005/RF016,
2026-10-30), definida em `src/modules/Access/access.permissions.ts`
(`TENANT_PROFILES`, 33 codigos de tenant). Organizacao nova recebe os perfis
pelo `provisionTenantProfiles` no cadastro; o seed de desenvolvimento usa o
mesmo provisionamento. A organizacao de plataforma continua so com
`platform_admin` e as 7 concessoes do `platformSeed`.

`migrations/1790300000000-SyncTenantAccessProfiles.ts` alinha as organizacoes
que ja existem no banco, com a mesma semantica do provisionamento: garante os 33
codigos no catalogo `permissions` com rotulo padronizado e `deleted_at` limpo;
para toda organizacao `kind = 'tenant'` cria ou padroniza (nome, descricao,
`deleted_at` limpo) os quatro perfis; cria ou reativa as concessoes da matriz e
marca `deleted_at = now()` nas concessoes vivas desses perfis que estao fora
dela, sem apaga-las. Nao toca a plataforma nem perfil de tenant com codigo fora
dos quatro. A matriz entra como dado literal da data, sem importar codigo da
aplicacao: mudanca futura na matriz exige migration nova.

O `down` e de melhor esforco, porque o estado anterior variava entre ambientes:
apaga as concessoes e os codigos de catalogo dos 30 codigos novos e mantem os
tres antigos (`organization:read`, `organization:update`,
`users:reset_password`), que continuam concedidos ao `admin`. Nao remove perfis
nem restaura textos ou concessoes revogadas; em banco vazio, os tres codigos
antigos ficam no catalogo apos o `down`.

Evidencia em `tests/modules/Access/accessSchema.e2e-spec.ts` (bloco
`migration SyncTenantAccessProfiles`), que monta o estado anterior com as quatro
migrations antigas e roda so a nova. Validada em 2026-10-30 **somente em
PostgreSQL descartavel** (`vitacare_schema_test`) com `migration:show`,
`migration:run`, `migration:revert` e `migration:run` pela CLI e com
`migration:run:prod` a partir de `dist/`. **Nao aplicada no banco local de
`.env` nem em producao.**

## Usuario pendente (convite)

`migrations/1790400000000-AddUserPendingCheck.ts` (BE-06, 2026-11-03) cria a
constraint `users_pending_check`: `status = 'pending'` exige
`must_change_password` e `temporary_password_expires_at` preenchido. `pending`
e o convidado cadastrado por `POST /api/v1/users` que ainda nao concluiu o
primeiro acesso; assim o login nunca lhe entrega sessao normal e todo convite
tem prazo (24 h). O primeiro acesso grava `status = 'active'`. Nenhum fluxo
anterior gravava `pending`, entao a constraint nasce valida em bancos
existentes. O `down` so remove a constraint.

O limite de usuarios do plano (`usage_plans.user_limit`) passa a ser aplicado
no cadastro e na reativacao de usuarios: contam `pending` e `active`, o
primeiro administrador incluido; inativos nao contam. A contagem roda sob a
trava `FOR NO KEY UPDATE` da organizacao, que serializa as escritas de usuario
do tenant. Validada em 2026-11-03 **somente em PostgreSQL descartavel**
(`vitacare_schema_test`) com `migration:show`, `migration:run`,
`migration:revert` e `migration:run` pela CLI e pelo entrypoint da imagem
`runtime` (`RUN_MIGRATIONS=true`). Evidencia em
`tests/modules/User/userSchema.e2e-spec.ts` e
`tests/modules/User/userManagement.e2e-spec.ts`. **Nao aplicada no banco local
de `.env` nem em producao.**

## Pacientes e vinculo do responsavel

`migrations/1790700000000-CreatePatients.ts` (BE-09, 2026-11-04) cria
`patients` (MER `pacientes` + Figura 35, por decisao de Mateus) e
`user_patients` (MER `usuarios_pacientes`). Em `patients`, so `name` e
`birth_date` (`date`) sao obrigatorios; `cpf` e opcional, com 11 digitos e
indice unico parcial `patients_org_cpf_unique (organization_id, cpf) WHERE cpf
IS NOT NULL`, que tambem vale para pacientes inativos. `status` e so cadastral
(`active`/`inactive`) e a inativacao e a exclusao logica: `deleted_at` e
preenchido junto, e `patients_deactivation_check` recusa um sem o outro;
endereco (com `address_complement`), condicoes (`secondary_conditions text[]`) e plano de saude
(`health_plan`, texto livre, sem relacao com `usage_plans`) sao anulaveis.

`user_patients` guarda o profissional responsavel (`role =
'responsible_professional'`, unico papel ate o BE-10; `link_type` e `note`
ficam nulos). As FKs compostas `(user_id, organization_id)` e `(patient_id,
organization_id)` recusam vinculo entre organizacoes, e o indice unico parcial
`user_patients_single_responsible_unique` admite um so responsavel vigente
(`deleted_at IS NULL`) por paciente; trocar o responsavel encerra o vinculo
anterior. A migration tambem troca o rotulo de `patients:deactivate` para
"Inativar e reativar pacientes"; o `down` restaura o rotulo e remove as duas
tabelas. O limite de pacientes do plano conta `status = 'active'`
(`PLAN_SEAT_COUNT.patients`) sob a mesma trava da organizacao.

Validada em 2026-11-04 **somente em PostgreSQL 17 descartavel** com
`migration:show`, `migration:run`, `migration:revert` e `migration:run` pela
CLI e pelo entrypoint da imagem (`RUN_MIGRATIONS=true`). Evidencia em
`tests/modules/Patient/patientSchema.e2e-spec.ts` e
`tests/modules/Patient/patientManagement.e2e-spec.ts`. **Nao aplicada no banco
local de `.env` nem em producao.**

`organizations.usage_plan_id` e obrigatorio nas organizacoes clientes (anulavel
so na de plataforma, desde `1790100000000`) e referencia `usage_plans.id` com
`ON DELETE RESTRICT`. A tabela de planos oferece somente a estrutura fisica do
catalogo; o limite de usuarios e aplicado desde o BE-06 e o de pacientes
desde o BE-09.
`users.cpf` e obrigatorio, armazena 11 digitos e e unico por organizacao;
o banco verifica o formato, e os digitos verificadores sao validados nos DTOs
(`@IsCpf`, `src/common/validation/cpf.ts`). E-mail de usuario
tambem e unico por organizacao. `organizations.legal_name` e a razao social
opcional. `organizations.document` continua opcional e tem unicidade global
apos converter letras para maiusculas e remover caracteres nao alfanumericos,
inclusive para linhas com `deleted_at` preenchido. Essas escolhas foram
confirmadas por Mateus em 2026-09-18. A descoberta do tenant no login (codigo
da organizacao) veio na tarefa 2 e a validacao completa do CPF nos cadastros;
os formularios (P17) foram modelados no BE-11, em
`1790900000000-CreateFollowUpForms`. Ver
`09-sistemas/vitacare/dados/vitacare-comparacao-der-mer.md` e
`vitacare-integridade-dados.md` no vault.

**Auditoria:** `before_values` e `after_values` aceitam apenas objetos JSON;
isso nao mascara dados automaticamente. O caso de uso de gravacao deve usar
lista de campos permitidos e excluir senhas, tokens e dados clinicos
desnecessarios antes de inserir o evento. A gravacao passa sempre por
`insertAuditEvent` (`src/modules/Audit/repositories/auditEvent.repository.ts`),
e a consulta e a exportacao vieram no BE-23 (`1791700000000-AuditEventQuery`,
que torna a tabela imutavel por trigger).
