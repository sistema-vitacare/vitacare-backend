# VitaCare Backend

Backend HTTP 100% API construido com Node.js 22, TypeScript e NestJS 11. Roda em
um unico container e consome instancias **externas** de PostgreSQL e Redis. Em
producao, o deploy e automatico pela `main` ([deploy na VPS](docs/deploy-vps.md)).

## Sumario

- [Requisitos](#requisitos)
- [Configuracao](#configuracao)
- [Executar com Docker](#executar-com-docker)
- [Deploy de producao](#deploy-de-producao)
- [Operacao: smoke, backup, restore e carga](#operacao-smoke-backup-restore-e-carga)
- [Desenvolvimento local](#desenvolvimento-local)
- [Rotas](#rotas)
- [Manual de integracao da API](#manual-de-integracao-da-api)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Banco de dados e migrations](#banco-de-dados-e-migrations)
- [Cache e filas](#cache-e-filas)
- [Observabilidade](#observabilidade)
- [Seguranca](#seguranca)
- [Testes](#testes)

## Requisitos

- Docker com Docker Compose; ou Node.js 22 para desenvolvimento local.
- Um PostgreSQL acessivel pela rede do container.
- Um Redis acessivel pela rede do container.

## Configuracao

```bash
cp .env.example .env
```

Edite `.env` com enderecos e credenciais reais. O arquivo nao e versionado.
Ative `DB_SSL` e/ou `REDIS_TLS` quando os servidores exigirem.

Todas as variaveis sao validadas no boot por Joi (`src/config/env.validation.ts`).
Faltando uma obrigatoria, a aplicacao falha imediatamente com a lista completa
de erros em vez de subir com configuracao incompleta.

> **Variaveis lidas pelo Compose, nao pela aplicacao:** `HOST_PORT` e
> `DOCKER_NETWORK`. O Compose nao interpola valores vindos de `env_file`, entao
> elas precisam estar no `./.env` do projeto ou no shell.

## Executar com Docker

O container precisa enxergar o PostgreSQL e o Redis. Crie a rede uma vez (ou
aponte `DOCKER_NETWORK` para a rede onde esses servicos ja vivem):

```bash
docker network create vitacare-net
docker compose up --build -d
docker compose logs -f api
```

O Compose cria somente o container `vitacare-backend` e o volume
`vitacare-storage-dev` (anexos privados, montado em `/app/storage`). PostgreSQL
e Redis nao sao criados localmente, pois sao dependencias externas.

A porta interna do container e fixa em `3000`; publique outra no host com
`HOST_PORT`. Para usar outro arquivo de ambiente:

```bash
VITACARE_ENV_FILE=.env.production HOST_PORT=8080 docker compose up -d
```

## Deploy de producao

Merge na `main` → GitHub Actions em tres jobs: `testes` (checagens do compose
de producao, lint, build e unitarios, sem banco nem Redis) → `imagem` (build e
push no GHCR, `:latest` e `:sha-<commit>`) → `deploy` (webhook do Portainer e
espera `GET /api/v1` mostrar o commit em `data.version` e `/health/ready`
responder `200`). A stack `vitacare` tem **um container**, `app-vitacare`, na
porta `1050` (presa em `127.0.0.1`), publicado em
`https://api.vitacare.bizys.com.br` pelo Nginx Proxy Manager; o entrypoint
aplica as migrations pendentes (`RUN_MIGRATIONS=true`) e sobe a API. Estado da
operacao na VPS (dominio, SMTP, push, monitores, backup):
`docs/ops/ops-01-dominio-https-smtp.md`.

O CI e simples e leve de proposito (decisao de Mateus em 2026-11-10): os e2e
(`npm run test:e2e` com PostgreSQL e Redis descartaveis) e a homologacao
completa da imagem (`scripts/ops/ci-homologation.sh`: deploy do zero, smoke,
backup/restore, revert e rollback) rodam **a mao**, antes de um merge na `main`
que mexa em schema, backup ou infraestrutura.

PostgreSQL e Redis sao os da stack `infra` da VPS, alcancados pela rede
docker. Passo a passo, pool, memoria, timeouts e rollback:
[docs/deploy-vps.md](docs/deploy-vps.md). Variaveis da stack:
`.env.production.example`.

## Operacao: smoke, backup, restore e carga

Scripts sem dependencia nova em `scripts/ops/` (BE-25); procedimento completo,
metas e checklist em [docs/deploy-vps.md](docs/deploy-vps.md):

| Script | Uso |
| --- | --- |
| `smoke.mjs` | `--mode read` (seguro em producao), `full` (so homologacao, `--allow-writes`), `verify` (apos restore/rollback) |
| `backup.sh` / `restore.sh` | backup diario de banco **e** anexos juntos; restauracao conferida por `SHA256SUMS` |
| `ci-homologation.sh` | homologacao efemera da imagem, rodada a mao com Docker antes de merge que mexa em schema, backup ou infraestrutura |
| `load.mjs` | medicao do RNF008 contra homologacao (p95 500 ms / 1 s / 5 s) |

Na imagem: `docker-entrypoint.sh revert` desfaz a ultima migration e
`node dist/cli/storage-orphans.js [--delete]` lista ou apaga arquivos orfaos do
volume.

## Desenvolvimento local

```bash
npm install
npm run start:dev
```

Comandos de qualidade:

```bash
npm run build
npm run lint
npm run format
npm test          # unitarios
npm run test:e2e  # pipeline HTTP, sem dependencias externas
```

> Use Node.js 22, como declarado em `engines` e no `.nvmrc`. Em Node 20 o
> binario nativo do `argon2` derruba o processo de teste com *segmentation
> fault*, sem mensagem de erro util.

## Rotas

| Rota | Descricao |
| --- | --- |
| `GET /api/v1` | Identificacao do servico. |
| `GET /api/docs` | Swagger UI (desative com `SWAGGER_ENABLED=false`). |
| `GET /api/docs-json` | Contrato OpenAPI para o frontend. |
| `GET /health/live` | Liveness: o processo responde. Nao toca em dependencias. |
| `GET /health/ready` | Readiness: PostgreSQL e Redis respondem. `503` se algum falhar. |
| `POST /api/v1/auth/login` | Login por código da organização, e-mail e senha. |
| `POST /api/v1/auth/password-recovery/request` | Solicitação genérica de recuperação por e-mail. |

O prefixo (`API_PREFIX`) e a versao (`API_VERSION`) sao configuraveis. As rotas
de health ficam fora do prefixo e do versionamento, de proposito: sao consumidas
por orquestradores, nao pelo frontend, e por isso tambem escapam do rate limit.

Todo erro sai no mesmo formato:

```json
{
  "error": { "code": "AUTH_UNAUTHENTICATED", "message": "Autenticação necessária.", "detail": null, "fields": null },
  "meta": { "requestId": "exemplo", "timestamp": "2026-09-22T13:05:07.047Z", "path": "/api/v1/auth/logout", "method": "POST", "status": 401 }
}
```

Excecoes nao tratadas viram `500` generico: a causa vai para o log com stack
trace, nunca para a resposta HTTP.

## Autenticação e SMTP

O login recebe `organizationCode`, `email` e `password`; a sessão Bearer é opaca e stateful. Senhas temporárias exigem troca no primeiro acesso.

> **SMTP ligado em produção desde 2026-11-16 (OPS-01).** O envio sai pela Hostinger, de `no-reply@vitacare.bizys.com.br`. Os quatro e-mails (recuperação de senha, alerta, aviso de plano e convite) saem em HTML desde 2026-11-17 (MAIL-01). A recuperação por link funciona, e a [redefinição administrativa](docs/api/endpoints/auth-redefinir-senha-usuario.md) continua disponível para quem não tem acesso ao e-mail. A decisão de 2026-09-22, que deixava o projeto sem SMTP, foi revista na OPS-01.

`SMTP_ENABLED=false` (padrão fora da produção) permite iniciar a API sem SMTP. Nesse modo:

- as solicitações de recuperação respondem de forma genérica, sem criar token entregável;
- o convite de usuário é a senha provisória;
- os e-mails de alerta e de aviso de plano ficam `skipped`.

Com SMTP habilitado, configure `SMTP_HOST`, `SMTP_FROM`, `PASSWORD_RESET_URL` e `INVITATION_ACCEPT_URL`. Os demais valores SMTP são opcionais conforme o provedor.

Com o SMTP ligado, o convite padrão passa a ser o link por e-mail. **Enquanto o frontend não tiver a página `/aceitar-convite`, cadastre usuários com `"channel": "temporary_password"`**, como explica `docs/deploy-vps.md`. Veja o manual de autenticação em `docs/api/`.

## Organizacao de plataforma e administrador master

O banco nao nasce com organizacao nem administrador. O primeiro usuario e o
**administrador master**, que pertence a organizacao de plataforma (unica, sem
plano e sempre ativa) e cadastra, consulta, edita, inativa e reativa as
organizacoes clientes pela API (`/api/v1/organizations`). Com as migrations
aplicadas, crie a plataforma e o master com:

```bash
npm run seed:platform -- \
  --organization-code vitacare \
  --trade-name "VitaCare" \
  --admin-name "Nome do administrador master" \
  --admin-email master@example.test \
  --admin-cpf 00000000000
```

O comando **nao aceita senha por argumento**: a senha provisoria e sorteada,
gravada apenas como hash e exibida uma unica vez no terminal. O master entra com
o codigo informado e e obrigado a trocar a senha no primeiro acesso. O comando
roda uma vez por banco; a segunda execucao falha com
`ORGANIZATION_PLATFORM_ALREADY_EXISTS`, sem emitir nova senha. Em imagem
compilada use `npm run seed:platform:prod`.

A organizacao cliente e o seu primeiro administrador sao criados pelo master em
`POST /api/v1/organizations`, que devolve a senha provisoria desse
administrador uma unica vez.

## Seed de desenvolvimento

Com as migrations aplicadas, `npm run seed:dev` cria uma base minima para
exercitar a API: dois planos, a organizacao de plataforma `vitacare` com o
administrador master `master@vitacare.test`, **duas organizacoes** clientes
(`clinica-vida` e `casa-bem-estar`), os quatro perfis em cada uma e tres
usuarios ativos nelas. Duas
organizacoes de proposito: e assim que se testa isolamento entre tenants.

```bash
npm run seed:dev
```

O comando e **idempotente** — rodar de novo nao duplica nada — e recusa
qualquer `NODE_ENV` diferente de `development`/`test`, porque grava contas com
senha conhecida. Os usuarios nascem `active` e sem troca obrigatoria, entao o
login ja devolve sessao normal.

> As contas do seed usam e-mails reais do time e a senha `12345678`. E dado de
> desenvolvimento local: nao replicar em homologacao nem em producao, e nao
> tratar os planos como catalogo comercial (P05/P06) nem as permissoes
> concedidas aos perfis `admin` e `platform_admin` como matriz de acesso
> aprovada (RF005/RF016).

## Seed de demonstracao

Para testar telas, relatorios e jobs com volume, `npm run seed:demo` popula um
banco ja migrado com **seis organizacoes ficticias** do interior paulista e
cerca de **90 dias de uso simulado**: pacientes com condicoes e medicoes
coerentes, familiares, formularios versionados, registros, anexos,
medicamentos com agenda, alertas das tres origens (leitura, ausencia e
lembrete) com resolucoes, notificacoes, termo aceito e trilha de auditoria. Os tres
administradores master do time (Enzo, Mateus e Miguel; e-mails reais so em
`src/database/seeds/demo/demoCatalog.ts`) entram na organizacao `vitacare`.

```bash
npm run seed:demo                       # API rodando no host
docker compose exec api node dist/cli/seed-demo.js   # API no Docker (anexos no volume)
npm run seed:demo -- --no-attachments   # sem gravar arquivos de anexo
```

Senha de todas as contas criadas: `12345678`. Mesmas guardas do `seed:dev`
(so `development`/`test`, idempotente). Em producao so roda com
`--allow-production` e senha propria em `DEMO_SEED_PASSWORD`, sem e-mail para
os usuarios ficticios: roteiro em
[docs/deploy-vps.md](docs/deploy-vps.md#9a-base-de-demonstração-opcional-decisão-de-mateus-em-2026-11-30). Detalhes, organizacoes e cenarios em
[src/database/README.md](src/database/README.md#seed-de-demonstracao).

## Manual de integracao da API

O [manual Markdown](docs/api/README.md) lista as rotas realmente disponiveis,
com request, propriedades de resposta, erros e exemplos. Cada novo endpoint
deve ter uma nota propria em `docs/api/endpoints/` conforme o
[padrao de documentacao](docs/api/padrao-endpoint.md), alem do contrato Swagger.
Alteracoes de regra, fluxo, dados ou contrato devem ser registradas no vault
VitaCare e refletidas no manual na mesma tarefa, como definido em `AGENTS.md`
e `CLAUDE.md`.

## Estrutura do projeto

```
src/
├── common/                  # transversal a todos os modulos
│   ├── dto/                 # PaginationQueryDto, envelope paginado
│   └── filters/             # AllExceptionsFilter (formato unico de erro)
├── config/                  # configuracao tipada + validacao de ambiente
├── database/
│   ├── typeorm.options.ts   # opcoes compartilhadas pelo modulo e pela CLI
│   ├── data-source.ts       # DataSource usado so pela CLI de migrations
│   ├── database.module.ts
│   └── migrations/
├── health/                  # liveness/readiness via Terminus
│   └── indicators/          # indicador de Redis (o Terminus nao traz um)
├── modules/                 # modulos de dominio (ver modules/README.md)
├── queue/                   # BullMQ compartilhado
├── redis/                   # cliente ioredis + RedisService (cache)
├── storage/                 # arquivos privados no volume (STORAGE_PATH)
├── cli/                     # entrypoints de operacao (seeds)
├── app.setup.ts             # pipeline HTTP, reusado pelos testes e2e
└── main.ts                  # bootstrap

tests/                       # todo teste do repositorio, por area de src/
├── jest-e2e.json            # config da camada e2e
├── app/                     # pipeline HTTP transversal
├── common/                  # envelope, erros, contexto, validacao
├── database/                # nomes de colunas e schema em PostgreSQL
├── health/ e redis/         # infraestrutura
└── modules/Auth/            # unitarios e e2e do dominio
```

Nenhum `*.spec.ts` fica dentro de `src/`: os testes espelham as areas de `src/`
em `tests/`, com arquivos planos dentro de cada pasta. O sufixo separa as
camadas — `*.e2e-spec.ts` roda por `npm run test:e2e`, o resto por `npm test`.

Imports entre pastas usam o alias `@/`, resolvido em build e em testes:

```ts
import { PaginationQueryDto } from '@/common';
```

Convencoes para novos modulos de dominio: veja
[`src/modules/README.md`](src/modules/README.md).

## Banco de dados e migrations

O TypeORM roda com `synchronize: false` e `migrationsRun: false`: o banco e
externo e nunca e alterado automaticamente. Toda mudanca de schema e uma
migration explicita.

```bash
# a partir das entidades (compara com o banco)
npm run migration:generate -- src/database/migrations/CriaPacientes

# migration vazia, escrita a mao
npm run migration:create src/database/migrations/CorrigeIndice

npm run migration:show
npm run migration:run
npm run migration:revert
```

Os comandos acima usam `ENV_FILE` (padrao `.env`) para achar o banco:

```bash
ENV_FILE=.env.homolog npm run migration:run
```

Contra o codigo ja compilado (container de desenvolvimento):

```bash
docker compose run --rm api npm run migration:run:prod
```

Em producao, o entrypoint do container faz isso a cada deploy, antes de subir
a API (`RUN_MIGRATIONS=false` desliga; fora da stack de producao vem desligado).

Entidades sao descobertas pelo glob `*.entity.ts` e registradas no modulo do
dominio com `TypeOrmModule.forFeature([...])`.

## Arquivos privados

Anexos de registro (BE-13) ficam em `STORAGE_PATH` (padrao `./storage`, fora do
git; na imagem, o volume `/app/storage`). `FileStorageService` grava, abre e
apaga por chave gerada no servidor e recusa caminho fora da raiz. Nada dali e
servido direto: o download passa por rota autenticada. Sem permissao de escrita
na raiz a API nao sobe. Volume e backup em producao:
[`docs/deploy-vps.md`](docs/deploy-vps.md#arquivos-privados-volume-vitacare-storage).

## Cache e filas

`RedisService` oferece cache JSON (`get`, `set`, `delete`) sobre um cliente
ioredis com `keyPrefix`. O BullMQ usa uma **conexao separada e sem keyPrefix**,
de proposito: prefixo de chave quebra o BullMQ. Filas usam `QUEUE_PREFIX`.

Cada modulo que criar uma fila importa `BullModule.registerQueue({ name: '...' })`
e declara seu processor com `@Processor('...')`.

## Observabilidade

Logs estruturados com `nestjs-pino`. Em producao saem em JSON puro para o
coletor; em desenvolvimento passam por `pino-pretty`. Cada requisicao recebe um
id, ecoado em `meta.requestId`; um `X-Request-Id` valido vindo de um proxy e
adotado, para correlacionar com o log dele.

`authorization`, `cookie`, `x-api-key`, o termo `search` e o
`Content-Disposition` da resposta (nome original do anexo) sao redigidos
automaticamente. As rotas de health nao poluem o log. Cada linha traz tambem
`level_name` (`INFO`, `WARNING`, `ERROR`, `CRITICAL`), que o Alloy da VPS usa
para o label `level` do Loki e os alertas de erro por stack.

Com `UPTIME_KUMA_PUSH_URL`, um job da fila `operations` envia a cada 5 min um
pulso ao monitor Push do Uptime Kuma, so com o PostgreSQL respondendo: prova
que Redis, workers e banco estao vivos, o que `/health/live` nao prova.

## Seguranca

- **Helmet** em todas as rotas. O CSP e removido apenas na UI do Swagger, que
  depende de scripts inline.
- **CORS** restrito a `CORS_ORIGINS` (lista separada por virgula). Vazio em
  desenvolvimento libera tudo; vazio em producao **desliga** o CORS e registra
  um aviso no boot.
- **Rate limit** global via `@nestjs/throttler`, com contagem no Redis
  (`RedisThrottlerStorage`, compartilhada entre processos; `THROTTLE_LIMIT` requisicoes por
  `THROTTLE_TTL_MS`).
- **Proxy confiavel** (`TRUST_PROXY`): desligado por padrao. A stack de
  producao usa `loopback,uniquelocal`: no acesso direto a conexao ja e o
  cliente, e atras do Nginx Proxy Manager o Express le o IP real em
  `X-Forwarded-For`; sem isso todos os clientes dividiriam o balde de rate limit
  do IP do proxy. `true` e recusado no boot (aceitaria IP forjado).
- **ValidationPipe** global com `whitelist` e `forbidNonWhitelisted`: campos nao
  declarados no DTO fazem a requisicao falhar com `400`.
- O container roda como usuario `node`, sem privilegios adicionais
  (`no-new-privileges`), com `dumb-init` como PID 1.

## Testes

- `npm test` — unitarios de `tests/`, exceto `*.e2e-spec.ts`.
- `npm run test:e2e` — sobe o pipeline HTTP real (helmet, CORS, versionamento,
  validacao, filtro de erros, Swagger) com PostgreSQL e Redis mockados. Os e2e
  nao rodam no CI: rode-os localmente, com as suites de banco e Redis abaixo
  apontadas para servicos descartaveis e `VITACARE_TEST_REQUIRE_INFRA=true`
  (falta de infraestrutura ou teste pulado reprova), antes de merge na `main`.
- `tests/modules/Auth/authRateLimiter.integration.e2e-spec.ts` exercita o
  limite de abuso contra um Redis **real** e pula sem
  `VITACARE_TEST_REDIS_URL`. Aponte para um banco logico descartavel, por
  exemplo `redis://default:<senha>@127.0.0.1:6379/15`: o teste apaga as chaves
  `vitacare-test:auth:*` que cria.
- Os specs de schema (`tests/database/initialSchema.e2e-spec.ts` e
  `tests/modules/Auth/authSchema.e2e-spec.ts`) **pulam** por padrao. Para exercita-los, aponte
  `VITACARE_TEST_DATABASE_URL` para um PostgreSQL **descartavel e vazio**
  chamado `vitacare_schema_test` em `localhost`; eles rodam as migrations,
  validam constraints, isolamento entre organizacoes e revogacao de sessao, e
  revertem tudo ao final. Nunca aponte para banco com dado real.
