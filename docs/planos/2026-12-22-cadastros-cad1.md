# Cadastros (CAD-1) — plano de implementação

> **Para executores agênticos:** SUB-SKILL OBRIGATÓRIA: use `superpowers:subagent-driven-development`
> ou `superpowers:executing-plans` para implementar este plano tarefa a tarefa. Os passos usam
> caixa de seleção (`- [ ]`) para acompanhamento.

**Objetivo:** entregar o cadastro de clientes e de veículos operável de tela, com papel de dono e
de mecânico cobrado, sobre uma sessão que sobrevive a recarregar a página.

**Arquitetura:** as tabelas novas vão para o schema `oficina`, criado vazio pela migração `0001` à
espera desta sessão, com RLS `ENABLE` + `FORCE` e a política estrita de `empresa_id`. A busca e a
unicidade comparam uma **forma normalizada** do texto, calculada na aplicação e gravada em coluna
própria, para que o índice sirva de guarda final. O papel do usuário é lido do banco a cada
pedido, dentro da unidade de trabalho, nunca do token.

**Stack:** a mesma da fundação. Nenhuma dependência nova. Sem Redis.

**Especificação:** `docs/04-requisitos/00-documento-mestre.md` (DOC-00, vence em conflito),
`docs/04-requisitos/modulos/doc-02-clientes.md` e `doc-03-veiculos.md`. Decisões: ADR-0004,
ADR-0018, ADR-0019, ADR-0020.

**Divisão:** a sessão fecha como **CAD-1A** ao fim da Task 7, com o cliente inteiro de ponta a
ponta. **CAD-1B** são as Tasks 8 e 9, o veículo. Cada metade fecha com relatório e pull request
próprios.

## Onde moram os testes

Teste de integração vive em `apps/backend/test/integracao/<nome>.spec.ts` — é o único lugar que a
bateria de integração inclui (`test/integracao/**/*.spec.ts`). Teste posto em `apps/backend/src/`
cai na bateria de **unidade**, sem banco, e passa sem nunca ter tocado o PostgreSQL. Teste de
unidade do backend e todo teste do frontend ficam ao lado do arquivo que testam.

**Toda semeadura de usuário declara o papel.** Desde a migração `0003` a coluna não tem valor
padrão, então `insert` cru em `plataforma.usuario` sem `papel` falha por coluna nula.

## Restrições globais

Valem para toda tarefa, sem repetição nos passos:

- `RG-001` Toda tabela de dado de oficina tem coluna de oficina, não nula, e política RLS
  **estrita**: `empresa_id = current_setting('app.empresa_id')::uuid`. Sem `missing_ok`, sem
  `nullif`, sem `coalesce`, sem `IS NULL OR`, sem `USING (true)`. Sem contexto, a consulta
  **falha**; não devolve vazio. `[INVIOLÁVEL]`
- **Proibição 13 do DOC-00 §7:** consulta de dado de oficina vai como texto, sem nome de instrução
  preparada, dentro da unidade de trabalho. Instrução nomeada guarda o plano na conexão e,
  reexecutada sem contexto, devolve **zero linhas sem erro**. `[INVIOLÁVEL]`
- `RG-002` Ano e quilometragem são inteiros. Ponto flutuante em medida é proibido. `[INVIOLÁVEL]`
- `RG-004` Data operacional em JST. Vencimento de shaken é `date`, nunca `timestamp`.
  `[INVIOLÁVEL]`
- `RG-008` Nenhuma string de interface fixa no código, inclusive mensagem de erro e de aviso.
- `RG-010` Identificador interno não aparece para o usuário.
- `RG-011` Estado nunca é comunicado só por cor. "Vencido" e os avisos saem em texto.
- `RG-015` Nenhuma credencial, chave ou token no repositório. `[INVIOLÁVEL]`
- **Apagar não existe** nesta sessão, para nenhum papel e em nenhuma tabela. Remover da operação
  é arquivar (RN-02-007, RN-03-010). Rota, serviço ou SQL de `delete` em cliente ou veículo é
  defeito. `[INVIOLÁVEL]`
- **Toda rota declara o papel que exige.** Rota sem declaração é negada pela guarda. Rota nova sem
  teste de recusa do mecânico é defeito, não omissão (ADR-0020).
- Código, identificadores, tabelas e colunas em português do Brasil. No código o inquilino se
  chama `empresa` e representa a oficina.
- Teste de integração contra PostgreSQL real. Simulação de PostgreSQL é proibida. Zero teste
  pulado, em duas execuções seguidas.

## Foco de revisão

Cinco coisas que a especificação implica, que nenhum passo abaixo exercita por si, e que mordem
quem usa. Cada uma tem um teste atribuído à tarefa dona:

1. **Falsificação de pedido entre sítios, assim que a sessão virar cookie.** Hoje o token vai no
   corpo e some ao recarregar; por isso `repassar-entrada.ts` registra que pedido forjado de outra
   página "não ganha nada". Cookie o navegador manda sozinho. → Task 4.
2. **Busca com entrada que o normalizador não previu:** texto vazio, só espaço de largura total,
   `%` e `_` (curinga do `LIKE`), e texto de 10 000 caracteres. → Task 1 e Task 6.
3. **Papel exigido numa rota e esquecido na irmã.** Editar e arquivar moram lado a lado; quem
   esquece a declaração abre justamente o que o ADR-0020 fecha. → Task 3.
4. **Arquivado reaparecendo pela porta dos fundos:** no aviso de duplicata, na contagem de
   veículos do cliente e no seletor de cliente do cadastro de veículo. → Task 6 e Task 8.
5. **Placa repetida por concorrência.** Dois cadastros simultâneos da mesma placa passam juntos
   pela conferência em aplicação; só o índice único segura — e só se ele for sobre a forma
   normalizada, não sobre a coluna crua. → Task 5.

---

### Task 1: Forma normalizada de texto e heurística de placa

**Arquivos:**
- Criar: `apps/backend/src/comum/forma-normalizada.ts`
- Teste: `apps/backend/src/comum/forma-normalizada.spec.ts`

**Interfaces:**
- Consome: nada. Módulo puro, sem dependência.
- Produz:
  - `normalizarTexto(texto: string): string` — nome, leitura e telefone (RN-02-004)
  - `normalizarTelefone(texto: string): string` — `normalizarTexto` descartando também `-`, `(`, `)` (RN-02-006)
  - `normalizarPlaca(texto: string): string` — RN-03-003
  - `pareceLeitura(texto: string): boolean` — RN-02-003
  - `parecePlacaJaponesa(texto: string): boolean` — RN-03-005

- [ ] **Passo 1: escrever o teste que falha**

Casos exatos, da especificação:

```ts
describe('normalizarTexto', () => {
  it.each([
    ['やまだ', 'ヤマダ'],            // hiragana vira katakana
    ['ﾔﾏﾀﾞ', 'ヤマダ'],              // kana de meia largura vira largura total
    ['Ｇｕｓｔａｖｏ', 'GUSTAVO'],   // latino de largura total vira meia, maiúsculo
    ['gustavo silva', 'GUSTAVOSILVA'], // espaço sai
    ['　山田　', '山田'],            // espaço de largura total sai
    ['１２３', '123'],
  ])('normaliza %s em %s', (entrada, esperado) => {
    expect(normalizarTexto(entrada)).toBe(esperado);
  });
});

describe('normalizarPlaca', () => {
  it('iguala as duas grafias da mesma placa', () => {
    expect(normalizarPlaca('品川 300 あ 12-34')).toBe(normalizarPlaca('品川300あ1234'));
  });
  it('NÃO iguala hiragana e katakana, porque na placa o kana é identificador', () => {
    expect(normalizarPlaca('品川300あ1234')).not.toBe(normalizarPlaca('品川300ア1234'));
  });
});

describe('pareceLeitura', () => {
  it.each([['ヤマダタロウ', true], ['グスタボ・シルバ', true], ['ヤマダ タロウ', true],
           ['山田', false], ['Gustavo', false], ['', false]])(
    '%s', (entrada, esperado) => expect(pareceLeitura(entrada)).toBe(esperado));
});

describe('parecePlacaJaponesa', () => {
  it.each([
    ['品川 300 あ 12-34', true],
    ['なにわ 500 た 12-34', true],   // região em hiragana
    ['つくば 300 さ 1', true],       // número de um dígito
    ['品川 3A0 さ 1234', true],      // letra na classificação
    ['品川 3B0 さ 1234', false],     // B não está em ACFHKLMPXY
    ['品川 300 ん 1234', false],     // ん não é usado em placa
    ['仮 12345', false],
    ['ABC-1234', false],             // placa brasileira
  ])('%s', (entrada, esperado) => expect(parecePlacaJaponesa(entrada)).toBe(esperado));
});
```

Mais os casos do **Foco de revisão 2**: `''`, `'　'`, `'%'`, `'_'` e um texto de 10 000
caracteres não lançam exceção em nenhuma das cinco funções.

- [ ] **Passo 2: rodar e ver falhar**

Rode: `pnpm --filter backend test forma-normalizada`
Esperado: FALHA, módulo não encontrado.

- [ ] **Passo 3: implementar as cinco funções**

A normalização é sobre a forma Unicode NFKC, que já resolve largura total e kana de meia largura;
o que sobra é retirar espaço e separador, pôr latino em maiúscula e, só em `normalizarTexto`,
converter hiragana em katakana somando `0x60` ao ponto de código no bloco `\u3041`–`\u3096`.

`parecePlacaJaponesa` confere, sobre a forma normalizada, o que o DOC-03 §4 define — e **o DOC-03
é a autoridade, não este parágrafo**: região de um ou mais caracteres que não sejam algarismo nem
letra latina; classificação de um a três caracteres, o primeiro algarismo e os demais algarismo ou
letra de `ACFHKLMPXY`; a posição do uso com um hiragana fora de `お`, `し`, `へ`, `ん` **ou** uma
letra latina; e de um a quatro algarismos. A heurística erra para o lado de aceitar.

- [ ] **Passo 4: rodar e ver passar**

Rode: `pnpm --filter backend test forma-normalizada`
Esperado: PASSA, zero pulados.

- [ ] **Passo 5: commit**

```bash
git add apps/backend/src/comum/forma-normalizada.ts apps/backend/src/comum/forma-normalizada.spec.ts
git commit -m "forma normalizada de texto e heurística de placa japonesa"
```

---

### Task 2: Migração 0003 — papel do usuário

**Arquivos:**
- Criar: `apps/backend/migracoes/0003_papel_do_usuario.sql`
- Modificar: `apps/backend/src/seguranca/cadastro-de-usuario.ts`, `apps/backend/src/seguranca/declaracoes.ts` (só para exportar o tipo `Papel`)
- Teste: `apps/backend/test/integracao/migracoes.spec.ts` (caso novo), `apps/backend/test/integracao/cadastro-de-usuario.spec.ts` (novo)

**Interfaces:**
- Consome: o migrador `aplicarMigracoes(pool, { pasta, registrar? })` da FND-1, sem alteração.
- Produz: coluna `plataforma.usuario.papel`, e o tipo `Papel = 'dono' | 'mecanico'` exportado de
  `apps/backend/src/seguranca/declaracoes.ts` (a Task 3 o consome).

- [ ] **Passo 1: escrever o teste que falha**

- `papel é obrigatório e restrito`: inserir usuário com `papel` fora de `('dono','mecanico')` é
  recusado pelo banco.
- `o primeiro usuário da oficina nasce dono`: cadastrar o primeiro usuário de uma oficina grava
  `papel = 'dono'`, mesmo que a chamada peça mecânico.
- `o segundo usuário nasce com o papel pedido`.
- `a coluna não tem valor padrão`: `information_schema.columns.column_default` é nulo, para que
  cadastro novo seja obrigado a declarar o papel.

- [ ] **Passo 2: rodar e ver falhar**

Rode: `pnpm --filter backend test:integration cadastro-de-usuario`
Esperado: FALHA, coluna `papel` não existe.

- [ ] **Passo 3: escrever a migração**

`alter table plataforma.usuario add column papel text not null default 'dono' check (papel in ('dono', 'mecanico'))`,
seguido de `alter column papel drop default`. O padrão existe só para a linha que já estiver
gravada — que é, por definição, o primeiro usuário de uma oficina — e sai em seguida.

A migração não mexe na política RLS de `plataforma.usuario`, que já é estrita.

- [ ] **Passo 4: fazer o primeiro usuário nascer dono**

Em `cadastro-de-usuario.ts`, dentro da mesma transação do cadastro: se a oficina ainda não tem
usuário, grava `dono` qualquer que seja o papel pedido. Consulta como texto, dentro da unidade de
trabalho (proibição 13).

- [ ] **Passo 5: rodar e ver passar**

Rode: `pnpm --filter backend test:integration cadastro-de-usuario migracoes`
Esperado: PASSA, zero pulados.

- [ ] **Passo 6: commit**

---

### Task 3: Guarda lendo o papel no banco e exigência de papel por rota

**Arquivos:**
- Modificar: `apps/backend/src/seguranca/declaracoes.ts`, `apps/backend/src/seguranca/guarda-de-acesso.ts`
- Teste: `apps/backend/test/integracao/guarda-de-acesso.spec.ts` (novo)

**Interfaces:**
- Consome: `Papel` da Task 2; `UnidadeDeTrabalho` e `contextoDoAcesso(acesso)` já existentes.
- Produz: `Autenticada(exigePapel?: Papel)`. Sem argumento, exige só token válido; com `'dono'`,
  recusa o mecânico. `DeclaracaoDeAcesso` ganha o campo `exigePapel?: Papel`.

- [ ] **Passo 1: escrever o teste que falha**

```gherkin
Cenário: mecânico recusado em rota de dono
Cenário: dono aceito na mesma rota
Cenário: rota sem exigência de papel aceita os dois
Cenário: usuário cujo registro sumiu do banco é recusado
Cenário: a leitura do papel acontece dentro do contexto de oficina
```

O último se prova desligando o contexto: a consulta do papel **falha**, e a guarda nega. Prova que
a leitura não escapou da unidade de trabalho.

E o **Foco de revisão 3**: um teste que varre as rotas registradas no Nest e falha se alguma rota
de escrita em cliente ou veículo não declarar papel. Enquanto essas rotas não existirem, o teste
vale sobre as rotas já registradas e passa a cobrir as novas sozinho.

- [ ] **Passo 2: rodar e ver falhar**

Rode: `pnpm --filter backend test:integration guarda-de-acesso`
Esperado: FALHA, `Autenticada` não aceita argumento.

- [ ] **Passo 3: tornar a guarda assíncrona e fazê-la ler o papel**

`canActivate` passa a devolver `Promise<boolean>`. Depois de validar o token, abre a unidade de
trabalho com `contextoDoAcesso(acesso)` e lê o papel por consulta em texto. Papel ausente, usuário
inexistente ou consulta que falha: nega.

Atualizar o comentário do topo de `declaracoes.ts`, que ainda diz que a permissão está em aberto
na LACUNA-012 e que todo usuário vê tudo. Fechada pelo ADR-0020.

- [ ] **Passo 4: rodar e ver passar**
- [ ] **Passo 5: commit**

---

### Task 4: Sessão em cookie HttpOnly com renovação

**Arquivos:**
- Modificar: `apps/backend/src/seguranca/autenticacao.controller.ts`, `autenticacao.service.ts`, `guarda-de-acesso.ts`, `apps/frontend/src/servidor/repassar-entrada.ts`, `apps/frontend/src/entrada/entrar.ts`
- Teste: `apps/backend/test/integracao/autenticacao.spec.ts`, `apps/frontend/src/servidor/repassar-entrada.spec.ts`

**Herdado da Task 3, que mexeu no mesmo arquivo:** `Reflector` **saiu** do construtor de
`guarda-de-acesso.ts`. A guarda passou a ler a declaração de rota por `declaracaoDeAcesso(funcao)`,
que só devolve a declaração se o objeto nasceu em `@Autenticada` ou `@Publica` — procedência por
identidade, não por forma, porque `SetMetadata` cru com a chave de acesso abria rota com cara de
protegida. Não reintroduza `Reflector` para ler acesso; se precisar de metadado de outra natureza,
leia por outro caminho.

**Interfaces:**
- Consome: `emitirTokenDeAcesso`, `lerTokenDeAcesso`, `VALIDADE_DO_ACESSO_SEGUNDOS`.
- Produz: cookie `oficina_sessao`, e a rota `POST /autenticacao/renovar`. `SessaoAberta` deixa de
  trazer `tokenDeAcesso`; mantém `expiraEmSegundos` e `idioma`, que a tela usa.

- [ ] **Passo 1: escrever o teste que falha**

- `a entrada devolve o token em cookie, não no corpo`: a resposta tem `Set-Cookie` com
  `HttpOnly`, `Secure`, `SameSite=Strict` e `Path=/`, e o corpo **não** contém o token.
- `a guarda aceita o token vindo do cookie`.
- `renovar devolve cookie novo e prazo novo`, e **exige** cookie válido.
- `renovar com cookie expirado é recusado com 401`.
- **Foco de revisão 1:** pedido com `Origin` de outro sítio é recusado antes de qualquer trabalho,
  em `renovar` e em `entrar`. Pedido sem `Origin` (navegação direta) continua aceito, porque o
  cookie é `SameSite=Strict` e não acompanha pedido de outra página.

- [ ] **Passo 2: rodar e ver falhar**
- [ ] **Passo 3: emitir e ler o cookie**

O cookie é escrito pela API e repassado pelo servidor do frontend. `Secure` sai só quando o
ambiente é de desenvolvimento, e a decisão vem da configuração tipada, não de `process.env` solto.

- [ ] **Passo 4: conferir a origem**

Em `repassar-entrada.ts` e nas duas rotas, recusar quando `Origin` existe e não é a origem
esperada, que vem da configuração. O teto de 4096 bytes do corpo, já implantado, continua valendo.

- [ ] **Passo 5: tirar o token da memória da aba**

`entrar.ts` e a tela param de guardar o token; a sessão passa a viver no cookie. O que sobra no
cliente é só o prazo, para a tela saber quando pedir renovação.

- [ ] **Passo 6: rodar e ver passar**
- [ ] **Passo 7: commit**

Fecha a LACUNA-018 e a parte de renovação da LACUNA-017. A revogação continua aberta: sem registro
de sessão no banco, token roubado vale até expirar. Anotar `[DEBITO: revogação de token — sessão
de endurecimento da entrada]`.

---

### Task 5: Migração 0004 — cliente e veículo

**Arquivos:**
- Criar: `apps/backend/migracoes/0004_cliente_e_veiculo.sql`
- Modificar: `apps/backend/src/banco/contrato-de-tabelas.ts`
- Teste: `apps/backend/test/integracao/contrato-de-tabelas.spec.ts`, `apps/backend/test/integracao/isolamento-das-tabelas.spec.ts`

**Herança vermelha, medida por simulação na Task 2: três arquivos, 18 casos.** Declarar as duas
tabelas no contrato quebra, sem que nenhum deles tenha defeito — todos supõem o número de tabelas
que era verdade na FND-2. Arrumar os três é trabalho desta tarefa:

| Arquivo | Casos | Por quê |
| --- | --- | --- |
| `contrato-de-tabelas.spec.ts:67` | 1 | "as quatro tabelas desta migração existem e são as de dado de oficina do contrato" compara a lista do contrato com as quatro da `0002` |
| `isolamento-das-tabelas.spec.ts` | 16 | premissas em `:192` e `:199`, mais os casos de com contexto, sem contexto e `FORCE`, que passam a existir para cada tabela nova |
| `subida-da-api.spec.ts:296,310` | 2 | esperam a mensagem `'é dono de plataforma.'`, e a mensagem cita o primeiro objeto em ordem alfabética, que passa a ser `oficina.cliente` |

Cada um tem de continuar afirmando o que afirmava — que o contrato e o banco batem, que a tabela
nova isola por oficina, que a subida recusa papel privilegiado — e não virar lista frouxa para
ficar verde.

**Migração sobre banco povoado:** a Task 2 repôs essa rede em `migracoes.spec.ts`, em dois blocos —
um que prende o migrador com migrações de ensaio, e outro que aplica a **pasta real inteira** sobre
um banco semeado com oficina, usuário, assinatura e auditoria, afirmando só que não falha e que as
linhas continuam lá. A `0004` desta tarefa passa por esse segundo bloco automaticamente.

**Armadilha apontada na re-revisão da Task 2, não medida:** o teste migra como **superusuário**, que
ignora RLS. Em produção o migrador é o dono do banco, não superusuário (ADR-0013, PostgreSQL
gerenciado), e `FORCE ROW LEVEL SECURITY` aplica a política **também ao dono da tabela**. Então um
`update` de preenchimento numa migração, sobre tabela com RLS forçado e sem contexto de oficina
definido, **passa no teste e falha em produção**. A `0004` desta tarefa cria tabela nova e não
precisa preencher nada; se em algum momento precisar, o preenchimento vem antes de ligar o `FORCE`,
ou dentro de contexto. Vale conferir ao escrever.

**O que esta tarefa acrescenta a ele:** o bloco só semeia o que existe na `0002`. Depois que
`oficina.cliente` e `oficina.veiculo` existirem, a semeadura precisa incluí-las, senão uma migração
futura que quebre sobre `oficina.cliente` povoada não é acusada. Uma linha na semeadura, e é
condição desta tarefa.

**Interfaces:**
- Produz: `oficina.cliente` e `oficina.veiculo`, e as duas entradas novas em
  `CONTRATO_DE_TABELAS` com `isolamento: 'empresa_id'` e privilégios `['SELECT','INSERT','UPDATE']`
  para `oficina_app` — **sem `DELETE`**, porque apagar não existe nesta sessão.

- [ ] **Passo 1: escrever o teste que falha**

- O contrato de tabelas não acusa nenhuma tabela sem RLS forçado, política permissiva, coluna de
  oficina ausente, concessão fora do contrato ou coluna em ponto flutuante.
- Isolamento: oficina A não enxerga cliente nem veículo da oficina B; sem contexto, a consulta
  **falha**.
- `oficina_app` não tem `DELETE` em `oficina.cliente` nem em `oficina.veiculo`.
- **Foco de revisão 5:** duas inserções simultâneas da mesma placa normalizada na mesma oficina —
  uma passa, a outra é recusada pelo índice único.
- O vencimento do shaken é `date`: `information_schema.columns.data_type` é `date`, não
  `timestamp`.

- [ ] **Passo 2: rodar e ver falhar**
- [ ] **Passo 3: escrever a migração**

Ambas as tabelas com `empresa_id uuid not null`, RLS `ENABLE` + `FORCE` e a política estrita, no
molde exato da `0002`. Colunas de forma normalizada (`nome_normalizado`, `leitura_normalizada`,
`telefone_normalizado`, `placa_normalizada`) gravadas pela aplicação, porque a normalização de
kana não existe no PostgreSQL sem extensão.

Índices: único em `(empresa_id, placa_normalizada)`; de busca em `(empresa_id, nome_normalizado)`,
`(empresa_id, leitura_normalizada)` e `(empresa_id, telefone_normalizado)`.

**Esta migração também corrige o formato de ID de requisito, apurado na Task 3.** Alargar a
validação em `comum/erro.ts` não bastou: o formato é conferido em mais dois lugares, e o segundo é
o banco. `transacao.auditar` com `requisito: 'RN-02-009'` ainda lança, e alargar só a aplicação
troca recusa limpa por `new row for relation "auditoria" violates check constraint
"auditoria_requisito_check"` — medido na Task 3. Então a `0004` troca a restrição
`auditoria_requisito_check` da migração `0002` pelo formato alargado, e a mesma tarefa alarga
`ehRequisito` em `banco/unidade-de-trabalho.ts:51`, que já está exportado de `erro.ts` com
`[DEBITO]` no comentário. **A Task 6 cita `RN-02-xxx` em auditoria o tempo todo; sem isto ela
quebra no banco.** A restrição nova aceita o mesmo que `erro.ts` passou a aceitar: sigla em
maiúsculas ou exatamente dois algarismos no trecho do meio.

`oficina.cliente` leva `unique (empresa_id, id)`, no molde de `plataforma.usuario`, e
`oficina.veiculo` referencia `(empresa_id, cliente_id)` contra essa restrição. Chave estrangeira
só em `cliente_id` deixaria ligar veículo de uma oficina a cliente de outra, que é a RG-001
furada por dentro.

- [ ] **Passo 4: rodar e ver passar**
- [ ] **Passo 5: commit**

---

### Task 6: Backend do cliente

**Arquivos:**
- Criar: `apps/backend/src/cadastro/cliente.service.ts`, `cliente.controller.ts`, `cliente.module.ts`, `cliente.repositorio.ts`
- Teste: `apps/backend/test/integracao/cliente.spec.ts` (novo)

**Interfaces:**
- Consome: Task 1 (normalização), Task 3 (`Autenticada('dono')`), Task 5 (tabelas), `UnidadeDeTrabalho`.
- Produz: `POST /clientes`, `PATCH /clientes/:id`, `GET /clientes?busca=`, `GET /clientes/:id`,
  `POST /clientes/:id/arquivar` e `POST /clientes/:id/desarquivar` (as duas últimas com
  `Autenticada('dono')`).

**Três fatos medidos na Task 5, que esta tarefa e a Task 8 precisam:**

1. **Nomes de restrição para traduzir erro do banco em erro de negócio:**
   `veiculo_placa_unica_por_oficina` (`23505`) e `veiculo_cliente_da_mesma_oficina` (`23503`).
2. **O driver devolve `date` como `Date` do JavaScript à meia-noite local.** Para a RG-004, leia
   `vencimento_shaken::text` — ler como `Date` reintroduz fuso onde a regra manda não ter.
3. **`pool.query` descarta a conexão quando a consulta falha.** Teste de "conexão reaproveitada" com
   várias consultas precisa segurar a conexão com `pool.connect()`, senão testa outra coisa.

**Regra de teste apurada na Task 4, que vale para esta tarefa:** byte fora do ASCII em cabeçalho se
testa com **pedido cru** (`http.request`), nunca com `supertest`. O supertest **reescreve** o byte
antes de mandar: na Task 4 um caso de cookie com espaço inquebrável passou verde contra o código
ainda defeituoso. Teste cujo próprio cliente limpa o ataque é falso verde, e nesta tarefa há busca
com texto de usuário indo em consulta — vale lembrar.

**Duas coisas herdadas da Task 3, para quem escrever as primeiras rotas autenticadas do sistema:**

1. A declaração de acesso é **presa à função exata** por um `WeakMap`. Decorador que embrulhe o
   método tem de ficar **abaixo** de `@Autenticada`; por cima, a rota fica sem declaração e responde
   403. É falha fechada, mas quem não souber perde tempo.
2. A varredura de rotas pode mostrar **falso verde**: ela lê `prototipo[nome]` e a guarda atende
   `getHandler()`. Qualquer coisa que faça o Nest atender função diferente da do protótipo — um
   `bind` no construtor, por exemplo — deixa a rota em 403 com a varredura dizendo que está certa.
   Se uma rota recusar sem motivo aparente, é o primeiro lugar a olhar.

- [ ] **Passo 1: escrever o teste que falha**

Os treze cenários do DOC-02 §5, transcritos literalmente pela skill `testes-gherkin`. Mais o
**Foco de revisão 4**: cliente arquivado não aparece no aviso de duplicata nem na contagem de
veículos. E o **Foco de revisão 2** aplicado à rota: `busca=%`, `busca=_`, busca vazia e busca de
10 000 caracteres não derrubam a rota nem devolvem a tabela inteira.

- [ ] **Passo 2: rodar e ver falhar**
- [ ] **Passo 3: implementar**

Toda consulta em texto, dentro da unidade de trabalho. O `LIKE` da busca escapa `%` e `_` da
entrada. Nenhuma rota de `DELETE`.

**Antes de citar regra de módulo em erro ou auditoria:** `ErroDeNegocio` e `Transacao.auditar`
recusam `RN-02-009` e todo `RN-02-xxx`, porque a validação em `apps/backend/src/comum/erro.ts:47`
é `/^(RG|RN|RF|RNF)-([A-Z]+-)?\d{3}$/` e o trecho do meio só aceita letra. Apurado na Task 3 e
conferido. Alargue para aceitar também algarismo no trecho do meio, com teste que afirme que
`RN-02-009` e `RN-03-011` passam e que lixo continua recusado. O esquema de ID fica como está: é
`RN-<número do módulo>-NNN` em 25 regras já escritas, e mudá-lo custaria reescrever os dois
documentos.

- [ ] **Passo 4: rodar e ver passar**
- [ ] **Passo 5: commit**

---

### Task 7: Frontend do cliente

> **Reescrita em 22/12/2026 por duas decisões do dono do projeto.** O **ADR-0022** tirou o campo de
> leitura do cadastro e a interface em japonês. O **ADR-0023** mandou construir **o balcão primeiro**,
> com a barra lateral do `telas-e-navegacao.md`, e deixar o celular responsivo sem otimizar. As telas
> da primeira entrega nasceram estreitas e precisam de retrabalho de layout.

**Cuidado com o `lint`:** `pnpm --filter frontend lint` roda **só o `tsc`**. A conferência de
formatação existe **apenas na raiz**, em `pnpm lint`, que é `pnpm -r run lint` mais
`prettier --check`. Nesta sessão vários "lint limpo" foram reportados depois de rodar só o do
pacote, e 16 arquivos ficaram fora de formato. **Rode `pnpm lint` na raiz.**

**Acrescentado em 22/12/2026, por decisão do controlador:** a tarefa inclui **sair da sessão** —
rota `POST /autenticacao/sair` que expira o cookie, e o botão na barra lateral. Veio como
`[DEBITO]` honesto do implementador, mas a proibição 14 não deixa adiá-lo: balcão com máquina
compartilhada e sessão de 12 horas, e sem sair não se troca de pessoa. **Limite a declarar:** a
sessão não tem registro no servidor, então sair limpa o cookie e **não** invalida token já copiado.

**Os passos abaixo ficaram desatualizados** e não foram reescritos linha a linha: onde eles pedirem
`leitura`, `CLI_LEITURA_*`, "nos dois idiomas" ou "pt-BR e ja", **vale o cabeçalho acima**, não o
passo. Apontado pela revisão (M-7). Os passos ficam como foram escritos, para o histórico da
tarefa; o cabeçalho é a instrução.

**Arquivos:**
- Criar: `apps/frontend/src/app/clientes/page.tsx`, `lista-de-clientes.tsx`, `ficha-do-cliente.tsx`, `formulario-de-cliente.tsx`
- Modificar: `apps/frontend/src/i18n/textos.ts`
- Teste: `apps/frontend/src/app/clientes/lista-de-clientes.spec.tsx`, `formulario-de-cliente.spec.tsx`

**Interfaces:**
- Consome: as rotas da Task 6; `textos()` e `formato` do i18n da FND-2.
- Produz: a rota `/clientes`, para onde a entrada passa a levar (DOC-02 §6).

**Cinco heranças da Task 4, todas de tela:**

1. **A sessão cai 12 horas depois da entrada, no meio do que a pessoa estiver fazendo.** A tela tem
   de avisar **antes** e não perder o que foi digitado. É o balcão às 20h com uma ordem de serviço
   pela metade.
2. **Não existe rota de sair**, e a página não apaga cookie `HttpOnly`. Num celular compartilhado no
   balcão, fechar a aba não encerra mais a sessão. A rota é do backend, o botão é daqui — se a rota
   não existir ainda, abra `[DEBITO]` e não finja que sair funciona.
3. **A conferência de origem é por rota, não por construção.** Toda rota do frontend que leve o
   cookie à API tem de conferir a origem e repassar o cabeçalho. Sem o repasse, a conferência da API
   fica **cega** para aquela rota — é furo silencioso, não erro visível.
4. **`renovar` devolve só o prazo, sem idioma.** Aba recarregada não sabe o idioma do usuário. Ou a
   tela busca, ou a rota passa a devolver.
5. Os códigos `SEG_*` precisam de texto nos dois idiomas, como já está escrito abaixo.

- [ ] **Passo 1: escrever o teste que falha**

- A lista mostra nome, leitura, telefone e a contagem de veículos, e **não** mostra identificador
  interno (RG-010) nem cliente arquivado.
- O botão de arquivar não aparece para o mecânico.
- **Não existe botão de apagar em lugar nenhum da tela** (RN-02-007).
- O aviso de duplicata aparece como texto.
- O teste `sem-texto-fixo.spec.ts`, já existente, continua passando: nenhuma string nova fixa no
  código (RG-008).
- **Os códigos do cadastro têm texto nos dois idiomas**, da Task 6: `CLI_NOME_OBRIGATORIO`,
  `CLI_NOME_SO_SEPARADOR`, `CLI_LEITURA_SO_KANA`, `CLI_LEITURA_SO_SEPARADOR`,
  `CLI_TELEFONE_SO_SEPARADOR`, `CLI_NAO_ENCONTRADO`, `API_DADO_INVALIDO`.
- **A lista avisa quando foi cortada.** A resposta vem `{ clientes, cortada }`; com `cortada`
  verdadeiro, a tela tem de dizer que há mais e que o resto se acha procurando — senão o balcão
  conclui que aqueles são todos os clientes.
- **`?arquivados=incluir` só se oferece ao dono.** O mecânico que pedir recebe resposta idêntica à
  de quem não pediu, então o botão não pode aparecer para ele.
- **O formulário limita o tamanho dos campos** — nome 200, leitura 200, telefone 50, observação
  2000. Acima disso a API responde 400 genérico, **sem dizer qual campo**, então quem digitar 300
  caracteres no nome não descobre por quê. Limitar no campo é mais barato que melhorar o erro.
- **Os códigos de erro da guarda têm texto nos dois idiomas.** O frontend não traduz nenhum código
  `SEG_*` hoje, e a Task 3 fez `SEG_SEM_PERMISSAO` passar a aparecer para mecânico de verdade, além
  de criar `SEG_PAPEL_INVALIDO`. Código de erro sem tradução vira código cru na tela do balcão, que
  é a RG-008 furada onde mais incomoda. Cubra também `SEG_NAO_AUTENTICADO`.

- [ ] **Passo 2: rodar e ver falhar**
- [ ] **Passo 3: implementar as telas e os textos em pt-BR e ja**
- [ ] **Passo 4: rodar e ver passar**
- [ ] **Passo 5: commit**

**Fim da CAD-1A.** Bateria completa duas vezes, relatório em
`docs/relatorios/SESSAO-CAD-1A-relatorio.md`, pull request.

---

### Task 8: Backend do veículo

> **Herança da CAD-1A, escrita em 23/12/2026.** Os passos abaixo foram escritos antes da CAD-1A e não
> sabem o que ela decidiu. Onde divergirem deste bloco, **vale este bloco**.
>
> 1. **A marca da sessão (ADR-0026) vale para todo pedido que grava.** Toda rota de veículo que não
>    seja `GET` ou `HEAD` já nasce exigindo o cabeçalho da marca, e **recusa por omissão** — sem
>    cabeçalho é 401 com `SEG_SESSAO_NAO_CONFERE`, não 200. Isto é o que fecha o furo entre oficinas:
>    aba esquecida não grava veículo na oficina de quem entrou. **Não reimplemente**: a guarda já faz,
>    e o que você tem de provar é que nenhuma rota nova escapou.
> 2. **Nada de campo de leitura em kana** (ADR-0022). Mas **a placa com kana fica**: ela tem kana no
>    meio por lei, e a normalização de largura total também fica — é sobre o teclado ser japonês, não
>    sobre o cliente ser japonês.
> 3. **`RG-002` `[INVIOLÁVEL]`: ano e quilometragem são inteiros.** Ponto flutuante em medida é
>    proibido, e a proibição 6 do `CLAUDE.md` repete para quilometragem.
> 4. **`RN-03-003` `[INVIOLÁVEL]`: placa é única por oficina, sobre a forma normalizada.** O **Foco de
>    revisão 5** diz onde isso quebra: dois cadastros simultâneos passam juntos pela conferência em
>    aplicação, e **só o índice único segura** — e só se ele for sobre a forma normalizada, não sobre a
>    coluna crua. Prove com gravação concorrente, não com dois pedidos em sequência.
> 5. **Toda rota declara o papel, e rota nova sem teste de recusa do mecânico é defeito** (ADR-0020).
>    Arquivar e desarquivar são só do dono. A CAD-1A mediu ~60 rotas de ataque na guarda; não a
>    reescreva, só não abra buraco.
> 6. **`[INVIOLÁVEL]`: apagar não existe.** Rota, serviço ou SQL de `delete` em veículo é defeito.
>    Remover da operação é arquivar.
> 7. **Teste de integração mora em `apps/backend/test/integracao/`.** Teste em `src/` cai na bateria de
>    unidade e **passa sem nunca tocar o PostgreSQL** — isto custou uma tarefa inteira na CAD-1A.
> 8. **`pnpm lint` na raiz.** `pnpm --filter backend lint` roda só o `tsc`; a conferência de formatação
>    existe apenas na raiz. Dezesseis arquivos ficaram fora de formato na CAD-1A por causa disso.
> 9. **Arquivado não volta pela porta dos fundos** (Foco de revisão 4): a contagem de veículos do
>    cliente e o vínculo com cliente arquivado.

**Arquivos:**
- Criar: `apps/backend/src/cadastro/veiculo.service.ts`, `veiculo.controller.ts`, `veiculo.repositorio.ts`
- Modificar: `apps/backend/src/cadastro/cliente.module.ts`
- Teste: `apps/backend/test/integracao/veiculo.spec.ts` (novo)

**Interfaces:**
- Consome: Task 1, Task 3, Task 5, e o repositório de cliente da Task 6.
- Produz: `POST /veiculos`, `PATCH /veiculos/:id`, `GET /veiculos?busca=`, `GET /veiculos/:id`,
  `POST /veiculos/:id/arquivar`, `POST /veiculos/:id/desarquivar` (as duas últimas só para o dono),
  e no corpo da resposta de gravação a lista de avisos (placa estranha, quilometragem menor).

- [ ] **Passo 1: escrever o teste que falha**

Os quinze cenários do DOC-03 §5, literalmente. "Vencido" se apura contra a data de hoje em JST, e
o teste fixa a data para não depender do dia em que roda.

- [ ] **Passo 2 a 5:** falhar, implementar, passar, commit.

---

### Task 9: Frontend do veículo

> **Herança da CAD-1A, escrita em 23/12/2026.** Vale sobre os passos abaixo.
>
> 1. **O balcão primeiro (ADR-0023).** Tela grande, com a barra lateral que já existe em
>    `apps/frontend/src/app/navegacao.ts` — acrescentar Veículos é **uma linha** nela, e há teste que
>    reprova entrada apontando para página que não existe. Celular responsivo, **sem otimizar**.
> 2. **Interface só em português** (ADR-0022). A máquina de i18n fica; dicionário japonês não existe.
>    **Texto de ajuda da placa pode dizer "kana"** — o teste que proibia essa palavra foi restrito às
>    chaves de cliente justamente para não travar esta tarefa.
> 3. **A orquestração não mora no componente.** A CAD-1A tirou a da tela de cliente para
>    `apps/frontend/src/clientes/controle-do-painel.ts`, um objeto comum com rede, relógio e navegação
>    injetados, porque **a bateria não tem navegador e teste nenhum chegava à lógica dentro do
>    componente**. Siga o mesmo desenho; há três testes que reprovam lógica voltando para o componente.
> 4. **A sessão nova começa limpa, e a marca nunca é trocada** (ADR-0026). O rascunho de veículo
>    digitado sob uma sessão nunca é gravado sob outra, e a aba esquecida para de mostrar ao voltar o
>    foco ou em até 15 s. O caminho existe — reúse `estado-do-painel.ts`, não reinvente.
> 5. **`RG-011`: "vencido" sai em texto, nunca só em cor.** E a janela de 90/60/30 dias é DOC-06, não
>    esta tarefa.
> 6. **`RG-008`: nenhuma string de interface fixa no código**, inclusive aviso e mensagem de erro.
>    Layout novo é onde texto solto aparece: rótulo de coluna, lista vazia, carregando, erro.
> 7. **Sem botão de apagar.** E a lista que falha mostra "Tentar de novo", não cartão branco vazio.
> 8. **`pnpm lint` na raiz**, e ensaio no Chrome contra a API e o PostgreSQL reais, como as duas
>    tarefas anteriores.
>
> **Acrescentado em 23/12/2026, depois da Task 8:**
>
> 9. **ADR-0027 (Aceito): o mecânico não vê o cliente arquivado na lista de veículos.** A API já
>    resolve — para quem não é dono vem `cliente {id: null, nome: null, arquivado: true}`. A tela
>    **mostra em texto** que o cliente está arquivado, pela `RG-008` (nada fixo no código) e pela
>    `RG-011` (nunca só cor). **Ao abrir o veículo** o nome vem, para os dois papéis. A coluna do dono
>    tem, portanto, **dois estados** para o mecânico. Não invente máscara na tela: ela já vem pronta.
> 10. **`RG-002` de ponta a ponta é desta tarefa, e tem armadilha medida.** A API só aceita número
>    JSON, e trata `null` como "limpar". Medido na revisão da Task 8: `Number('82000,5')` vira `NaN`,
>    que o JSON grava como `null`, e o `PATCH` **apagaria a quilometragem respondendo 200**. Teclado
>    brasileiro e planilha produzem `82.000,5` o tempo todo. **A conversão de texto em número é
>    requisito desta tarefa**, com teste: vírgula decimal, ponto de milhar, campo vazio, espaço, e
>    texto que não é número — nenhum deles pode virar `null` por acidente. Limpar de propósito é outra
>    coisa, e tem de ser explícito.
> 11. **LACUNA-023 — achar veículo arquivado para desarquivar.** O parâmetro `arquivados` em
>    `/veiculos` foi deixado **livre** de propósito para isto (hoje dá 400); a busca por nome de
>    cliente arquivado usa `cliente_arquivado=incluir`. Se a tela precisar do filtro, **pare e
>    pergunte**: é decisão do dono, e a lacuna descreve as opções.
> 12. **Os veículos de um cliente** vêm de `GET /veiculos?cliente=<id>`, criada na Task 8 — **não**
>    de `?busca=<nome>`, que erra com homônimo e esbarra no teto de 200.

**Arquivos:**
- Criar: `apps/frontend/src/app/veiculos/page.tsx`, `lista-de-veiculos.tsx`, `ficha-do-veiculo.tsx`, `formulario-de-veiculo.tsx`
- Modificar: `apps/frontend/src/i18n/textos.ts`, `ficha-do-cliente.tsx` (lista de veículos do cliente)
- Teste: `apps/frontend/src/app/veiculos/lista-de-veiculos.spec.tsx`, `formulario-de-veiculo.spec.tsx`

**Interfaces:**
- Consome: as rotas da Task 8.
- Produz: a rota `/veiculos`.

- [ ] **Passo 1: escrever o teste que falha**

- A lista mostra placa como foi digitada, modelo, cliente e a data do vencimento, com "vencido" em
  **texto** (RG-011), e não mostra a janela de 90/60/30 dias, que é DOC-06.
- O aviso de placa estranha aparece em texto e **não** impede gravar.
- **Foco de revisão 4:** o seletor de cliente do cadastro de veículo não oferece cliente
  arquivado.
- Sem botão de apagar.

- [ ] **Passo 2 a 5:** falhar, implementar, passar, commit.

**Fim da CAD-1B.** Relatório em `docs/relatorios/SESSAO-CAD-1B-relatorio.md`, pull request.
