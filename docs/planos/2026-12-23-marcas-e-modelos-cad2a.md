# Marcas e modelos (CAD-2A) — plano de implementação

> **Para executores agênticos:** SUB-SKILL OBRIGATÓRIA: use `superpowers:subagent-driven-development`
> ou `superpowers:executing-plans` para implementar este plano tarefa a tarefa. Os passos usam
> caixa de seleção (`- [ ]`) para acompanhamento.

**Objetivo:** trocar o `modelo` em texto livre do veículo por marca, modelo e motorização
cadastrados, com uma base de plataforma que sugere, o acréscimo de cada oficina que nenhuma outra
enxerga, e a tela em que o dono renomeia e arquiva.

**Arquitetura:** dois conjuntos de tabelas que nunca se misturam (DOC-10 §3.1). A **base** mora em
`plataforma`, sem coluna de oficina e sem política, e a aplicação **não tem privilégio** sobre ela:
lê por função, como já faz com `plataforma.localizar_login` (ADR-0032). O **catálogo da oficina**
mora em `oficina`, com RLS estrita. A ponte é a **adoção**: o veículo aponta só para linha da
oficina, e nome que casa com a base nasce na oficina com a grafia da base. Unicidade é do índice
único sobre a forma normalizada; "criar se não existe" é `insert ... on conflict do nothing`, nunca
conferência antes de gravar.

**Stack:** a mesma da fundação. Nenhuma dependência nova. Sem Redis.

**Especificação:** `docs/04-requisitos/modulos/doc-10-marcas-e-modelos.md` (DOC-10 — **a
autoridade deste plano**: onde um passo divergir dela, vale ela),
`docs/04-requisitos/00-documento-mestre.md` (DOC-00, vence sobre tudo) e
`docs/04-requisitos/modulos/doc-03-veiculos.md` (o módulo migrado). Decisões: ADR-0030 (Aceita),
ADR-0032 (Aceita em 23/12/2026), ADR-0020, ADR-0023, ADR-0026, ADR-0028.

**Divisão:** esta sessão é a **CAD-2A**. Os **documentos técnicos** são a **CAD-2B** e não têm
tarefa aqui: nada de `documento_tecnico`, de `bytea`, de envio de arquivo, de teto de espaço, nem
do bloco "Anotações da oficina" na ficha. Ficam para a CAD-2B as RN-10-021 a RN-10-034, a
RN-10-038, a primeira metade da RN-10-036 e os dezesseis cenários de documento. **A CAD-2B depende
do ADR-0029 e do ADR-0031, ambos Aceitos em 23/12/2026** — o que ela ainda espera é a medição
o 0031 — e da LACUNA-028 (HEIC), que é medição.

**Branch:** `sessao/cad-2a`, aberta da `main` depois do merge da CAD-1B. Relatório em
`docs/relatorios/SESSAO-CAD-2A-relatorio.md`.

## Antes de despachar — do controlador, não do implementador

Três coisas que este plano **não** pode resolver sozinho (proibição 13 do `CLAUDE.md`: decisão que
o dono não afirmou não é marcada como aceita):

1. ~~O ADR-0032 está como Proposta.~~ **Afirmado pelo dono em 23/12/2026; o portão abriu.** As Tasks 2 e 3 o implementam. **Nenhuma delas começava antes
   de ele estar Aceita em `docs/03-decisoes`.** Se o dono recusar, a Task 2 muda (a aplicação
   passaria a ter `select` direto na base) e este plano volta para revisão naquele ponto.
2. `[CONFLITO: DOC-10 RN-10-002 e P17 vs ADR-0032]` — a RN-10-002 diz "a aplicação recebe só
   `select`" na base; o ADR-0032 diz **privilégio nenhum**, leitura por função. O plano segue o
   ADR-0032, que é mais estrito e mantém inteiro o que a regra tem de `[INVIOLÁVEL]`: sem dado de
   oficina, sem política, sem escrita pela aplicação. A frase do DOC-10 precisa ser acertada quando
   o ADR for afirmado.
3. **O cabeçalho do DOC-10 ainda diz "Rascunho para revisão"** e que nenhuma das dezessete
   premissas foi afirmada; o DOC-00 §2 repete o estado. A aprovação de 23/12/2026 precisa estar
   escrita lá antes do relatório desta sessão citar a especificação como aprovada.

## Onde moram os testes

Teste de integração vive em `apps/backend/test/integracao/<nome>.spec.ts` — é o único lugar que a
bateria de integração inclui. Teste posto em `apps/backend/src/` cai na bateria de **unidade**, sem
banco, e **passa sem nunca ter tocado o PostgreSQL**; isso custou uma tarefa inteira na CAD-1.
Toda regra `[INVIOLÁVEL]` e toda regra de unicidade deste plano tem teste **de integração**
(DOC-10 §4.3). Teste de unidade do backend e todo teste do frontend ficam ao lado do arquivo que
testam.

A integração pede `TESTE_BANCO_URL_ADMIN` apontando para um superusuário do PostgreSQL 16. Rode
sempre pelo pacote: `pnpm --filter @oficina/backend test:integration <nome>`.

## Restrições globais

Valem para toda tarefa, sem repetição nos passos:

- `RG-001` `[INVIOLÁVEL]` Toda tabela de dado de oficina tem `empresa_id` não nulo e a política
  **estrita**, aplicada por `plataforma.aplicar_rls`. Sem `IS NULL OR`, sem `USING (true)`, sem
  `missing_ok`, `nullif` ou `coalesce`. Sem contexto, a consulta **falha**; não devolve vazio.
- **Uma tabela só, com oficina anulável para dizer "é de todos", é proibida** (RN-10-002). A base
  é de plataforma, sem política nenhuma. `[INVIOLÁVEL]`
- **Proibição 13 do DOC-00 §7:** consulta de dado de oficina vai como texto, sem nome de instrução
  preparada, dentro da unidade de trabalho. `[INVIOLÁVEL]`
- **Toda chave estrangeira entre tabelas de oficina carrega a oficina** (RN-10-004). A conferência
  de chave estrangeira não passa pela RLS. `[INVIOLÁVEL]`
- **Unicidade é do índice único no banco, inteiro e não parcial, sobre a forma normalizada**
  (RN-10-005). Conferência em aplicação antes de gravar não é a garantia e não a substitui: a
  CAD-1B mediu que ela passa nos testes em sequência e **cai na gravação concorrente**.
  `[INVIOLÁVEL]`
- **A lista sugere e nunca bloqueia** (RN-10-008). Não existe resposta "modelo não cadastrado", em
  rota nenhuma, para papel nenhum. `[INVIOLÁVEL]`
- **Apagar não existe**, para nenhum papel, em nenhuma tabela desta sessão (RN-10-019). Rota,
  serviço, concessão ou SQL de `delete` é defeito. Remover é arquivar. `[INVIOLÁVEL]`
- **Só o dono renomeia, arquiva e desarquiva** (RN-10-017, ADR-0020). Toda rota declara o papel;
  rota nova sem teste de recusa do mecânico é defeito. `[INVIOLÁVEL]`
- **O acréscimo de uma oficina nunca é visto por outra** — nem como sugestão, nem como contagem,
  nem em mensagem de erro (RN-10-011). `[INVIOLÁVEL]`
- `RG-002` `[INVIOLÁVEL]` Ano é inteiro. Ponto flutuante em medida é proibido.
- `RG-008` Nenhuma string de interface fixa no código, inclusive erro e aviso. `RG-010`
  Identificador interno não aparece na tela. `RG-011` "Arquivado" sai em texto, nunca só em cor.
- **RN-10-015:** nenhuma tela, mensagem, nome de campo ou resposta usa "compatível", "serve" ou
  "não serve". Katashiki, chassi, grade, tração e combustível **não entram**, nem como campo
  opcional (ADR-0030, proibição 15).
- **Proibição 15 do `CLAUDE.md`:** nada que uma oficina de três pessoas não usaria toda semana.
  Não há tela de administração da base, tela de motorização à parte, botão de fundir, nem
  "cadastrar novo modelo" como passo separado.
- **Reúso, nunca reinvenção:** `normalizarTexto` (`apps/backend/src/comum/forma-normalizada.ts`);
  o desenho de `apps/backend/src/cadastro/` (repositório só com SQL, serviço que valida, busca por
  `strpos` e não por `LIKE`); a guarda, que já cobra papel e a marca da sessão (ADR-0026) em todo
  pedido que grava; `controle-do-painel.ts` e `estado-do-painel.ts` no frontend.
- Código, tabelas e colunas em português do Brasil. No código o inquilino é `empresa`.
- Integração contra PostgreSQL real, sem simulação. **Zero teste pulado, em duas execuções
  seguidas.** `pnpm lint` **na raiz**: `pnpm --filter <pacote> lint` roda só o `tsc`, e a
  formatação só é conferida na raiz.

## Limites conhecidos — ditos em voz alta, e não consertados

São residuais da especificação aprovada (DOC-10 §4.1). **Nenhuma tarefa os "melhora".** Cada um é
decisão de produto que o dono não tomou; se o acerto vier, vem dele, como decisão registrada.

1. **Motorização é texto livre.** "1.5", "1.5L", "1500cc" e "1NZ" são **quatro entradas** no mesmo
   modelo, e a peça pendurada numa não acha a outra quando a CAT-1 chegar. A única dobra é a
   vírgula decimal virar ponto (Task 1). **Não invente dobramento de unidade** — tirar "L", "cc",
   converter cilindrada, igualar "turbo" e "T": nada disso. O relatório repete este limite.
2. **Acento não é dobrado.** "Citroën" e "Citroen" são duas marcas. Mudar isso mudaria a busca de
   cliente junto.
3. **Escritas diferentes não se encontram.** "Fit" e "フィット" são dois modelos; a base vem em
   alfabeto latino (ADR-0022).
4. **Erro de digitação vira linha.** "Corola" é aceito; o dono renomeia. Fundir não existe.
5. **A base nasce vazia.** O conteúdo dela é a **LACUNA-024** — quem compila, de que fonte, com que
   direito de uso —, e só o dono responde. Esta sessão entrega as tabelas, a função e a adoção,
   provadas com linhas semeadas pelo teste. **Não escreva lista de marcas em migração.** O módulo
   funciona igual com a base vazia; o que fica bloqueado é a promessa de "já vem preenchido".

## Foco de revisão

Cinco coisas que o DOC-10 implica, que nenhum cenário dele exercita, e que mordem quem usa. Cada
uma tem teste atribuído à tarefa dona do código:

1. **Trocar o modelo de um veículo que já tem motorização.** A chave do veículo para a motorização
   carrega o modelo (RN-10-004), então a motorização antiga **não pode** acompanhar o modelo novo.
   Sem tratamento, a edição mais comum do balcão — "não era Fit, era N-BOX" — vira erro 500 de
   chave estrangeira. Quem edita espera gravar, e ver a motorização que ficou. → Task 5, e o
   formulário na Task 7.
2. **A migração do veículo sobre dado que já existe.** A RN-10-020 manda falhar; nenhum cenário
   prova que ela falha **alto, com nome, e sem deixar a tabela pela metade**. Não há caso de "texto
   livre que não casa com nada da base": a migração **não converte texto nenhum**, case ou não
   (P5), e é isso que o teste afirma. A rede que a CAD-1 montou — a pasta real aplicada sobre banco
   povoado — tem hoje um veículo semeado e vai bater nesta migração. → Task 4 e Task 5.
3. **Adoção em corrida, nos dois sentidos.** Dentro da oficina: dois balcões gravam ao mesmo tempo
   um carro cuja **marca e modelo** são os dois novos — quem perde a corrida da marca tem de
   pendurar o modelo na marca de quem ganhou. Entre oficinas: duas adotam a mesma linha da base no
   mesmo instante, cada uma fica com a sua e a base não muda. → Task 3.
4. **O que uma oficina fez com uma linha da base mudando o que a outra recebe.** A oficina A adota
   e arquiva "Mitsuoka"; a oficina B tem de continuar recebendo "Mitsuoka" da base. A exclusão
   "a oficina já tem esse nome" é feita com a lista **da própria oficina**, e a função da base não
   lê tabela de oficina nenhuma. → Task 2 e Task 3.
5. **Arquivado voltando pela porta dos fundos.** Modelo ativo de **marca arquivada** aparecendo na
   sugestão de modelo; a contagem de veículos da tela do dono somando veículo arquivado para o
   mecânico; o mecânico mandando `arquivados=incluir`; o mecânico abrindo modelo arquivado pelo
   identificador. → Task 3 e Task 6.

## Estrutura de arquivos

| Arquivo | Responsabilidade | Tarefa |
| --- | --- | --- |
| `apps/backend/src/comum/forma-normalizada.ts` | ganha `normalizarMotorizacao` | 1 |
| `apps/backend/migracoes/0008_marcas_e_modelos.sql` | base de plataforma, funções, catálogo da oficina | 2 |
| `apps/backend/src/banco/contrato-de-tabelas.ts` | cinco tabelas e dois usos globais novos | 2 |
| `apps/backend/src/cadastro/marcas-e-modelos.repositorio.ts` | só SQL do catálogo e da leitura da base | 3, 6 |
| `apps/backend/src/cadastro/marcas-e-modelos.service.ts` | valida nome, resolve o trio, sugere, renomeia, arquiva | 3, 6 |
| `apps/backend/src/cadastro/marcas-e-modelos.controller.ts` | rotas, com o papel declarado | 3, 6 |
| `apps/backend/test/integracao/chave-composta-sob-force.spec.ts` | a medição da LACUNA-021, permanente | 4 |
| `apps/backend/migracoes/0009_veiculo_com_modelo_cadastrado.sql` | a troca no veículo | 5 |
| `apps/backend/src/cadastro/veiculo.{repositorio,service,controller}.ts` | veículo com o trio | 5 |
| `apps/frontend/src/marcas-e-modelos/` | pedidos, formas e a orquestração da sugestão e do painel | 7, 8 |
| `apps/frontend/src/servidor/operacoes-de-marcas-e-modelos.ts` e `app/api/marcas-e-modelos/*/route.ts` | o repasse à API | 7, 8 |
| `apps/frontend/src/app/veiculos/*`, `apps/frontend/src/veiculos/*` | três campos, linha única, envio | 7 |
| `apps/frontend/src/app/marcas-e-modelos/` | a tela nova | 8 |
| `docs/04-requisitos/modulos/doc-03-veiculos.md` | o acerto | 9 |

Faixa de modelo (ADR-0017): Tasks 2 a 6, **Alta** (`fable`). Tasks 1, 7, 8 e 9, **Média**
(`sonnet`) — a regra `[INVIOLÁVEL]` é cobrada no servidor, e a tela não é a guarda. Subir é livre e
vai para o relatório.

---

### Task 1: Forma normalizada da motorização

**Arquivos:**
- Modificar: `apps/backend/src/comum/forma-normalizada.ts`
- Teste: `apps/backend/src/comum/forma-normalizada.spec.ts`

**Interfaces:**
- Consome: `normalizarTexto(texto: string): string`, já existente.
- Produz: `normalizarMotorizacao(texto: string): string` — RN-10-006. Marca e modelo **não ganham
  função**: usam `normalizarTexto` direto.

- [ ] **Passo 1: escrever o teste que falha**

```ts
describe('normalizarMotorizacao', () => {
  it.each([
    ['1,5', '1.5'],
    ['1，5', '1.5'],            // vírgula de largura total (U+FF0C)
    ['1.5', '1.5'],
    ['１．５', '1.5'],
    ['1.8 híbrido', '1.8HÍBRIDO'],
    ['660 turbo', '660TURBO'],
  ])('normaliza %s em %s', (entrada, esperado) =>
    expect(normalizarMotorizacao(entrada)).toBe(esperado));

  it('NÃO dobra unidade: é o limite conhecido 1 do plano', () => {
    const formas = ['1.5', '1.5L', '1500cc', '1NZ'].map(normalizarMotorizacao);
    expect(new Set(formas).size).toBe(4);
  });
  it('só de separador ou de vírgula não vira nome', () => {
    expect(normalizarMotorizacao('-')).toBe('');
    expect(normalizarMotorizacao('・・')).toBe('');
  });
});

describe('normalizarTexto, como o DOC-10 §4.1 a usa', () => {
  it.each([['N-BOX'], ['N BOX'], ['NBOX'], ['Ｎ－ＢＯＸ']])('%s é NBOX', (e) =>
    expect(normalizarTexto(e)).toBe('NBOX'));
  it('CR-V e CRV são o mesmo', () =>
    expect(normalizarTexto('CR-V')).toBe(normalizarTexto('CRV')));
  it('acento NÃO é dobrado: limite conhecido 2', () =>
    expect(normalizarTexto('Citroën')).not.toBe(normalizarTexto('Citroen')));
  it('escritas diferentes NÃO se encontram: limite conhecido 3', () =>
    expect(normalizarTexto('Fit')).not.toBe(normalizarTexto('フィット')));
});
```

Mais: `''`, `'　'`, `'%'`, `'_'` e um texto de 10 000 caracteres não lançam exceção.

- [ ] **Passo 2: rodar e ver falhar**

Rode: `pnpm --filter @oficina/backend test forma-normalizada`
Esperado: FALHA, `normalizarMotorizacao` não exportada. O bloco de `normalizarTexto` já passa: ele
fixa o que existe, para ninguém "consertar" os limites depois.

- [ ] **Passo 3: implementar**

A vírgula vira ponto **depois** de `normalizarTexto`, que é chamada, não copiada. (Corrigido em 23/12/2026: o passo dizia **antes** e trocava também `，`. O `NFKC` dobra `︐` e `﹐` em `,`, então trocar antes deixava essas formas escaparem; trocar depois pega todas e o padrão só precisa da vírgula ASCII. Ver o DOC-10 §4.1.) A
função mora ao lado das outras formas, no mesmo arquivo.

- [ ] **Passo 4: rodar e ver passar** — mesmo comando. Esperado: PASSA, zero pulados.

- [ ] **Passo 5: commit**

```bash
git add apps/backend/src/comum/forma-normalizada.ts apps/backend/src/comum/forma-normalizada.spec.ts
git commit -m "forma normalizada da motorização: vírgula decimal vira ponto"
```

---

### Task 2: Migração 0008 — a base de plataforma e o catálogo da oficina

> **Portão aberto:** o **ADR-0032 foi afirmado pelo dono em 23/12/2026**. (Regra original, mantida para o histórico: se ele ainda estivesse como Proposta,
> pare e devolva ao controlador.
>
> **Heranças que esta tarefa carrega:**
>
> 1. **Unicidade é do índice.** Marca, modelo e motorização repetidos são provados com **gravação
>    concorrente**, sobre a **forma normalizada**, e **por oficina** — os três níveis, um a um. O
>    molde é o bloco "Placa única por oficina" de `isolamento-das-tabelas.spec.ts`, que tem o caso
>    simultâneo e o controle ("se o primeiro desiste, o segundo grava").
> 2. **Chave estrangeira declarada no `CREATE TABLE` não valida nada**, porque a tabela nasce
>    vazia. É por isso que as chaves **desta** migração entram no `create table`, e não em
>    `alter table` depois. O problema da LACUNA-021 é da Task 5, não daqui.
> 3. **O teste migra como dono comum**, sem superusuário e sem `BYPASSRLS`, e o `FORCE` vale para o
>    dono. Esta migração não lê nem preenche linha de tabela de oficina.
> 4. **Herança vermelha, a medir antes de escrever:** declarar tabela no contrato quebrou 18 casos
>    em três arquivos na CAD-1, sem defeito em nenhum — todos supunham o número de tabelas. Aqui os
>    candidatos são `contrato-de-tabelas.spec.ts` ("as seis tabelas de dado de oficina", "há
>    exatamente um uso global", "as tabelas sem RLS do banco são só…", "as funções que rodam com o
>    privilégio do dono são só as declaradas"), `isolamento-das-tabelas.spec.ts` (`INSERCAO`, que
>    exige um caso de escrita por tabela real) e `subida-da-api.spec.ts` (a mensagem "é dono de …
>    (e de mais N)"). Cada um continua afirmando o que afirmava; nenhum vira lista frouxa para
>    ficar verde.
> 5. **Teste de integração em `apps/backend/test/integracao/`.** `pnpm lint` na raiz.

**Arquivos:**
- Criar: `apps/backend/migracoes/0008_marcas_e_modelos.sql`
- Modificar: `apps/backend/src/banco/contrato-de-tabelas.ts`
- Teste: `apps/backend/test/integracao/contrato-de-tabelas.spec.ts`, `isolamento-das-tabelas.spec.ts`, `migracoes.spec.ts`, e `marcas-e-modelos-no-banco.spec.ts` (novo)

**Interfaces:**
- Consome: `plataforma.aplicar_rls`, `plataforma.marcar_alteracao`, `normalizarTexto`, Task 1.
- Produz, na **base** (sem `empresa_id`, sem RLS, sem política, **sem concessão nenhuma**):
  - `plataforma.marca_base (id, nome, nome_normalizado collate "C")`, única em `nome_normalizado`.
  - `plataforma.modelo_base (id, marca_base_id → marca_base, nome, nome_normalizado collate "C")`,
    única em `(marca_base_id, nome_normalizado)`.
  - `plataforma.sugerir_marca_base(p_termo text, p_excluir text[], p_limite integer)
    returns table (nome text, nome_normalizado text)`
  - `plataforma.sugerir_modelo_base(p_marca text, p_termo text, p_excluir text[], p_limite integer)
    returns table (nome text, nome_normalizado text)` — `p_marca` é a forma normalizada da marca.
  - As duas: `language sql stable security definer set search_path = plataforma, pg_temp`,
    `revoke all ... from public`, `grant execute ... to oficina_app`. Casam `p_termo` por
    `strpos(nome_normalizado, p_termo) > 0`, tiram o que estiver em `p_excluir`, ordenam por
    `(nome_normalizado = p_termo) desc, nome_normalizado`, e cortam em
    `least(greatest(p_limite, 0), 21)` — **o teto é da função**, não de quem chama.
- Produz, na **oficina** (todas com `id uuid`, `empresa_id uuid not null → plataforma.empresa`,
  `nome`, `nome_normalizado collate "C"`, `arquivado boolean not null default false`, `criado_em`,
  `alterado_em` com o gatilho, `unique (empresa_id, id)`, `plataforma.aplicar_rls`, e
  `grant select, insert, update` — **sem `delete`**):

  | Tabela | Coluna de vínculo | Chave estrangeira (nome) | Índice único (nome) |
  | --- | --- | --- | --- |
  | `oficina.marca` | — | — | `marca_nome_unico_por_oficina` em `(empresa_id, nome_normalizado)` |
  | `oficina.modelo` | `marca_id` | `modelo_marca_da_mesma_oficina`: `(empresa_id, marca_id)` → `marca (empresa_id, id)` | `modelo_nome_unico_por_marca` em `(empresa_id, marca_id, nome_normalizado)` |
  | `oficina.motorizacao` | `modelo_id` | `motorizacao_modelo_da_mesma_oficina`: `(empresa_id, modelo_id)` → `modelo (empresa_id, id)` | `motorizacao_nome_unico_por_modelo` em `(empresa_id, modelo_id, nome_normalizado)` |

  `oficina.motorizacao` leva ainda `unique (empresa_id, modelo_id, id)`: é o alvo da chave do
  veículo que carrega o modelo (Task 5).
- Produz, no contrato: as três tabelas de oficina com `isolamento: 'empresa_id'` e `CADASTRO`; e
  dois itens novos em `USOS_GLOBAIS`, **com o motivo escrito**:
  `SUGESTAO_DE_MARCA_DA_BASE` (`plataforma.marca_base`,
  `plataforma.sugerir_marca_base(text, text[], integer)`) e `SUGESTAO_DE_MODELO_DA_BASE`
  (`plataforma.modelo_base`, `plataforma.sugerir_modelo_base(text, text, text[], integer)`), ambos
  com `devolve: ['nome', 'nome_normalizado']`.

- [ ] **Passo 1: medir a herança vermelha**

Declare as cinco tabelas no contrato, sem migração ainda, rode
`pnpm --filter @oficina/backend test:integration` e anote, por arquivo, quantos casos quebram e
por quê. A tabela vai para o relatório da tarefa, no formato da Task 5 da CAD-1.

- [ ] **Passo 2: escrever o teste que falha**

Em `marcas-e-modelos-no-banco.spec.ts`, com **duas oficinas** e o papel `oficina_app`:

- **RN-10-002, a base.** `oficina_app` não tem `select`, `insert`, `update`, `delete` nem
  `truncate` em `plataforma.marca_base` e `plataforma.modelo_base`; `insert` pela aplicação falha
  com `42501` (cenário "a aplicação não escreve na base"). As duas tabelas não têm política
  (`pg_policy` vazio para elas) nem RLS habilitado. Nenhuma coluna delas é `empresa_id` nem aponta
  para tabela de `oficina` (`pg_constraint`, `contype = 'f'`).
- **A função lê, e só lê.** Com base semeada pelo superusuário (`Suzuki` → `Jimny`, `Every`;
  `Mitsuoka`): `sugerir_marca_base('SUZ', '{}', 20)` devolve `[{nome: 'Suzuki',
  nome_normalizado: 'SUZUKI'}]`; com `p_excluir = '{SUZUKI}'` devolve vazio; com `p_limite = 1000`
  devolve no máximo 21 linhas (semeie 30); o casamento exato vem primeiro. O `oficina_worker` não
  executa nenhuma das duas.
- **Foco de revisão 4, a metade do banco:** o corpo das duas funções (`pg_get_functiondef`) não
  cita `oficina.` nem `current_setting`. A função não tem como saber de oficina.
- **A forma da base é a da aplicação** (DOC-10 §4.1): toda linha de `marca_base` e `modelo_base`
  tem `nome_normalizado === normalizarTexto(nome)`. Roda sobre a base real, que nasce vazia, **e**
  o detector é provado: uma linha semeada com a forma errada é acusada pelo mesmo código.
- **RN-10-001:** as três tabelas de oficina entram em `isolamento-das-tabelas.spec.ts`, uma a uma,
  com caso de escrita em `INSERCAO` — sem contexto a leitura **falha**, a oficina A não vê a B, o
  dono obedece ao `FORCE`, a aplicação não apaga nem trunca (cenário "consulta sem contexto de
  oficina falha").
- **RN-10-004:** a oficina A não grava modelo ligado a marca da B, nem motorização ligada a modelo
  da B; e é a chave que recusa — o superusuário, que ignora a RLS, também não liga. As chaves de
  cada tabela são **só** as compostas e a da oficina, nenhuma em coluna só.
- **RN-10-005, os três níveis, com gravação concorrente.** Para cada um de marca, modelo e
  motorização: duas inserções simultâneas da mesma forma normalizada escrita de dois jeitos
  (`'Corolla'`/`'COROLLA'`; `'1.5'`/`'1,5'` na motorização) — uma grava, a outra recebe `23505`
  com o nome do índice da tabela acima; o controle (a primeira desiste, a segunda grava); o mesmo
  nome em **outra oficina** entra; "Fit" em duas marcas da mesma oficina entra; o nome de linha
  **arquivada** continua ocupado; e o índice é inteiro (`indpred is null`).
- **RN-10-007, o piso do banco:** nome só de espaço, inclusive U+3000, é recusado; forma
  normalizada vazia é recusada, nas três tabelas e nas duas da base.
- `migracoes.spec.ts`: a pasta real continua aplicando sobre o banco povoado (a `0008` só cria
  tabela), e a semeadura por etapa **ainda não** inclui as tabelas novas — entra na Task 5.

- [ ] **Passo 3: rodar e ver falhar**

Rode: `pnpm --filter @oficina/backend test:integration marcas-e-modelos-no-banco isolamento-das-tabelas contrato-de-tabelas`
Esperado: FALHA, relação `oficina.marca` não existe.

- [ ] **Passo 4: escrever a migração e o contrato**

No molde exato da `0004`: cabeçalho que diz o que é `[INVIOLÁVEL]` e por quê, `aplicar_rls`, gatilho
de `alterado_em`. Restrições de piso em cada tabela com nome: `<tabela>_nome_preenchido`
(`btrim(nome, E' \t\n\r\u3000') <> ''`), `<tabela>_nome_normalizado_preenchido` (`<> ''`) e
`<tabela>_nome_normalizado_na_forma` — a mesma lista de classes da restrição
`veiculo_placa_normalizada_na_forma` da `0004`, **mais** o hiragana `\u3041-\u3096` (que
`normalizarTexto` dobra em katakana) e, na motorização, a vírgula. Sem esse piso, forma crua
gravada por engano faria do índice único um índice da coluna crua, em silêncio. O teste de
`isolamento-das-tabelas.spec.ts` que compara as listas com as classes do Node passa a cobrir as
restrições novas.

A base **nasce vazia** (limite conhecido 5, LACUNA-024). No contrato, atualize o comentário de
`USOS_GLOBAIS` ("Há um só") e escreva o motivo de cada item novo: tabela de referência, sem dado de
oficina, lida só pela função, escrita só por migração.

- [ ] **Passo 5: arrumar os casos da herança vermelha**, um a um, mantendo a afirmação de cada.

- [ ] **Passo 6: rodar e ver passar**

Rode: `pnpm --filter @oficina/backend test:integration` e `pnpm lint` (raiz).
Esperado: PASSA, zero pulados.

- [ ] **Passo 7: commit**

```bash
git add apps/backend/migracoes/0008_marcas_e_modelos.sql apps/backend/src/banco/contrato-de-tabelas.ts apps/backend/test/integracao
git commit -m "migração 0008: base de marcas e modelos e catálogo da oficina (RN-10-001 a 005)"
```

---

### Task 3: Backend do catálogo — validar, resolver com adoção, sugerir

> **Portão:** ADR-0032 Aceita, como na Task 2.
>
> **Heranças que esta tarefa carrega:**
>
> 1. **Não existe "esse nome já existe?" antes de gravar.** O molde é `veiculo.repositorio.ts`: o
>    índice decide. Aqui a recusa do índice **não chega ao balcão** (RN-10-010) — por isso o
>    caminho é `on conflict do nothing`, e não `23505` traduzido. Um `23505` dentro da transação a
>    aborta inteira, e o veículo iria junto.
> 2. **Três fatos medidos na CAD-1:** `pool.query` descarta a conexão quando a consulta falha —
>    teste de conexão reaproveitada segura a conexão com `pool.connect()`; byte fora do ASCII em
>    cabeçalho se testa com pedido cru, nunca com `supertest`, que reescreve o byte; e decorador
>    que embrulhe o método fica **abaixo** de `@Autenticada`.
> 3. **A marca da sessão (ADR-0026) e o papel já são da guarda.** Não reimplemente; prove que a
>    rota nova não escapou — a varredura de rotas de `guarda-de-acesso.spec.ts` passa a cobri-la.
> 4. **Busca por `strpos`**, nunca `LIKE` com curinga; termo vazio que chega ao repositório é
>    defeito de quem chamou, exceto onde a RN-10-013 manda listar — e ali sempre com teto.
> 5. **A auditoria diz que campos mudaram, nunca o conteúdo** (RN-10-035, LACUNA-001): sem nome de
>    marca ou de modelo digitado.
> 6. Teste de integração em `apps/backend/test/integracao/`. `pnpm lint` na raiz.

**Arquivos:**
- Criar: `apps/backend/src/cadastro/marcas-e-modelos.repositorio.ts`, `marcas-e-modelos.service.ts`, `marcas-e-modelos.controller.ts`
- Modificar: `apps/backend/src/cadastro/cliente.module.ts`
- Teste: `apps/backend/test/integracao/marcas-e-modelos.spec.ts` (novo)

**Interfaces:**
- Consome: Task 1, Task 2; `UnidadeDeTrabalho`, `Transacao`, `Conexao`, `ErroDeNegocio`,
  `autorEhDono`, `formaDoTermo`, `limpar`, `CONTROLE` (de `cliente.service.ts`).
- Produz, de `marcas-e-modelos.service.ts`:

```ts
export type Nivel = 'marca' | 'modelo' | 'motorizacao';
export const LIMITES_DE_NOME = { marca: 60, modelo: 60, motorizacao: 40 } as const; // RN-10-007
export const TETO_DE_SUGESTOES = 20;                                                // RN-10-012

export interface NomeValidado { readonly nome: string; readonly normalizado: string }
/**
 * `texto` já aparado. Nulo em marca ou modelo LANÇA o código de obrigatório; nulo em motorização
 * devolve null, que é "sem motorização". Fora disso, devolve o nome validado ou lança.
 */
export function validarNomeDoCatalogo(nivel: Nivel, texto: string | null): NomeValidado | null;

export interface TrioValidado {
  readonly marca: NomeValidado;
  readonly modelo: NomeValidado;
  readonly motorizacao: NomeValidado | null;
}
export interface TrioResolvido {
  readonly marcaId: string;
  readonly modeloId: string;
  readonly motorizacaoId: string | null;
}
export interface Sugestoes {
  readonly sugestoes: readonly { readonly nome: string }[];
  readonly cortada: boolean;
}

class MarcasEModelosService {
  /** Dentro da transação de quem chama (o veículo). Acha ou cria, nível a nível. */
  resolverTrio(conexao: Conexao, transacao: Transacao, trio: TrioValidado): Promise<TrioResolvido>;
  sugerir(contexto: ContextoDeEmpresa, pedido: {
    nivel: Nivel; marca?: string; modelo?: string; termo?: string;
  }): Promise<Sugestoes>;
}
```

- Rota: `GET /marcas-e-modelos/sugestoes?nivel=&marca=&modelo=&termo=`, `@Autenticada()`.
  Parâmetro desconhecido é 400, como em `/veiculos`. `nivel=modelo` exige `marca`;
  `nivel=motorizacao` exige `marca` e `modelo`.
- Códigos: `MMO_MARCA_OBRIGATORIA` e `MMO_MODELO_OBRIGATORIO` (RN-10-014),
  `MMO_NOME_SO_SEPARADOR` (RN-10-007), com `campo` igual ao nível. Acima do teto ou com caractere
  de controle: `BadRequestException`, como `exigirFormato` faz hoje.
- **A sugestão não leva identificador nem diz de onde veio** — a tela não distingue base de
  oficina (DOC-10 §6), e identificador de linha da base nunca sai do banco.

- [ ] **Passo 1: escrever o teste que falha**

`resolverTrio` é exercitado direto, dentro de `unidade.emTransacao`, porque o veículo ainda não o
chama. Base semeada pelo superusuário: `Suzuki` → `Jimny`, `Every`; `Daihatsu`; `Mitsuoka`.

*Achar ou criar (RN-10-008, 009, 019):*
- nome que não existe em lugar nenhum (`'Daihatsu'`, `'Hijet Jumbo'`) é criado, por **mecânico**;
- `'TOYOTA'` / `'ｃｏｒｏｌｌａ'` sobre `Toyota`/`Corolla` existentes devolve os mesmos identificadores,
  e a contagem de linhas não muda; `'N BOX'` sobre `N-BOX` idem;
- `'1,5'` sobre a motorização `'1.5'` do `Fit` devolve a mesma linha;
- nome exato de modelo **arquivado** (`'probox'` sobre `Probox` arquivado) devolve a linha
  arquivada, **e ela continua arquivada**;
- `'・・'` como modelo e `'-'` como marca: `MMO_NOME_SO_SEPARADOR`; modelo nulo:
  `MMO_MODELO_OBRIGATORIO`; marca com 61 caracteres e motorização com 41: 400; com 60 e 40: passa.

*Adoção (RN-10-003):*
- `'suzuki'` e `'jimny'`, digitados em minúscula, criam na oficina `Suzuki` e `Jimny` — **a grafia
  da base** —, e `plataforma.marca_base` e `modelo_base` ficam idênticas, linha a linha, antes e
  depois;
- `'jimny'` numa marca que **não** é a Suzuki nasce como foi digitado: o modelo da base é adotado
  dentro da marca dele.

*Corrida (RN-10-010), determinística:* uma conexão segura aberta uma transação que inseriu a marca
`Suzuki` sem confirmar; `resolverTrio` com `'suzuki'`/`'Every'` em outra **fica esperando**; a
primeira confirma; a segunda termina **sem erro**, com o `marcaId` da primeira, e existe **uma**
marca. O controle: a primeira desfaz, e a segunda cria a marca ela mesma.

*Foco de revisão 3:*
- **dois níveis novos ao mesmo tempo:** oito `resolverTrio` em `Promise.all` com marca **e** modelo
  inexistentes (`'Subaru'`/`'Sambar'`/`'660'`), cada um na sua transação — os oito terminam bem,
  com o **mesmo** trio de identificadores, e há uma marca, um modelo e uma motorização;
- **duas oficinas adotando a mesma linha da base no mesmo instante:** cada uma fica com a sua linha
  (`empresa_id` diferente), nenhuma espera pela outra a ponto de falhar, e a base não muda.

*Sugestão (RN-10-011, 012, 013):*
- casa **trecho**: `termo=oroll` acha `Corolla`; a oficina vem antes da base; modelo só dentro da
  marca pedida; motorização só dentro do modelo, e **só da oficina** (a base não tem motorização);
- **marca que a oficina ainda não tem e a base tem:** `nivel=modelo&marca=suzuki` traz `Every` e
  `Jimny` da base, antes de existir qualquer linha `Suzuki` na oficina — é o primeiro Suzuki que o
  balcão cadastra;
- arquivado da oficina não aparece (cenário "nome de modelo arquivado… continua fora da sugestão");
- cenário **"marca arquivada não volta pela base"**: a oficina adotou `Mitsuoka`, o dono arquivou,
  `termo=mitsu` não traz `Mitsuoka` — nem como linha da oficina, nem como linha da base;
- cenário **"o acréscimo de uma oficina não aparece para outra"**: a A criou `Hijet Jumbo` em
  `Daihatsu`; a B pede `nivel=modelo&marca=Daihatsu&termo=hijet` e não o recebe;
- 25 marcas casando: vêm 20 e `cortada: true`; termo vazio e termo só de separador trazem as
  primeiras 20 por nome normalizado, oficina antes da base (RN-10-013);
- `termo=%`, `termo=_` e termo de 10 000 caracteres não derrubam a rota nem listam tudo.

*Foco de revisão 4:* a A adota e arquiva `Mitsuoka`; a **B continua recebendo** `Mitsuoka` da base.
E a resposta da B, antes e depois de a A criar `Hijet Jumbo`, é **byte a byte a mesma**.

*Foco de revisão 5, a parte da sugestão:* modelo ativo de **marca arquivada** não é sugerido, nem
os da base para ela — `nivel=modelo` com o nome exato de marca arquivada devolve lista vazia; e
motorização de modelo arquivado, idem. Digitar o nome continua funcionando (RN-10-019).

*Papel e sessão:* o mecânico recebe sugestão; sem cookie é 401; a varredura de rotas acusa a rota
se ela perder a declaração.

- [ ] **Passo 2: rodar e ver falhar**

Rode: `pnpm --filter @oficina/backend test:integration marcas-e-modelos`
Esperado: FALHA, módulo não encontrado.

- [ ] **Passo 3: implementar `validarNomeDoCatalogo` e o repositório**

Marca e modelo normalizam com `normalizarTexto`; motorização, com `normalizarMotorizacao`.

- [ ] **Passo 4: implementar `resolverTrio`**

O algoritmo, por nível, de cima para baixo — é a única parte que a assinatura não decide:

```
1. select id from oficina.<nivel> where empresa_id e pai e nome_normalizado  -- arquivado ou não
   achou → usa. (RN-10-009, RN-10-019. É atalho de leitura, não é a garantia.)
2. não achou → o nome a gravar é a grafia da base, se sugerir_<nivel>_base(forma, '{}', 1)
   devolver linha com nome_normalizado = forma; senão, o digitado. Motorização não tem base.
3. insert ... on conflict (<colunas do índice único>) do nothing returning id
   voltou linha → criou: auditar CRIAR, requisito 'RN-10-008', depois { arquivado: false }.
4. não voltou → outro ganhou a corrida: repetir o select do passo 1.
```

A unidade de trabalho abre a transação em `READ COMMITTED`, que é o que faz o passo 4 enxergar a
linha de quem ganhou; o `on conflict do nothing` espera a outra transação terminar antes de
decidir. Não troque o nível de isolamento.

`[PREMISSA do plano: adoção é definida pelo servidor como "a forma normalizada do nome existe na
base, naquele nível". A API não tem como saber se o balcão clicou na sugestão ou digitou; com esta
definição, "toyota" digitado às pressas nasce "Toyota". O DOC-10 RN-10-003 fala em "escolher uma
sugestão".]`

- [ ] **Passo 5: implementar `sugerir` e a rota**

Busca até 21 linhas não arquivadas da oficina; se vierem 21, são 20 e `cortada`. Senão, pede à
função da base o que falta para 21, passando em `p_excluir` as formas normalizadas **desta
oficina** que casam o termo naquele nível, **arquivadas inclusive** — é isso que impede a marca
arquivada de voltar pela base, e é com a lista da própria oficina que a exclusão é feita. A
consulta que monta `p_excluir` tem teto de 1000 linhas.

`[PREMISSA do plano: dentro de marca arquivada não se sugere modelo, e dentro de modelo arquivado
não se sugere motorização, para nenhum papel. O DOC-10 diz que o arquivado sai da sugestão e não
fala dos filhos dele; estende-se para negar.]`

- [ ] **Passo 6: rodar e ver passar**

Rode: `pnpm --filter @oficina/backend test:integration marcas-e-modelos guarda-de-acesso` e
`pnpm lint` (raiz). Esperado: PASSA, zero pulados.

- [ ] **Passo 7: commit**

```bash
git add apps/backend/src/cadastro apps/backend/test/integracao/marcas-e-modelos.spec.ts
git commit -m "catálogo de marcas e modelos: resolver com adoção e sugestão (RN-10-003, 008 a 013)"
```

---

### Task 4: A medição da LACUNA-021 em tabela vazia

> **Por que é tarefa própria:** a migração do veículo acrescenta duas chaves estrangeiras compostas
> a `oficina.veiculo`, que tem `FORCE ROW LEVEL SECURITY`. A CAD-1 mediu, com a tabela **povoada**,
> que `ADD FOREIGN KEY` falha para o dono comum, e que validar dentro de contexto produz restrição
> **falsamente dada por validada** (`convalidated = true` com linha que a viola). Com a tabela
> **vazia**, ninguém mediu (DOC-10 §4.7). **Mede-se antes de escrever a `0009`.** Leia primeiro
> `docs/05-arquitetura/seguranca-e-multiempresa.md`, "O que a política não vê".
>
> **Proibido, sem exceção:** `NOT VALID`, com ou sem `VALIDATE` depois; validar oficina por oficina
> dentro de contexto; dar por boa uma restrição cujo `convalidated` não foi conferido **e** cuja
> recusa não foi exercitada. `CHECK` não tem o defeito (medido na CAD-1 Task 6), e é por isso que a
> guarda de tabela vazia abaixo é um `CHECK`.

**Arquivos:**
- Criar: `apps/backend/test/integracao/chave-composta-sob-force.spec.ts`

**Interfaces:**
- Consome: `criarBancoDeTeste`, os papéis descartáveis de `apoio/papeis-de-teste.ts`, e o molde do
  bloco "Migrações reais sobre banco que já tem…" de `migracoes.spec.ts` para o dono comum.
- Produz: quatro resultados medidos, colados no relatório, e a decisão de seguir ou parar.

- [ ] **Passo 1: escrever as medições como teste permanente**

Em tabelas de ensaio criadas pelo teste (`oficina.ensaio_mae`, `oficina.ensaio_filha`), com
`aplicar_rls` nas duas, aplicadas por **dono comum** — a primeira afirmação do arquivo é a
premissa: `rolsuper = false` e `rolbypassrls = false`:

| Medição | Instrução, sem contexto de oficina | O que se registra |
| --- | --- | --- |
| M1 | `alter table filha add foreign key (empresa_id, mae_id) references mae (empresa_id, id)`, as duas **vazias** | passa ou falha, e a mensagem |
| M2 | a mesma, com a filha vazia e a mãe **povoada** por duas oficinas | passa ou falha, e a mensagem |
| M3 | depois de M1 e M2: `pg_constraint.convalidated`, **e** uma linha que viola é recusada com `23503` — pela aplicação em contexto e pelo superusuário | a restrição vale de fato |
| M4 | `add constraint … check (false)` na filha **vazia** e na filha **povoada** | vazia passa; povoada falha citando o nome da restrição, sem passar pela política |

Cada medição é um `test` que afirma o resultado **observado**. Rode uma vez para observar, e só
então fixe a afirmação — o teste fica na bateria para acusar o dia em que o PostgreSQL mudar.

- [ ] **Passo 2: rodar, duas vezes**

Rode: `pnpm --filter @oficina/backend test:integration chave-composta-sob-force`
Esperado: PASSA nas duas, com a saída das quatro medições guardada para o relatório.

- [ ] **Passo 3: decidir, pelo que foi medido**

- **M1 e M2 passam, M3 confirma, M4 como esperado:** siga para a Task 5.
- **M1 ou M2 falha, ou M3 não confirma:** **pare.** Não escreva a `0009`. Devolva ao controlador
  com a saída e as duas saídas que existem, para decisão — nenhuma é do implementador: desligar o
  `FORCE` das duas tabelas pelo tempo da validação e religar na mesma migração (o caminho
  documentado, que mexe no mecanismo da RG-001), ou recriar `oficina.veiculo` com as chaves no
  `create table`, já que a migração exige a tabela vazia de qualquer modo.
- **M4 diferente do esperado:** pare também; a guarda da Task 5 depende dele.

- [ ] **Passo 4: commit**

```bash
git add apps/backend/test/integracao/chave-composta-sob-force.spec.ts
git commit -m "medição da LACUNA-021 com tabela vazia: chave composta sob FORCE, dono comum"
```

O relatório registra o resultado na LACUNA-021, que **continua aberta** para o caso povoado.

---

### Task 5: Migração 0009 e o backend do veículo

> **Reescrita em 24/12/2026, depois da medição da Task 4.** Os passos abaixo supunham `ALTER TABLE ADD
> FOREIGN KEY` simples. **Isso não funciona.** Onde divergirem deste bloco, vale este bloco.
>
> 1. **A chave entra pelo ADR-0034, afirmado pelo dono:** desligar o `FORCE` das **duas** tabelas,
>    acrescentar a chave e **religar**, tudo numa transação só, sem contexto. A Task 4 mediu que sem
>    contexto o `ADD` falha com `42704` **mesmo com as duas tabelas vazias**, porque a política entra na
>    consulta de validação antes de haver linha para ler. `NOT VALID` continua **proibido**, e foi medido
>    como idêntico ao `ADD` direto.
> 2. **Prove que o contrato acusa se o religar sumir.** O ADR-0034 exige isso de quem o usa: plante o
>    defeito — migração que desliga e confirma sem religar — e mostre o teste do contrato de tabelas
>    caindo por `relforcerowsecurity`. Sem essa prova, o remédio depende de alguém lembrar.
> 3. **Nenhum teste afirma só o código `42704`.** A Task 4 mediu que ele vira `22P02` em conexão
>    reaproveitada, conforme o estado da conexão. Afirme o comportamento, não o número sozinho.
> 4. **`resolverTrio` é chamado uma vez por transação, sempre na mesma posição.** Dois trios numa
>    transação abrem travamento em cruz. Quem perde a corrida espera **a transação inteira** de quem
>    ganhou — e se quem ganhou cair por placa repetida, quem esperava cria a marca. **Afirme isso de ponta
>    a ponta.**
> 5. **Deixe a exceção subir até a unidade de trabalho.** A Task 3 provou que o desfazer funciona *quando
>    a exceção sobe*; engoli-la aqui desfaz essa garantia. É obrigação nomeada desta tarefa.
> 6. **O bloco "povoado" de `migracoes.spec.ts` tem um veículo semeado**, e a `0009` vai bater nele. É o
>    Foco de revisão 2: a migração sobre dado existente **não converte texto nenhum** — falha alto, com
>    nome, e a tabela intacta.
> 7. `[DEBITO da Task 2, vence aqui]` **reforçar o piso da placa na `0004`** com largura total
>    (U+FF01–FF5E) e kana de meia largura (U+FF61–FF9F). A `0004` **já foi aplicada**, então é migração
>    nova — e esta é a que existe. Provar que `スズキ` e placa legítima em kana continuam entrando.
> 8. **Trocar o modelo de um veículo que já tem motorização** é o Foco de revisão 1, achado na
>    autorrevisão do plano: a chave do veículo para a motorização carrega o modelo, então "não era Fit,
>    era N-BOX" vira erro 500 se ninguém tratar.

> **Portão:** a Task 4 terminou em "siga".
>
> **Heranças que esta tarefa carrega:**
>
> 1. **Herança vermelha, por desenho.** A `0009` tira `modelo` e `modelo_normalizado` e **recusa
>    tabela com linha** (RN-10-020). Isso quebra, sem defeito em nenhum deles:
>    - `migracoes.spec.ts`, o bloco "Migrações reais sobre banco que já tem… cliente e veículo":
>      ele semeia um veículo e aplica a pasta inteira. **O bloco passa a afirmar a recusa**, e a
>      rede continua para as migrações seguintes (Passo 1);
>    - todo teste que insere em `oficina.veiculo` com a coluna `modelo`:
>      `isolamento-das-tabelas.spec.ts:75`, `cliente.spec.ts:190`, `veiculo.spec.ts:954`, e as 32
>      ocorrências de `modelo` em `veiculo.spec.ts`.
>    Meça a lista antes de mexer e leve-a ao relatório. Nenhum caso vira afirmação mais fraca.
> 2. **A recusa da migração não é o defeito a consertar.** Banco de desenvolvimento com veículo se
>    **recria** (`docker compose down -v`); não há dado real, porque a LACUNA-001 bloqueia o
>    primeiro. Não escreva conversão de texto, valor padrão, nem modelo "desconhecido".
> 3. **Unicidade da placa continua do índice** (RN-03-003): nada desta tarefa toca
>    `veiculo_placa_unica_por_oficina` nem o caminho `gravando`.
> 4. **`RG-002`:** ano continua inteiro; `null` continua sendo "limpar", e só quando pedido.
> 5. **ADR-0027 e ADR-0028 ficam como estão:** a máscara do cliente arquivado é da consulta, e
>    veículo arquivado só vem para o dono que pede. A consulta da lista ganha junções; a projeção
>    do cliente **não muda**.
> 6. Marca da sessão e papel são da guarda. Teste de integração em
>    `apps/backend/test/integracao/`. `pnpm lint` na raiz.

**Arquivos:**
- Criar: `apps/backend/migracoes/0009_veiculo_com_modelo_cadastrado.sql`
- Modificar: `apps/backend/src/cadastro/veiculo.repositorio.ts`, `veiculo.service.ts`, `veiculo.controller.ts`
- Teste: `apps/backend/test/integracao/veiculo.spec.ts`, `migracoes.spec.ts`, `isolamento-das-tabelas.spec.ts`, `cliente.spec.ts`

**Interfaces:**
- Consome: `validarNomeDoCatalogo`, `resolverTrio`, `TrioValidado`, `TrioResolvido` (Task 3).
- Produz, no banco: `oficina.veiculo.modelo_id uuid not null`, `motorizacao_id uuid` (nula); as
  chaves `veiculo_modelo_da_mesma_oficina` — `(empresa_id, modelo_id)` → `modelo (empresa_id, id)`
  — e `veiculo_motorizacao_do_mesmo_modelo` — `(empresa_id, modelo_id, motorizacao_id)` →
  `motorizacao (empresa_id, modelo_id, id)`; o índice `veiculo_por_modelo` em
  `(empresa_id, modelo_id)`. O veículo **não guarda a marca**: ela vem pelo modelo.
- Produz, na API — corpo de `POST /veiculos` e `PATCH /veiculos/:id`:
  `marca?: string | null`, `modelo?: string | null`, `motorizacao?: string | null`, **nomes, nunca
  identificadores**. No `PATCH`, **os três andam juntos**: ou as três chaves vêm, ou nenhuma
  (`motorizacao` pode vir `null`); uma ou duas é 400. Ausentes: marca, modelo e motorização ficam
  como estão.
- Produz, na resposta: `VeiculoDaLista` troca `modelo: string` por `marca: string` e
  `modelo: string` (só o modelo, como gravado); `FichaDoVeiculo` ganha
  `motorizacao: string | null`. Nenhum identificador de marca, modelo ou motorização na resposta.
- Códigos: `MMO_*` da Task 3. `VEI_MODELO_OBRIGATORIO` deixa de existir.

- [ ] **Passo 1: escrever o teste que falha — a migração**

Em `migracoes.spec.ts`, no bloco do banco povoado (`pastaAte` ganha `'0008'`):

- **Foco de revisão 2.** Com o veículo semeado e a pasta até a `0008` aplicada, aplicar a pasta
  inteira **falha**; a mensagem cita `veiculo_vazia_para_a_0009_rn_10_020`; depois da falha
  `oficina.veiculo` ainda tem a coluna `modelo`, o veículo semeado continua lá com
  `modelo = 'Toyota Corolla'`, e `plataforma.migracao` não lista a `0009`. O texto antigo **não
  foi convertido em nada**.
- **A rede continua.** O superusuário do teste esvazia `oficina.veiculo` — só ele pode, e só aqui —,
  a pasta inteira aplica com o dono comum, e a semeadura ganha a **etapa nova**: uma marca, um
  modelo, uma motorização e um veículo com as colunas da `0009`. As linhas continuam lá, e aplicar
  de novo devolve `[]`. Migração futura que quebre sobre essas tabelas povoadas volta a ser acusada.
- As colunas de `oficina.veiculo` depois da `0009` são exatamente a lista esperada, sem `modelo`
  nem `modelo_normalizado`; `modelo_id` é `uuid not null` **sem valor padrão**; as duas chaves têm
  `convalidated = true`.

Em `isolamento-das-tabelas.spec.ts`, no molde do bloco "Veículo só se liga a cliente da mesma
oficina":

- a A não liga veículo a modelo da B, e é a chave que recusa (o superusuário também não liga);
- cenário **"motorização de outro modelo é recusada pelo banco"**: veículo do `Fit` apontando para
  a `660 turbo` do `N-BOX` é recusado com `23503` e `veiculo_motorizacao_do_mesmo_modelo`;
- veículo sem motorização entra (a chave não confere coluna nula);
- as chaves estrangeiras do veículo são **só** a da oficina e as três compostas.

- [ ] **Passo 2: escrever o teste que falha — a API**

Em `veiculo.spec.ts`, os cenários do DOC-10 §5 que passam pelo cadastro, transcritos literalmente
pela skill `testes-gherkin`: "o mesmo modelo escrito de três jeitos é um só", "hífen e espaço não
criam modelo novo", "o balcão não trava por modelo que não está no catálogo", "escolher sugestão
da base cria a linha na oficina", "dois balcões cadastram o mesmo modelo novo ao mesmo tempo",
"recusar modelo que é só separador", "recusar veículo sem modelo", "motorização com vírgula e com
ponto é a mesma", "cadastrar veículo sem motorização e sem ano", "recusar ano fracionado", "as duas
oficinas podem ter o mesmo nome sem se enxergarem", "nome de modelo arquivado não trava o balcão
nem duplica" e "a busca de veículo acha por marca e modelo juntos". Mais:

- "dois balcões…" é feito com oito `POST /veiculos` em `Promise.all`, placas diferentes, mesmo
  modelo novo: oito `201`, um modelo;
- "as duas oficinas podem ter o mesmo nome…": o corpo da resposta da B é igual, campo a campo, ao
  de um cadastro com nome que ninguém tinha — **nada diz que o nome já existia** (RN-10-011);
- a busca (RN-10-036) acha o `Toyota Corolla` por `toyota corolla`, `corolla`, `toyota`,
  `ＣＯＲＯＬＬＡ` e `yotacor`; não acha por `corolla toyota`;
- a ficha devolve `marca: 'Toyota'`, `modelo: 'Corolla'` **como gravados**, mesmo quando o pedido
  dizia `'TOYOTA'`/`'ｃｏｒｏｌｌａ'` (RN-10-009);
- o **mecânico** cadastra veículo com marca, modelo e motorização novos (RN-10-016);
- a auditoria do cadastro tem `CRIAR` do veículo e das linhas de catálogo criadas, e **nenhuma**
  traz nome de marca, de modelo, de motorização ou a placa (RN-10-035).

**Foco de revisão 1 — trocar o modelo de quem tem motorização:**

- veículo `Honda Fit 1.5`; `PATCH` com `{marca: 'Honda', modelo: 'N-BOX', motorizacao: null}` →
  200, a ficha volta `modelo: 'N-BOX'`, `motorizacao: null`;
- o mesmo com `motorizacao: '660 turbo'` → 200, a motorização é a do `N-BOX`; a `1.5` do `Fit`
  continua existindo, intacta, no `Fit`;
- `PATCH` com `{modelo: 'N-BOX'}` sozinho, ou `{marca, modelo}` sem `motorizacao` → **400**, e o
  veículo não muda. Nunca 500, nunca `23503` chegando ao balcão;
- `PATCH` só de `{quilometragem: 90000}` num veículo cujo **modelo está arquivado** → 200; marca,
  modelo e motorização não mudam, o modelo continua arquivado, e a auditoria lista só
  `quilometragem`;
- `PATCH` com o mesmo trio que já estava gravado, escrito de outro jeito → 200, e a auditoria não
  registra edição de modelo.

- [ ] **Passo 3: rodar e ver falhar**

Rode: `pnpm --filter @oficina/backend test:integration veiculo migracoes isolamento-das-tabelas`
Esperado: FALHA, coluna `modelo_id` não existe.

- [ ] **Passo 4: escrever a migração**

Nesta ordem, e a guarda é a **primeira instrução**:

```sql
-- RN-10-020: a tabela tem de estar vazia. CHECK não passa pela política (medido, Task 4, M4).
alter table oficina.veiculo
  add constraint veiculo_vazia_para_a_0009_rn_10_020 check (false);
alter table oficina.veiculo
  drop constraint veiculo_vazia_para_a_0009_rn_10_020;
```

Depois: tirar `modelo` e `modelo_normalizado`; acrescentar `modelo_id uuid not null`, sem valor
padrão, e `motorizacao_id uuid`; as duas chaves e o índice das Interfaces. O cabeçalho da migração
cita a medição da Task 4 e diz por que não há `NOT VALID`. Nenhuma política e nenhuma concessão de
`oficina.veiculo` muda.

- [ ] **Passo 5: implementar o repositório, o serviço e a rota**

A validação dos nomes é antes da transação; `resolverTrio` roda **dentro** da mesma transação do
`insert` ou do `update` do veículo, antes dele. `DadosDoVeiculo` troca `modelo` e
`modeloNormalizado` por `modeloId` e `motorizacaoId`. A lista e a ficha juntam
`oficina.modelo` e `oficina.marca` (e `oficina.motorizacao` por `left join`), sempre com
`empresa_id` na junção. A busca por texto compara
`strpos(ma.nome_normalizado || mo.nome_normalizado, $n) > 0` no lugar de `modelo_normalizado`.

- [ ] **Passo 6: arrumar a herança vermelha** — as semeaduras de veículo dos três arquivos passam
a criar marca e modelo antes.

- [ ] **Passo 7: rodar e ver passar**

Rode: `pnpm --filter @oficina/backend test:integration`, `pnpm --filter @oficina/backend test` e
`pnpm lint` (raiz). Esperado: PASSA, zero pulados.

- [ ] **Passo 8: commit**

```bash
git add apps/backend/migracoes/0009_veiculo_com_modelo_cadastrado.sql apps/backend/src/cadastro apps/backend/test/integracao
git commit -m "veículo aponta para modelo e motorização cadastrados (RN-10-004, 014, 020, 036)"
```

O frontend fica quebrado contra esta API até a Task 7: a tela ainda manda `modelo` sozinho. Não
suba ambiente de ensaio entre as duas.

---

### Task 6: Backend da tela do dono — listar, renomear, arquivar

> **Heranças que esta tarefa carrega:**
>
> 1. **`RN-10-017` `[INVIOLÁVEL]`: só o dono.** As rotas que mudam levam `@Autenticada('dono')`, e
>    cada uma tem teste de recusa do mecânico. Editar e arquivar moram lado a lado; quem esquece a
>    declaração numa abre o que o ADR-0020 fecha.
> 2. **"Pedir não é permissão."** `arquivados=incluir` segue o ADR-0028: o serviço só atende se o
>    papel **lido no banco, nesta transação**, for dono (`autorEhDono`). O mecânico recebe a mesma
>    resposta de quem não pediu, sem recusa que confirme que há algo arquivado. A diferença é da
>    **consulta**: o arquivado não sai do banco para ele. Não é máscara de tela.
> 3. **Renomear repetido é recusado pelo índice** (RN-10-018), não por consulta antes. Aqui o
>    `23505` **chega** a quem pediu, traduzido — ao contrário da Task 3.
> 4. **A contagem é porta dos fundos conhecida** (Foco de revisão 4 da CAD-1).
> 5. A auditoria não leva nome, nem o antigo nem o novo (RN-10-035).
> 6. Teste de integração em `apps/backend/test/integracao/`. `pnpm lint` na raiz.

**Arquivos:**
- Modificar: `apps/backend/src/cadastro/marcas-e-modelos.repositorio.ts`, `marcas-e-modelos.service.ts`, `marcas-e-modelos.controller.ts`
- Teste: `apps/backend/test/integracao/marcas-e-modelos.spec.ts`

**Interfaces:**
- Consome: Task 3 e Task 5 (a contagem lê `oficina.veiculo.modelo_id`).
- Produz:

```ts
export interface LinhaDoCatalogo { readonly id: string; readonly nome: string; readonly arquivado: boolean }
export interface ModeloDaLista extends LinhaDoCatalogo { readonly veiculos: number }
export interface MarcaDaLista extends LinhaDoCatalogo { readonly modelos: readonly ModeloDaLista[] }
export interface ListaDeMarcas { readonly marcas: readonly MarcaDaLista[]; readonly cortada: boolean }
export interface ModeloAberto extends ModeloDaLista {
  readonly marca: LinhaDoCatalogo;
  readonly motorizacoes: readonly LinhaDoCatalogo[];
}
export const LIMITE_DA_LISTA_DE_MODELOS = 500;
```

  | Rota | Papel | Devolve |
  | --- | --- | --- |
  | `GET /marcas-e-modelos?arquivados=incluir` | `@Autenticada()` | `ListaDeMarcas` — só o que **a oficina** tem; a base não se navega |
  | `GET /marcas-e-modelos/modelos/:id` | `@Autenticada()` | `ModeloAberto` |
  | `PATCH /marcas-e-modelos/:nivel/:id` com `{ nome }` | `@Autenticada('dono')` | `LinhaDoCatalogo` |
  | `POST /marcas-e-modelos/:nivel/:id/arquivar` | `@Autenticada('dono')` | `LinhaDoCatalogo` |
  | `POST /marcas-e-modelos/:nivel/:id/desarquivar` | `@Autenticada('dono')` | `LinhaDoCatalogo` |

  `:nivel` é `marcas`, `modelos` ou `motorizacoes`; outro valor é 404.
- Códigos: `MMO_NOME_REPETIDO` (RN-10-018, 409, `campo: 'nome'`, `detalhes: { nivel }`),
  `MMO_NOME_OBRIGATORIO` e `MMO_NOME_SO_SEPARADOR` (RN-10-007), `MMO_NAO_ENCONTRADO` (404).

- [ ] **Passo 1: escrever o teste que falha**

Cenários do DOC-10 §5: "mecânico não renomeia modelo", "renomear para nome que já existe é
recusado" (o dono renomeia `Corola` para `COROLLA` → 409 `MMO_NOME_REPETIDO`, `nivel: 'modelo'`) e
"não existe apagar modelo". Mais:

- o mecânico é recusado com 403 em **cada uma** das nove combinações de nível e ação que mudam;
- **não há rota de apagar:** a varredura das rotas registradas não acha método `DELETE` nem caminho
  com `apag`, `exclu`, `remov` ou `delet`, e `DELETE /marcas-e-modelos/modelos/:id` responde 404;
- **renomear só a grafia é aceito:** `toyota` → `Toyota` (mesma forma normalizada, a mesma linha)
  responde 200, e todo veículo daquele modelo passa a mostrar o nome novo;
- renomear para o nome de uma linha **arquivada** do mesmo nível é 409: o nome arquivado continua
  ocupado (RN-10-005);
- renomear `Fit` da Honda para um nome que existe em **outra marca** é aceito; renomear para um nome
  que só existe em **outra oficina** é aceito, e a resposta não difere da de um nome inédito;
- dois `PATCH` simultâneos de duas linhas para o **mesmo** nome novo: um 200, um 409;
- arquivar tira da sugestão e **não solta nada**: o veículo ligado continua ligado e mostrando o
  nome (RN-10-019); arquivar duas vezes é 200 e uma auditoria só; desarquivar devolve à sugestão;
- linha de outra oficina e linha que não existe dão o **mesmo** 404, corpo igual;
- a auditoria de renomear diz `{ campos: ['nome'] }` e não traz nome nenhum.

**Foco de revisão 5:**

- a lista do mecânico não traz marca, modelo nem motorização arquivados, **com ou sem**
  `arquivados=incluir`, e as duas respostas são iguais; a do dono só os traz quando pede, marcados;
- o mecânico que abre modelo arquivado pelo identificador recebe `MMO_NAO_ENCONTRADO`, o mesmo 404
  de modelo que não existe; o dono abre;
- `veiculos` conta só veículo **não arquivado**, para os dois papéis: modelo com dois veículos, um
  arquivado, mostra `1`.

`[PREMISSA do plano: o mecânico não abre modelo arquivado nem pelo identificador, e a contagem não
soma veículo arquivado para ninguém. O DOC-10 diz "não o recebe em lista nem em sugestão" e
"quantidade de veículos"; nos dois pontos estende-se para negar, como o ADR-0028 faz com o
veículo.]`

- [ ] **Passo 2: rodar e ver falhar**

Rode: `pnpm --filter @oficina/backend test:integration marcas-e-modelos guarda-de-acesso`
Esperado: FALHA, 404 nas rotas novas.

- [ ] **Passo 3: implementar a lista e a abertura**

Uma consulta para a lista, com `limit` de `LIMITE_DA_LISTA_DE_MODELOS + 1` e `cortada`. O filtro de
arquivado e o da contagem estão **no SQL**, e o que não for `true` esconde — o desenho de
`incluirArquivados` em `veiculo.repositorio.ts`, sem valor padrão no parâmetro.

- [ ] **Passo 4: implementar renomear, arquivar e desarquivar**

Renomear trava a linha (`for no key update`), valida com `validarNomeDoCatalogo`, grava nome e forma
normalizada, e traduz **só** o `23505` dos três índices da Task 2 em `MMO_NOME_REPETIDO`; qualquer
outro erro sobe como está. Requisitos na auditoria: `RN-10-017` para renomear, `RN-10-019` para
arquivar e desarquivar.

- [ ] **Passo 5: rodar e ver passar** — o comando do Passo 2, mais `pnpm lint` (raiz).
Esperado: PASSA, zero pulados.

- [ ] **Passo 6: commit**

```bash
git add apps/backend/src/cadastro apps/backend/test/integracao/marcas-e-modelos.spec.ts
git commit -m "marcas e modelos: lista da oficina, renomear e arquivar só do dono (RN-10-017 a 019)"
```

---

### Task 7: Frontend do veículo — três campos com sugestão

> **Heranças que esta tarefa carrega:**
>
> 1. **A orquestração não mora no componente.** Rede, relógio e navegação são injetados, no desenho
>    de `apps/frontend/src/clientes/controle-do-painel.ts` e `estado-do-painel.ts`, porque a bateria
>    não tem navegador. Há três testes que reprovam lógica voltando para o componente; o seletor
>    novo nasce fora dele.
> 2. **A sessão nova começa limpa, e a marca nunca é trocada** (ADR-0026). Rascunho digitado sob
>    uma sessão não é gravado sob outra; reúse o caminho que existe.
> 3. **`RG-002` e a armadilha medida na CAD-1B:** `envio.ts` é o **único** lugar que monta gravação
>    de veículo, e dele só sai `null` quando a pessoa pediu. Motorização entra nessa regra.
> 4. **Toda rota do servidor do frontend tem prova em `app/api/rotas.spec.ts`** — rota nova sem
>    prova reprova —, só atende `POST`, confere a origem e repassa a marca. Sem segmento dinâmico:
>    o identificador vai no corpo.
> 5. **`RG-008`:** layout novo é onde texto solto aparece — rótulo, lista vazia, "há mais",
>    carregando. `sem-texto-fixo.spec.ts` continua passando.
> 6. **O balcão primeiro (ADR-0023)**, celular responsivo sem otimizar. `pnpm lint` **na raiz**, e
>    ensaio no Chrome contra a API e o PostgreSQL reais, como nas tarefas de tela da CAD-1.

**Arquivos:**
- Criar: `apps/frontend/src/marcas-e-modelos/marcas-e-modelos.ts`, `controle-de-sugestao.ts`, `apps/frontend/src/servidor/operacoes-de-marcas-e-modelos.ts`, `apps/frontend/src/app/api/marcas-e-modelos/sugerir/route.ts`, `apps/frontend/src/app/veiculos/campo-com-sugestao.tsx`
- Modificar: `apps/frontend/src/veiculos/{veiculos,rascunho,envio,campos-do-formulario,textos-de-veiculo,controle-de-veiculos,estado-de-veiculos}.ts`, `apps/frontend/src/servidor/operacoes-de-veiculo.ts`, `apps/frontend/src/app/veiculos/{formulario-de-veiculo,ficha-do-veiculo,lista-de-veiculos,veiculos-do-cliente}.tsx`, `apps/frontend/src/clientes/texto-do-codigo.ts`, `apps/frontend/src/i18n/dicionario-pt.ts`, `apps/frontend/src/app/api/rotas.spec.ts`
- Teste: os `.spec` ao lado de cada um, e `controle-de-sugestao.spec.ts` (novo)

**Interfaces:**
- Consome: `GET /marcas-e-modelos/sugestoes` (Task 3) e a forma nova de `/veiculos` (Task 5);
  `pedir`, `DependenciasDeCliente`, `Falha` de `clientes/clientes.ts`.
- Produz:

```ts
// marcas-e-modelos.ts
export type Nivel = 'marca' | 'modelo' | 'motorizacao';
export interface Sugestoes { readonly sugestoes: readonly { readonly nome: string }[]; readonly cortada: boolean }
export function sugerir(
  pedido: { nivel: Nivel; marca?: string; modelo?: string; termo: string },
  dependencias: DependenciasDeCliente,
): Promise<Sugestoes | Falha<never>>;

// controle-de-sugestao.ts
export const ESPERA_DA_SUGESTAO_MS = 250;
export interface ControleDeSugestao {
  digitou(nivel: Nivel, texto: string): void;
  escolheu(nivel: Nivel, nome: string): void;
  fechou(nivel: Nivel): void;
}

// textos-de-veiculo.ts
export function linhaDoModelo(v: {
  marca: string; modelo: string; motorizacao: string | null; ano: number | null;
}): string; // 'Toyota Corolla 1.5 · 2015'
```

  `CorpoDoVeiculo` troca `modelo?: string` por `marca?: string`, `modelo?: string` e
  `motorizacao?: string | null`. `RascunhoDeVeiculo` ganha `marca` e `motorizacao`. Rota do
  servidor do frontend: `POST /api/marcas-e-modelos/sugerir`, corpo
  `{ nivel, marca?, modelo?, termo }`.

- [ ] **Passo 1: escrever o teste que falha**

*`controle-de-sugestao.spec.ts`*, com relógio e rede de ensaio:
- digitar não pede nada antes de `ESPERA_DA_SUGESTAO_MS`; três teclas em sequência fazem **um**
  pedido, com o último texto;
- **resposta atrasada não troca a lista:** digita `toy`, digita `hon`, a resposta de `toy` chega
  depois da de `hon` — a lista mostrada é a de `hon`;
- sugestão de modelo vai com a marca que está no campo; de motorização, com marca e modelo; com a
  marca vazia, o campo de modelo **não pede sugestão e continua aceitando texto**;
- **RN-10-008:** rede caindo, 500 ou resposta fora de forma fecham a lista e **não** desabilitam o
  campo nem o botão de gravar, e não põem recusa no formulário;
- escolher uma sugestão põe no campo o `nome` como veio;
- 401 na sugestão segue o caminho de sessão encerrada que já existe.

*`envio.spec.ts`:*
- cadastro manda `marca`, `modelo` e `motorizacao` (texto, ou `null` com o campo vazio);
- na edição, mexer em **qualquer** dos três manda **os três**; não mexer em nenhum não manda
  nenhum — é o que o `PATCH` da Task 5 exige, e uma ficha aberta há uma hora não regrava o modelo
  que outro balcão alterou;
- marca ou modelo vazio é recusado na página com a chave de texto do campo, sem pedido à API.

*Foco de revisão 1, na tela (`controle-de-veiculos.spec.ts`):* na edição de um `Honda Fit 1.5`,
alterar o texto da marca ou do modelo **esvazia o campo de motorização** na hora, à vista; o envio
leva `motorizacao: null` se ninguém escrever outra.

*Telas (`formulario-de-veiculo.spec.tsx`, `lista-de-veiculos.spec.tsx`):*
- o formulário tem marca, modelo e motorização **nessa ordem**, antes do ano, com `maxLength` 60,
  60 e 40; não há "cadastrar novo modelo", não há aviso de "não encontrado", e a sugestão não diz
  de onde veio (DOC-10 §6);
- `cortada` aparece como **texto**;
- a ficha mostra `linhaDoModelo`: `'Toyota Corolla 1.5 · 2015'`, `'Toyota Corolla · 2015'`,
  `'Toyota Corolla 1.5'`, `'Toyota Corolla'`; a lista mostra marca e modelo juntos numa coluna, e
  **não** tem coluna de motorização;
- todo código `MMO_*` das Tasks 3 e 6 tem texto no dicionário; `VEI_MODELO_OBRIGATORIO` sai;
- `rotas.spec.ts`: prova de `/api/marcas-e-modelos/sugerir`, e a prova de `/api/veiculos/criar`
  passa a levar `marca` e `modelo`.

- [ ] **Passo 2: rodar e ver falhar**

Rode: `pnpm --filter @oficina/frontend test`
Esperado: FALHA, módulo `marcas-e-modelos` não encontrado.

- [ ] **Passo 3: implementar pedidos, operação do servidor e rota de repasse**

No desenho de `veiculos.ts` e `operacoes-de-veiculo.ts`: aqui se confere só a **forma** (nível
conhecido, textos com o teto de cada nível); regra é da API.

- [ ] **Passo 4: implementar `controle-de-sugestao.ts`**

Um número de geração por nível: resposta de geração antiga é descartada.

- [ ] **Passo 5: implementar rascunho, envio, formulário, ficha e lista**

`campo-com-sugestao.tsx` é um campo de texto comum com a lista embaixo: ele só mostra o estado e
chama `digitou`, `escolheu` e `fechou`. O texto digitado é sempre o valor do campo — a lista nunca
é a única forma de preencher.

- [ ] **Passo 6: rodar e ver passar**

Rode: `pnpm --filter @oficina/frontend test`, `pnpm build` e `pnpm lint` (raiz).
Esperado: PASSA, zero pulados.

- [ ] **Passo 7: ensaio no Chrome**, contra a API e o PostgreSQL reais: cadastrar com marca nova,
com sugestão escolhida, com a rede da sugestão bloqueada; editar trocando o modelo. O que foi visto
vai para o relatório, com a base semeada à mão para o ensaio dita como tal.

- [ ] **Passo 8: commit**

```bash
git add apps/frontend/src
git commit -m "cadastro de veículo com marca, modelo e motorização sugeridos (RN-10-008, 014)"
```

---

### Task 8: Frontend da tela "Marcas e modelos"

> **Heranças que esta tarefa carrega:**
>
> 1. **O balcão primeiro (ADR-0023).** A entrada na barra é **uma linha** em
>    `apps/frontend/src/app/navegacao.ts`, depois de Veículos; `barra-lateral.spec.tsx` reprova
>    entrada que aponte para página inexistente, e o caso "hoje há clientes e veículos" precisa
>    passar a dizer os três.
> 2. **A orquestração fora do componente**, como na Task 7.
> 3. **A diferença entre dono e mecânico já vem resolvida da API** (Task 6). A tela não mascara
>    nada: ela só não oferece ao mecânico o que ele não pode — renomear, arquivar, "incluir
>    arquivados". Esconder botão não é a guarda; a guarda é a rota.
> 4. **Sem botão de apagar, sem botão de fundir.** A lista que falha mostra "Tentar de novo".
> 5. `RG-008`, `RG-010`, `RG-011`. `pnpm lint` na raiz. Ensaio no Chrome.
>
> **O que esta tela não tem nesta sessão:** documento técnico, quantidade de documentos e o espaço
> usado ("312 de 500 MB") são da CAD-2B. Não deixe lugar vazio nem rótulo prometendo.

**Arquivos:**
- Criar: `apps/frontend/src/marcas-e-modelos/controle-de-marcas.ts`, `estado-de-marcas.ts`, `apps/frontend/src/app/marcas-e-modelos/page.tsx`, `painel-de-marcas-e-modelos.tsx`, `lista-de-marcas.tsx`, `modelo-aberto.tsx`, e as rotas `apps/frontend/src/app/api/marcas-e-modelos/{listar,abrir-modelo,renomear,arquivar,desarquivar}/route.ts`
- Modificar: `apps/frontend/src/marcas-e-modelos/marcas-e-modelos.ts`, `apps/frontend/src/servidor/operacoes-de-marcas-e-modelos.ts`, `apps/frontend/src/app/navegacao.ts`, `apps/frontend/src/i18n/dicionario-pt.ts`, `apps/frontend/src/app/api/rotas.spec.ts`, `apps/frontend/src/app/barra-lateral.spec.tsx`
- Teste: os `.spec` ao lado de cada um

**Interfaces:**
- Consome: as rotas da Task 6 e os tipos `ListaDeMarcas`, `ModeloAberto`, `LinhaDoCatalogo`,
  espelhados na página com conferência de forma.
- Produz: a página `/marcas-e-modelos`, `TELA_DE_MARCAS_E_MODELOS = '/marcas-e-modelos'` em
  `navegacao.ts`, a chave `navegacao.marcas-e-modelos`, e cinco rotas de repasse com corpo
  `{ arquivados? }`, `{ id }`, `{ nivel, id, nome }`, `{ nivel, id }` e `{ nivel, id }`.

- [ ] **Passo 1: escrever o teste que falha**

- a tela mostra as marcas **da oficina**, e em cada uma os modelos com a quantidade de veículos em
  texto; abrir um modelo mostra as motorizações; oficina sem marca nenhuma mostra texto que diz que
  elas aparecem ao cadastrar veículo — **não** há botão de "nova marca";
- para o **mecânico**: nenhum controle de renomear, arquivar, desarquivar nem "incluir arquivados";
- para o **dono**: os quatro; arquivado vem marcado com a **palavra** (RG-011); `MMO_NOME_REPETIDO`
  aparece no campo, com o texto do nível ("já existe nesta marca", para modelo), e o que foi
  digitado não se perde;
- **não existe botão de apagar nem de fundir** em lugar nenhum da tela; `rotas.spec.ts` continua
  sem rota com `apag`, `exclu`, `remov` ou `delet`;
- nenhum identificador aparece no HTML (RG-010); `cortada` aparece em texto;
- **RN-10-015:** nenhum valor do dicionário, em chave `marcas.*`, `veiculo.*` ou `erro.marcas.*`,
  casa `/compatível|compativel|\bserve\b|katashiki|chassi|tração/i`;
- `barra-lateral.spec.tsx`: três entradas, na ordem Clientes, Veículos, Marcas e modelos, e a
  terceira aponta para página que existe;
- as cinco rotas novas têm prova em `rotas.spec.ts`;
- a lista que falha mostra "Tentar de novo"; 401 segue o caminho de sessão encerrada.

- [ ] **Passo 2: rodar e ver falhar**

Rode: `pnpm --filter @oficina/frontend test`
Esperado: FALHA, página `/marcas-e-modelos` não existe.

- [ ] **Passo 3: implementar pedidos, operações e rotas de repasse**

No desenho da Task 7. `nivel` vai no corpo e vira o trecho do caminho da API (`marcas`, `modelos`,
`motorizacoes`); nível desconhecido não chama a API.

- [ ] **Passo 4: implementar o controle e o estado do painel**

`criarControleDeMarcas(nucleo)` e o redutor de `estado-de-marcas.ts`, no desenho de
`controle-de-veiculos.ts` e `estado-de-veiculos.ts`. Depois de renomear, arquivar ou desarquivar, a
lista é **relida** da API; a tela não emenda o estado à mão.

- [ ] **Passo 5: implementar a tela e a entrada na barra**

Os componentes só mostram o estado e chamam o controle. O papel vem da sessão já lida pela moldura.

- [ ] **Passo 6: rodar e ver passar**

Rode: `pnpm --filter @oficina/frontend test`, `pnpm build` e `pnpm lint` (raiz).
Esperado: PASSA, zero pulados.

- [ ] **Passo 7: ensaio no Chrome**, com dono e com mecânico: renomear, renomear para repetido,
arquivar, ver sumir da sugestão do cadastro de veículo, incluir arquivados, desarquivar.

- [ ] **Passo 8: commit**

```bash
git add apps/frontend/src
git commit -m "tela de marcas e modelos: o dono renomeia e arquiva (RN-10-017 a 019)"
```

---

### Task 9: Acerto do DOC-03 e fechamento da sessão

> **Heranças que esta tarefa carrega:**
>
> 1. O DOC-03 ficou desatualizado pela aprovação do DOC-10
>    (`[CONFLITO: DOC-03 §2 e §3 vs ADR-0030]`, DOC-10 §8). Acertar é escrever o que o código
>    **desta sessão** faz, sem regra nova: toda frase nova aponta para a regra do DOC-10 que a rege.
> 2. **Proibição 13:** nenhuma `[PREMISSA]` vira decisão ao ser copiada para o DOC-03. As do plano
>    (lista abaixo) vão para o relatório, para o dono afirmar.
> 3. **Proibição 14:** pendência não é rebaixada para fechar a sessão.
> 4. Skills: `especificar-modulo` para o documento, `sessao-de-implementacao` para o fechamento.

**Arquivos:**
- Modificar: `docs/04-requisitos/modulos/doc-03-veiculos.md`
- Criar: `docs/relatorios/SESSAO-CAD-2A-relatorio.md`

**Interfaces:**
- Consome: a saída real das Tasks 1 a 8.
- Produz: o DOC-03 coerente com o DOC-10, e o relatório da sessão.

- [ ] **Passo 1: acertar o DOC-03, ponto a ponto**

| Onde | Hoje | Passa a dizer |
| --- | --- | --- |
| Cabeçalho | ADR-0004, 0019, 0020 | acrescenta ADR-0030 e a remissão ao DOC-10 |
| §2 | "Chassi, cor, combustível, **motor**, 車検証… ninguém na v1" | "motor" sai da linha; entra a linha "Marca, modelo e motorização como cadastro → DOC-10". Chassi, cor, combustível e 車検証 continuam com ninguém |
| §3 | `modelo`, obrigatório, texto livre | `modelo`: referência obrigatória a modelo da oficina, com a marca vindo pelo modelo; `motorizacao`: referência opcional, do mesmo modelo (DOC-10 §3.4, RN-10-004, RN-10-014) |
| RN-03-002 | "Placa, cliente e modelo são obrigatórios. Placa e modelo não ficam vazios…" | placa e cliente como estão; marca e modelo obrigatórios pela RN-10-014, com o vazio e o só-separador regidos pela RN-10-007 |
| RN-03-012 | "Mecânico cadastra e edita veículo, inclusive trocar o cliente" | acrescenta: e cria marca, modelo e motorização ao fazê-lo (RN-10-016); renomear e arquivar são do dono (RN-10-017) |
| §6, lista | "Placa, modelo, cliente…"; "Procura por placa, modelo ou cliente" | marca e modelo juntos na coluna; a busca casa marca seguida de modelo (RN-10-036) |
| §6, ficha | "Dados, cliente atual e o histórico" | marca, modelo, motorização e ano numa linha só |
| §6, cadastro | "Placa, cliente, modelo, ano…" | marca, modelo e motorização, com sugestão; "Não aparece" ganha katashiki e tração |

O bloco "Anotações da oficina para este modelo" **não** entra no DOC-03 agora: é da CAD-2B.

- [ ] **Passo 2: conferir referências cruzadas**

Rode: `grep -n "texto livre\|Texto livre" docs/04-requisitos/modulos/doc-03-veiculos.md`
Esperado: só a linha de `observacao`. Toda `RN-10-xxx` citada existe no DOC-10.

- [ ] **Passo 3: a bateria inteira, duas vezes seguidas**

```
docker compose up -d --build --wait
pnpm build && pnpm test && pnpm test:integration
pnpm build && pnpm test && pnpm test:integration
pnpm lint
curl -f localhost:3100/health/ready
```

Esperado: tudo passa nas duas, **zero pulados**. A saída vai colada no relatório.

- [ ] **Passo 4: escrever o relatório**

Com a matriz requisito → arquivo → teste para as RN-10-001 a 020, 035, 036 (segunda metade) e 037,
e para os 21 cenários do DOC-10 §5 desta sessão; a saída das quatro medições da Task 4; a tabela da
herança vermelha das Tasks 2 e 5; o modelo usado em cada tarefa (ADR-0017); os cinco limites
conhecidos, com o da motorização por extenso; e as pendências abaixo.

- [ ] **Passo 5: commit e pull request**

```bash
git add docs/04-requisitos/modulos/doc-03-veiculos.md docs/relatorios/SESSAO-CAD-2A-relatorio.md
git commit -m "DOC-03 acertado com o DOC-10 e relatório da CAD-2A"
```

Pull request de `sessao/cad-2a` para a `main`. O merge é do dono do projeto.

---

## O que o relatório leva ao dono

**Premissas do plano, nenhuma afirmada** — cada uma está marcada na tarefa onde nasce:

1. Adoção é "o nome existe na base", e não "o balcão clicou na sugestão" (Task 3).
2. Dentro de marca ou modelo arquivado não se sugere o nível de baixo (Task 3).
3. No `PATCH` do veículo, marca, modelo e motorização andam juntos; a tela esvazia a motorização
   quando marca ou modelo mudam (Tasks 5 e 7).
4. O mecânico não abre modelo arquivado pelo identificador, e a contagem de veículos não soma
   arquivado para ninguém (Task 6).

**Lacunas que continuam abertas:** LACUNA-024 (o conteúdo da base — ela é entregue **vazia**);
LACUNA-021 (a parte povoada; a parte vazia sai medida da Task 4); LACUNA-001 (bloqueia o primeiro
veículo real); a pergunta ao DOC-07 sobre separar marca de modelo na planilha (DOC-10 §8).

**Conflitos a acertar em documento que esta sessão não edita:** os três do início deste plano; o
`CLAUDE.md`, "Estado do projeto", que fala em "versão" (DOC-10 §8); e o mapa de telas, que precisa
da linha "Marcas e modelos".

**Para a CAD-2B:** depende do ADR-0029 e do ADR-0031, **ambos Aceitos em 23/12/2026**; da LACUNA-028 (HEIC),
medida antes da tela; e herda desta sessão as tabelas `oficina.marca` e `oficina.modelo` como alvo
do documento, com `unique (empresa_id, id)` já pronto para a chave composta.
