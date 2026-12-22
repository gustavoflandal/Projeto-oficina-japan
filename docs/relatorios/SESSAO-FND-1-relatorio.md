# SESSÃO-FND-1 — relatório

2026-12-21 · workspace, configuração, migrador, isolamento por oficina, saúde e subida da API.

Modelos: Sonnet (tarefas 1, 2 e 5) e Fable (tarefas 3 e 4). A tarefa 5 inclui a verificação de
privilégio da `RG-001` `[INVIOLÁVEL]`, que pela ADR-0017 é complexidade Alta e foi executada em
Sonnet 5.6. O trecho (`banco/privilegio-do-papel.ts`) pede revisão em faixa Alta.

## Matriz

| Requisito | Arquivo | Teste |
| --- | --- | --- |
| RG-001 isolamento por oficina | `banco/unidade-de-trabalho.ts`, `migracoes/0001_fundacao.sql` | `test/integracao/contexto-de-empresa.spec.ts`, `migracoes.spec.ts` |
| RG-001 API recusa papel que ignora RLS | `banco/privilegio-do-papel.ts`, `infra/infra.module.ts` | `test/integracao/subida-da-api.spec.ts` |
| RG-004 JST | `config/configuracao.ts`, `aplicacao.ts`, `main.ts` | `test/ambiente.spec.ts`, `aplicacao.spec.ts`, `configuracao.spec.ts` |
| RG-008 sem texto de interface | `comum/erro.ts`, `saude/saude.controller.ts` | `comum/erro.spec.ts`, `subida-da-api.spec.ts` |
| RG-010 sem identificador interno | `comum/erro.ts`, `saude/saude.controller.ts` | `comum/erro.spec.ts`, `subida-da-api.spec.ts` |
| RG-015 sem credencial no repositório | `.env.exemplo`, `.gitignore`, `docker-compose.yml` | conferido por leitura |
| Saúde `/health/ready` 200 e 503 | `saude/` | `saude/saude.service.spec.ts`, `subida-da-api.spec.ts` |

Caminhos de código relativos a `apps/backend/src` (ou `apps/backend`, quando começam por `test` ou
`migracoes`).

## Saída real dos comandos

Ambiente sem docker: PostgreSQL 16.15 local. O `Dockerfile` e o `docker-compose.yml` **não foram
executados**; os passos do `Dockerfile` foram reproduzidos à mão numa pasta temporária, de onde
saíram o migrador e a segunda subida da API abaixo.

```
$ (imagem reproduzida) node dist/banco/migrar.js
{"momento":"2026-12-22T00:01:44.796Z","nivel":"info","perfil":"migrador","mensagem":"Migração 0001_fundacao aplicada"}
{"momento":"2026-12-22T00:01:44.799Z","nivel":"info","perfil":"migrador","mensagem":"Migrações concluídas: 1 aplicadas"}
===== execução 1: pnpm build && pnpm test && pnpm test:integration

> oficina-japan@0.1.0 build /home/claude/oficina
> pnpm -r --workspace-concurrency=1 run build


> @oficina/backend@0.1.0 build /home/claude/oficina/apps/backend
> tsc -p tsconfig.build.json


> oficina-japan@0.1.0 test /home/claude/oficina
> pnpm -r run test


> @oficina/backend@0.1.0 test /home/claude/oficina/apps/backend
> vitest run


 RUN  v4.1.12 /home/claude/oficina/apps/backend


 Test Files  7 passed (7)
      Tests  54 passed (54)
   Start at  21:01:49
   Duration  2.19s (transform 254ms, setup 0ms, import 1.02s, tests 171ms, environment 1ms)


> oficina-japan@0.1.0 test:integration /home/claude/oficina
> pnpm --filter @oficina/backend run test:integration


> @oficina/backend@0.1.0 test:integration /home/claude/oficina/apps/backend
> vitest run --config vitest.config.integration.mts


 RUN  v4.1.12 /home/claude/oficina/apps/backend


 Test Files  3 passed (3)
      Tests  74 passed (74)
   Start at  21:01:53
   Duration  2.94s (transform 265ms, setup 0ms, import 1.00s, tests 1.47s, environment 0ms)

código de saída: 0
===== execução 2: pnpm build && pnpm test && pnpm test:integration

> oficina-japan@0.1.0 build /home/claude/oficina
> pnpm -r --workspace-concurrency=1 run build


> @oficina/backend@0.1.0 build /home/claude/oficina/apps/backend
> tsc -p tsconfig.build.json


> oficina-japan@0.1.0 test /home/claude/oficina
> pnpm -r run test


> @oficina/backend@0.1.0 test /home/claude/oficina/apps/backend
> vitest run


 RUN  v4.1.12 /home/claude/oficina/apps/backend


 Test Files  7 passed (7)
      Tests  54 passed (54)
   Start at  21:02:00
   Duration  2.04s (transform 263ms, setup 0ms, import 853ms, tests 173ms, environment 1ms)


> oficina-japan@0.1.0 test:integration /home/claude/oficina
> pnpm --filter @oficina/backend run test:integration


> @oficina/backend@0.1.0 test:integration /home/claude/oficina/apps/backend
> vitest run --config vitest.config.integration.mts


 RUN  v4.1.12 /home/claude/oficina/apps/backend


 Test Files  3 passed (3)
      Tests  74 passed (74)
   Start at  21:02:04
   Duration  2.55s (transform 236ms, setup 0ms, import 849ms, tests 1.31s, environment 0ms)

código de saída: 0

$ (em /home/claude/oficina/apps/backend) node --env-file=.env dist/main.js ; curl -f localhost:3100/health/ready
HTTP/1.1 200 OK
{"situacao":"PRONTO","componentes":{"banco":{"situacao":"DISPONIVEL","tempoMs":2}}}
HTTP/1.1 404 Not Found
{"codigo":"API_NAO_ENCONTRADO","correlacao":"suporte-12345"}
saída do processo: 143
[Nest] 16409  - 12/22/2026, 9:02:08 AM     LOG [FiltroDeErro] status=404 codigo=API_NAO_ENCONTRADO correlacao=suporte-12345
$ (em /tmp/img/app) node --env-file=.env dist/main.js ; curl -f localhost:3100/health/ready
HTTP/1.1 200 OK
{"situacao":"PRONTO","componentes":{"banco":{"situacao":"DISPONIVEL","tempoMs":1}}}
HTTP/1.1 404 Not Found
{"codigo":"API_NAO_ENCONTRADO","correlacao":"suporte-12345"}
saída do processo: 143
[Nest] 16423  - 12/22/2026, 9:02:09 AM     LOG [FiltroDeErro] status=404 codigo=API_NAO_ENCONTRADO correlacao=suporte-12345

$ com BANCO_URL do dono
[Nest] 16437  - 12/22/2026, 9:02:10 AM   ERROR [ExceptionHandler] A API não sobe: o papel "postgres" de BANCO_URL tem rolsuper e rolbypassrls, o que anula o isolamento entre oficinas (RLS). Use o papel da aplicação, oficina_app.
[Nest] 16437  - 12/22/2026, 9:02:10 AM   FATAL [Subida] A API não sobe: o papel "postgres" de BANCO_URL tem rolsuper e rolbypassrls, o que anula o isolamento entre oficinas (RLS). Use o papel da aplicação, oficina_app.
código de saída: 1
$ sem TZ
[Nest] 16449  - 12/22/2026, 12:02:10 AM   FATAL [Subida] Configuração inválida: TZ ausente
código de saída: 1
```

## Correções da revisão (rodada 1)

Modo 100644 nos quatro arquivos de `saude/`; `pg_catalog.pg_roles` na verificação; só o criador de
pool verificado é exportado; o teste de subida derruba os papéis em `try/finally` e varre a sobra na
subida. A contagem de integração passou de 74 para 75.

```
$ psql: resíduo depois do vermelho
$ planta um superusuário com LOGIN, como sobra de execução morta
===== execução 1: pnpm build && pnpm lint && pnpm test && pnpm test:integration
 Test Files  7 passed (7)
      Tests  54 passed (54)
 Test Files  3 passed (3)
      Tests  75 passed (75)
código de saída: 0
===== execução 2: pnpm build && pnpm lint && pnpm test && pnpm test:integration
 Test Files  7 passed (7)
      Tests  54 passed (54)
 Test Files  3 passed (3)
      Tests  75 passed (75)
código de saída: 0
$ psql: select rolname, rolsuper, rolcanlogin from pg_roles where starts_with(rolname,'oficina_teste_papel_')
(0 rows)
$ pnpm test:integration (depois de restaurar o arquivo)
 Test Files  3 passed (3)
      Tests  75 passed (75)
$ psql: papéis com prefixo oficina_teste_papel_
0
```

## Lacunas abertas

Nenhuma nova. As do projeto seguem em `docs/02-estrategia/lacunas-em-aberto.md`.

## Débitos

- `[DEBITO: docker compose e docker build nunca executados + validação pelo dono antes do merge]`
- `[DEBITO: plataforma.auditoria sem migração + FND-2, migração 0002]`
- `[DEBITO: tabelas reais precisam da política RLS estrita, sem missing_ok nem nullif, com teste de
  "sem contexto falha" + FND-2, migração 0002]`
- `[DEBITO: a verificação de subida não cobre papel que é apenas membro de um papel privilegiado
  (poderia assumi-lo com SET ROLE) + FND-2]`
- `[DEBITO: rotas /health precisam ser marcadas como públicas quando a guarda de acesso entrar +
  FND-2, autenticação]`
- Pull request para a `main` ainda por abrir; o merge é do dono do projeto.

## Decisões tomadas

Escolhas de implementação, sem ADR: a API confere também o papel que autenticou (`session_user`);
não sobe se não conseguir consultar o privilégio; o ID de requisito saiu do corpo de erro e fica no
log; tempos limite do banco fixos no código (conexão 5 s, comando 10 s, transação parada 15 s,
resposta 15 s, sondagem de saúde 3 s).
