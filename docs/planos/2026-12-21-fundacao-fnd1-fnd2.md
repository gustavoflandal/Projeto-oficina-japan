# Fundação (FND-1 e FND-2) — plano de implementação

> **Para executores agênticos:** SUB-SKILL OBRIGATÓRIA: use `superpowers:subagent-driven-development`
> ou `superpowers:executing-plans` para implementar este plano tarefa a tarefa. Os passos usam
> caixa de seleção (`- [ ]`) para acompanhamento.

**Objetivo:** levantar a fundação do sistema — ambiente, banco, isolamento por oficina e
autenticação — com o isolamento provado por teste contra PostgreSQL real.

**Arquitetura:** monólito modular NestJS com um schema por módulo, frontend Next.js, PostgreSQL 16
com RLS `ENABLE` + `FORCE` em toda tabela de dado de oficina. O contexto da oficina é definido com
`set_config(..., true)` dentro de uma transação explícita e morre no commit, de modo que não vaze
para a próxima requisição do pool. A fundação é **copiada** do chassi do portfólio (ADR-0012), não
reescrita.

**Stack:** Node 22.12+, pnpm 9, NestJS 10.4.22, PostgreSQL 16 (`pg` 8.23.0), Next.js com Tailwind,
Vitest 4, argon2 0.45.1, jsonwebtoken 9.0.3, zod 4.6.6. Sem Redis.

**Especificação:** `docs/00-visao/design-aprovado-v1.md` e `docs/04-requisitos/00-documento-mestre.md`
(DOC-00). Em conflito, o DOC-00 vence.

**Chassi de origem:** `D:\Projeto-Aferi-TMS\apps\backend\src` — pastas `config`, `comum`, `banco`,
`infra`, `perfis`, `saude`, `seguranca` e `plataforma`. Copiar o arquivo, depois adaptar; não
reescrever de memória.

## Restrições globais

Valem para toda tarefa, sem repetição nos passos:

- `RG-001` Toda tabela de dado de oficina tem coluna de oficina, não nula, e política RLS que
  **nega por omissão**. `USING (true)` e `IS NULL OR` são proibidos. `[INVIOLÁVEL]`
- `RG-002` Valor monetário é inteiro de iene. Ponto flutuante em dinheiro, tempo ou medida é
  proibido. `[INVIOLÁVEL]`
- `RG-003` Iene é moeda de zero casas decimais. Nenhuma tela, PDF ou cálculo exibe centavo.
  `[INVIOLÁVEL]`
- `RG-004` Data operacional em JST. `[INVIOLÁVEL]`
- `RG-008` Nenhuma string de interface fixa no código, inclusive mensagem de erro.
- `RG-010` Identificador interno não aparece para o usuário.
- `RG-015` Nenhuma credencial, chave ou token no repositório. `[INVIOLÁVEL]`
- Configuração ausente derruba a subida. Sem valor padrão escondendo dependência não injetada.
- Código, identificadores, tabelas e colunas em português do Brasil, como no chassi.
- **Termo do inquilino:** no código o inquilino se chama `empresa`, como no chassi de origem, e
  representa a oficina. Não renomear na cópia: renomear quebra a comparação com o original e não
  muda comportamento. O glossário registra a equivalência.
- Node `>=22.12.0`, pnpm `9.0.0`, versões de dependência idênticas às do chassi.
- Teste pulado conta como falhando. Simulação de PostgreSQL em teste de integração é proibida.

## Foco de revisão

Cinco modos de falha que a especificação implica e que precisam de teste próprio:

1. **Consulta sem contexto de oficina** em tabela de oficina deve **falhar**, não devolver vazio.
   Vazio é o resultado que passa despercebido e vira bug de produção. (Tarefa 4)
2. **Conexão devolvida ao pool com contexto sujo** — a requisição seguinte não pode enxergar a
   oficina da anterior. (Tarefa 4)
3. **Variável de ambiente ausente ou vazia** derruba a subida com mensagem que nomeia a variável,
   em vez de assumir valor padrão. (Tarefa 2)
4. **Migração aplicada duas vezes** não altera o banco nem falha. (Tarefa 3)
5. **Credencial em log ou em resposta de erro** — senha, token e hash nunca aparecem, nem em erro
   não tratado. (Tarefa 7)

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
| --- | --- |
| `package.json`, `pnpm-workspace.yaml`, `.nvmrc`, `.prettierrc.json` | Workspace |
| `docker-compose.yml`, `.env.exemplo`, `Dockerfile` | Ambiente local |
| `apps/backend/src/config/configuracao.ts` | Configuração tipada, falha na ausência |
| `apps/backend/src/banco/migracoes.ts`, `migrar.ts` | Migrador idempotente |
| `apps/backend/migracoes/0001_fundacao.sql` | Schemas, papéis, revogações |
| `apps/backend/migracoes/0002_oficina_e_usuario.sql` | Tabelas de oficina e usuário, com RLS |
| `apps/backend/src/banco/unidade-de-trabalho.ts` | Contexto de empresa por transação |
| `apps/backend/src/banco/contrato-de-tabelas.ts` | Proíbe tabela nova sem RLS |
| `apps/backend/src/seguranca/*` | Senha, token, guarda de acesso |
| `apps/backend/src/saude/*` | `/health/ready` |
| `apps/frontend/src/i18n/*` | Dicionário e formatação de iene e data |

---

### Tarefa 1: Workspace e ambiente local

**Arquivos:**
- Criar: `package.json`, `pnpm-workspace.yaml`, `.nvmrc`, `.prettierrc.json`, `.dockerignore`,
  `docker-compose.yml`, `.env.exemplo`, `apps/backend/package.json`,
  `apps/backend/tsconfig.json`, `apps/backend/tsconfig.build.json`,
  `apps/backend/vitest.config.ts`, `apps/backend/vitest.config.integration.ts`
- Teste: `apps/backend/test/ambiente.spec.ts`

**Interfaces:**
- Consome: nada.
- Produz: scripts `build`, `lint`, `test`, `test:integration`, `migrar` na raiz; serviço
  `postgres` em `docker-compose.yml` publicando a porta definida em `.env`.

- [ ] **Passo 1: copiar do chassi e ajustar nomes**

Copiar os arquivos equivalentes de `D:\Projeto-Aferi-TMS`, trocando `@aferi/backend` por
`@oficina/backend` e o nome do projeto para `oficina-japan`. Remover o serviço `redis` do compose e
a dependência `redis` do `package.json` do backend. Remover os scripts `especificacao:varrer` e
`custo:conferir`.

- [ ] **Passo 2: escrever o teste de ambiente**

```ts
test('o fuso de operação do processo é JST', () => {
  expect(process.env.TZ).toBe('Asia/Tokyo');
});
test('o pacote exige Node 22.12 ou maior', () => {
  expect(raiz.engines.node).toBe('>=22.12.0');
});
```

- [ ] **Passo 3: rodar e verificar que falha**

Run: `pnpm --filter @oficina/backend test ambiente`
Esperado: FALHA, `TZ` indefinido.

- [ ] **Passo 4: fixar `TZ=Asia/Tokyo`** no `docker-compose.yml`, no `.env.exemplo` e na
configuração do Vitest.

- [ ] **Passo 5: subir o banco e rodar**

Run: `docker compose up -d --wait && pnpm install && pnpm build && pnpm test`
Esperado: compose saudável, build sem erro, teste de ambiente PASSA.

- [ ] **Passo 6: commit**

```bash
git add -A && git commit -m "FND-1: workspace, ambiente local e fuso JST"
```

---

### Tarefa 2: Configuração tipada

**Arquivos:**
- Criar: `apps/backend/src/config/configuracao.ts`
- Teste: `apps/backend/src/config/configuracao.spec.ts`

**Interfaces:**
- Consome: nada.
- Produz: `carregarConfiguracao(fonte: NodeJS.ProcessEnv): Configuracao`, onde `Configuracao`
  expõe `bancoUrl: string`, `porta: number`, `segredoDoToken: string`, `ambiente: 'local' |
  'producao'`. Lança `ErroDeConfiguracao` com o nome da variável faltante.

- [ ] **Passo 1: copiar `config/configuracao.ts` do chassi** e remover o que for de Redis, e-mail
e Fiscal-Hub.

- [ ] **Passo 2: escrever os testes de ausência** (foco de revisão 3)

```ts
test('variável ausente derruba a carga nomeando a variável', () => {
  expect(() => carregarConfiguracao({})).toThrow(/BANCO_URL/);
});
test('variável vazia é tratada como ausente', () => {
  expect(() => carregarConfiguracao({ BANCO_URL: '' })).toThrow(/BANCO_URL/);
});
test('não existe valor padrão para o segredo do token', () => {
  expect(() => carregarConfiguracao({ BANCO_URL: 'postgres://x' })).toThrow(/SEGREDO_DO_TOKEN/);
});
```

- [ ] **Passo 3: rodar e verificar que falha**

Run: `pnpm --filter @oficina/backend test configuracao`

- [ ] **Passo 4: implementar `carregarConfiguracao`** com `zod`, sem `default()` em nenhuma
variável obrigatória.

- [ ] **Passo 5: rodar e verificar que passa.** Em seguida, commit.

---

### Tarefa 3: Migrador e migração 0001

**Arquivos:**
- Criar: `apps/backend/src/banco/migracoes.ts`, `apps/backend/src/banco/migrar.ts`,
  `apps/backend/migracoes/0001_fundacao.sql`
- Teste: `apps/backend/test/integracao/migracoes.spec.ts`

**Interfaces:**
- Consome: `carregarConfiguracao` (Tarefa 2).
- Produz: `aplicarMigracoes(pool: Pool): Promise<string[]>`, devolvendo os nomes aplicados nesta
  execução; lista vazia quando já estava em dia.

- [ ] **Passo 1: copiar `banco/migracoes.ts` e `banco/migrar.ts`** do chassi, sem alteração de
lógica.

- [ ] **Passo 2: escrever a migração 0001**

Partir de `0001_fundacao.sql` do chassi. Trocar os schemas pelos deste produto —
`plataforma`, `oficina`, `catalogo`, `servico`, `shaken`, `importacao`, `assinatura` — e os papéis
por `oficina_app` e `oficina_worker`, criados pelo migrador **sem superusuário e sem BYPASSRLS**.
Manter as revogações de `public`.

- [ ] **Passo 3: escrever o teste de idempotência** (foco de revisão 4)

```ts
test('aplicar duas vezes não aplica nada na segunda', async () => {
  const primeira = await aplicarMigracoes(pool);
  const segunda = await aplicarMigracoes(pool);
  expect(primeira).toContain('0001_fundacao.sql');
  expect(segunda).toEqual([]);
});
test('os papéis da aplicação não têm BYPASSRLS', async () => {
  const { rows } = await pool.query(
    "select rolbypassrls from pg_roles where rolname in ('oficina_app','oficina_worker')",
  );
  expect(rows).toHaveLength(2);
  expect(rows.every((r) => r.rolbypassrls === false)).toBe(true);
});
```

- [ ] **Passo 4: rodar contra PostgreSQL real e verificar que falha**

Run: `pnpm test:integration migracoes`

- [ ] **Passo 5: implementar até passar.** Em seguida, commit.

---

### Tarefa 4: Unidade de trabalho e contexto de oficina

**Arquivos:**
- Criar: `apps/backend/src/banco/unidade-de-trabalho.ts`, `apps/backend/src/infra/infra.module.ts`,
  `apps/backend/src/comum/correlacao.ts`, `apps/backend/src/comum/erro.ts`
- Teste: `apps/backend/test/integracao/contexto-de-empresa.spec.ts`

**Interfaces:**
- Consome: pool de `infra.module.ts`.
- Produz: `UnidadeDeTrabalho.emTransacao<T>(contexto: ContextoDeEmpresa, trabalho: (cliente:
  PoolClient) => Promise<T>): Promise<T>` e `ContextoDeEmpresa { empresaId, autor, origem }`.
  Toda leitura e escrita de dado de oficina passa por aqui.

- [ ] **Passo 1: copiar `banco/unidade-de-trabalho.ts`** do chassi. Manter o mecanismo de
`set_config(..., true)` dentro de transação explícita. Remover o que for de outbox de eventos e de
Fiscal-Hub; manter auditoria.

- [ ] **Passo 2: escrever os testes de isolamento** (focos de revisão 1 e 2) — contra PostgreSQL
real, com uma tabela de ensaio criada pelo próprio teste, com RLS `ENABLE` + `FORCE`

```ts
test('consulta sem contexto falha, não devolve vazio', async () => {
  await expect(cliente.query('select * from oficina.ensaio')).rejects.toThrow();
});
test('o contexto não vaza para a conexão seguinte do pool', async () => {
  await unidade.emTransacao(contextoDaOficinaA, async (c) => { await c.query('select 1'); });
  const conexao = await pool.connect();
  const { rows } = await conexao.query("select current_setting('app.empresa_id', true) as v");
  conexao.release();
  expect(rows[0].v).toBeNull();
});
test('cada oficina enxerga apenas a própria linha', async () => {
  const daA = await unidade.emTransacao(contextoDaOficinaA, (c) => contar(c));
  const daB = await unidade.emTransacao(contextoDaOficinaB, (c) => contar(c));
  expect(daA).toBe(1);
  expect(daB).toBe(1);
});
```

- [ ] **Passo 3: rodar e verificar que falha.**

- [ ] **Passo 4: implementar até passar.** O nome exato da variável de sessão
(`app.empresa_id`) vem do chassi; não inventar outro.

- [ ] **Passo 5: rodar a bateria de integração duas vezes seguidas, zero pulados.** Em seguida,
commit.

---

### Tarefa 5: Saúde e subida da API

**Arquivos:**
- Criar: `apps/backend/src/saude/saude.controller.ts`, `saude.service.ts`, `verificadores.ts`,
  `apps/backend/src/perfis/api.module.ts`, `apps/backend/src/aplicacao.module.ts`,
  `apps/backend/src/main.ts`
- Teste: `apps/backend/src/saude/saude.service.spec.ts`

**Interfaces:**
- Consome: configuração (Tarefa 2), pool (Tarefa 4).
- Produz: `GET /health/ready` devolvendo 200 com o banco acessível e 503 sem ele.

- [ ] **Passo 1: copiar a pasta `saude` e `perfis/api.module.ts`** do chassi, removendo o
verificador de Redis.

- [ ] **Passo 2: escrever o teste** — `/health/ready` responde 503 quando a consulta de sondagem
ao banco rejeita, e 200 quando resolve.

- [ ] **Passo 3: rodar, verificar que falha, implementar, verificar que passa.**

- [ ] **Passo 4: fixar a definição de pronto do projeto**

Rodar e colar a saída real no relatório:

```
docker compose up -d --build --wait
pnpm build && pnpm test && pnpm test:integration
curl -f localhost:3100/health/ready
```

Atualizar o DOC-00 §6 e o `CLAUDE.md` com essa linha exata, substituindo "A linha exata de comandos
sai da sessão FND-1".

- [ ] **Passo 5: commit. Encerra a FND-1** — relatório em
`docs/relatorios/SESSAO-FND-1-relatorio.md`, pelo modelo de `docs/_modelos/relatorio-modelo.md`.

---

### Tarefa 6: Migração 0002 — oficina e usuário, com RLS

**Arquivos:**
- Criar: `apps/backend/migracoes/0002_oficina_e_usuario.sql`,
  `apps/backend/src/banco/contrato-de-tabelas.ts`
- Teste: `apps/backend/test/integracao/contrato-de-tabelas.spec.ts`

**Interfaces:**
- Consome: migrador (Tarefa 3).
- Produz: tabelas `plataforma.empresa`, `plataforma.usuario`, `plataforma.assinatura`; e
  `USOS_GLOBAIS`, a lista declarada das tabelas que podem ser lidas sem contexto.

- [ ] **Passo 1: escrever a migração**

`plataforma.empresa` é a oficina: nome, fuso fixo em JST, taxa-hora em inteiro de iene, alíquota do
imposto em pontos-base inteiros, modo do imposto (`UCHIZEI` ou `SOTOZEI`), regra de arredondamento,
idioma padrão, janelas de aviso de shaken. `plataforma.usuario` tem empresa, email, hash da senha e
idioma. `plataforma.assinatura` tem empresa, situação (`ATIVA`, `INADIMPLENTE`, `CANCELADA`) e
referência externa. Toda tabela com dado de oficina: `alter table ... enable row level security` e
`force row level security`, com política comparando a coluna de empresa a
`current_setting('app.empresa_id')`.

- [ ] **Passo 2: escrever o teste de varredura** — este é o teste que impede o esquecimento
futuro, e vale para toda tabela que vier depois

```ts
test('toda tabela de dado de oficina tem RLS habilitado e forçado', async () => {
  const semRls = await tabelasSemRlsForcado(pool);
  expect(semRls).toEqual([]);
});
test('nenhuma política usa USING (true)', async () => {
  expect(await politicasPermissivas(pool)).toEqual([]);
});
test('tabela fora de USOS_GLOBAIS sem coluna de empresa é recusada', async () => {
  expect(await tabelasSemColunaDeEmpresa(pool)).toEqual([]);
});
```

- [ ] **Passo 3: rodar e verificar que falha. Implementar. Verificar que passa.**

- [ ] **Passo 4: commit.**

---

### Tarefa 7: Autenticação

**Arquivos:**
- Criar: `apps/backend/src/seguranca/senha.ts`, `token.ts`, `autenticacao.service.ts`,
  `autenticacao.controller.ts`, `guarda-de-acesso.ts`, `seguranca.module.ts`
- Teste: `apps/backend/src/seguranca/senha.spec.ts`, `token.spec.ts`,
  `apps/backend/test/integracao/autenticacao.spec.ts`

**Interfaces:**
- Consome: `UnidadeDeTrabalho` (Tarefa 4), tabelas de usuário (Tarefa 6), configuração (Tarefa 2).
- Produz: `POST /autenticacao/entrar` devolvendo token; `GuardaDeAcesso` que resolve o
  `ContextoDeEmpresa` a partir do token e o injeta na requisição.

- [ ] **Passo 1: copiar `senha.ts`, `token.ts` e `guarda-de-acesso.ts`** do chassi. argon2 para
senha, jsonwebtoken para token. Não reimplementar nem trocar de biblioteca.

- [ ] **Passo 2: escrever os testes** (foco de revisão 5)

```ts
test('a senha nunca volta em claro nem em hash na resposta', async () => {
  const r = await pedirEntrada({ email, senha });
  expect(JSON.stringify(r.body)).not.toContain(senha);
  expect(JSON.stringify(r.body)).not.toMatch(/\$argon2/);
});
test('token com assinatura inválida é recusado', async () => { /* 401 */ });
test('token expirado é recusado', async () => { /* 401 */ });
test('o guarda recusa requisição sem token em rota protegida', async () => { /* 401 */ });
test('o contexto de empresa vem do token, nunca do corpo ou da query', async () => {
  const r = await chamarRotaProtegida({ token: tokenDaOficinaA, corpo: { empresaId: oficinaB } });
  expect(r.body.empresaId).toBe(oficinaA);
});
```

- [ ] **Passo 3: rodar e verificar que falha. Implementar. Verificar que passa.**

- [ ] **Passo 4: verificar que nenhum log contém credencial** — rodar a bateria com captura de
log e conferir que não há ocorrência de `senha`, `$argon2` nem do token.

- [ ] **Passo 5: commit.**

---

### Tarefa 8: Frontend — i18n, formatação e entrada

**Arquivos:**
- Criar: `apps/frontend/package.json`, `next.config.mjs`, `tailwind.config.ts`,
  `postcss.config.mjs`, `apps/frontend/src/i18n/dicionario-pt.ts`,
  `apps/frontend/src/i18n/formato.ts`, `apps/frontend/src/app/entrar/page.tsx`,
  `apps/frontend/vitest.config.ts`
- Teste: `apps/frontend/src/i18n/formato.spec.ts`

**Interfaces:**
- Consome: `POST /autenticacao/entrar` (Tarefa 7).
- Produz: `formatarIene(valor: number, idioma: Idioma): string`,
  `formatarDataJst(data: Date, idioma: Idioma): string`, `t(chave: ChaveDeTexto): string`.
  `Idioma = 'pt' | 'ja'`.

- [ ] **Passo 1: copiar a base do frontend do chassi** (Next.js, Tailwind, configuração do
Vitest), removendo as telas do Aferi.

- [ ] **Passo 2: escrever os testes de formatação** (RG-003 e RG-004)

```ts
test('iene não exibe centavo', () => {
  expect(formatarIene(12000, 'pt')).toBe('¥12.000');
  expect(formatarIene(12000, 'ja')).toBe('¥12,000');
});
test('iene rejeita valor não inteiro', () => {
  expect(() => formatarIene(12000.5, 'pt')).toThrow();
});
test('data é formatada em JST, não no fuso do navegador', () => {
  expect(formatarDataJst(new Date('2027-03-31T15:30:00Z'), 'pt')).toBe('01/04/2027');
});
test('chave de texto inexistente falha no teste em vez de vazar a chave na tela', () => {
  expect(() => t('chave.que.nao.existe' as ChaveDeTexto)).toThrow();
});
```

- [ ] **Passo 3: rodar e verificar que falha. Implementar. Verificar que passa.**

- [ ] **Passo 4: montar a tela de entrada** consumindo a rota da Tarefa 7, com todo texto vindo
do dicionário (RG-008) e nenhum identificador interno visível (RG-010).

- [ ] **Passo 5: rodar a definição de pronto completa, duas vezes seguidas, e colar a saída.**

- [ ] **Passo 6: commit. Encerra a FND-2** — relatório em
`docs/relatorios/SESSAO-FND-2-relatorio.md`, com a matriz requisito → arquivo → teste.

---

## Fora deste plano

Cadastro de clientes e veículos (CAD-1), catálogo (CAT-1), ordem de serviço (OS-1A e OS-1B), aviso
de shaken (SHA-1), importador (IMP-1) e assinatura (ASS-1). A ASS-1 segue bloqueada pela
LACUNA-008, que é a conta Paddle com sandbox.

## Lacunas que este plano não fecha

- `LACUNA-011` Grafia do nome do cliente. Não afeta a fundação; afeta a CAD-1.
- `LACUNA-012` Permissão dono × mecânico. A Tarefa 7 entrega autenticação, não autorização por
  papel; todo usuário da oficina vê todas as telas, como está em `telas-e-navegacao.md`.
- `LACUNA-013` Backup e restauração.
