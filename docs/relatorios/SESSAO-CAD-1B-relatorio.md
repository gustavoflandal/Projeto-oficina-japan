# SESSÃO-CAD-1B — relatório

2026-12-23 · o veículo de ponta a ponta: API, placa única por oficina, telas do balcão e veículos na
ficha do cliente. Cobre as tarefas 8 e 9 do plano `docs/planos/2026-12-22-cadastros-cad1.md`. Branch
`sessao/cad-1b`, aberta a partir da `main` em `8b25c7d`, depois de o dono mesclar o PR #3 (CAD-1A).

**O que ainda falta:**

1. **Uma decisão do dono** sobre um caminho em que o mecânico chega a veículo arquivado (seção logo
   abaixo).
2. **O pull request** para a `main`, que não foi aberto. Na cópia usada para este relatório a branch
   não aparece no remoto do GitHub. O merge é do dono.

## Precisa do dono: o mecânico e o veículo arquivado

`[PREMISSA]` escrita na `RN-03-010` `[INVIOLÁVEL]` do DOC-03 e **não afirmada**.

Quem tenta cadastrar a placa de um veículo arquivado recebe a recusa `VEI_PLACA_DE_ARQUIVADO` **com o
identificador do veículo**, e a ficha abre por identificador para os dois papéis (e pode ser editada
por eles, outra premissa). É simétrico à `RN-02-014` do cliente e exige já saber a placa. Mas é
exceção ao "o mecânico não o recebe, nem pedindo" do ADR-0028. A tela não oferece esse atalho; o
identificador está na resposta da API.

**Ou o dono afirma a ressalva, ou o identificador sai da recusa para o mecânico.**

## As duas tarefas

| Tarefa | O que entregou | Commits de código | Rodadas de correção |
| --- | --- | --- | --- |
| 8 | API do veículo, migração 0007, `GET /veiculos?cliente=` | `116f767`, `80311c6`, `2fd14f1`, `7b8c2a1` | 2 |
| 9 | Telas de lista, ficha, cadastro e edição; veículos na ficha do cliente; filtro de arquivados | `5afdbb6`, `6859785`, `ba30ae5` | 1 |

- **Tarefa 8, rodada 1** (`80311c6`, `2fd14f1`): a busca do mecânico deixou de casar nome de cliente
  arquivado; entrou a rota dos veículos de um cliente; o parâmetro mudou de nome.
- **Tarefa 8, rodada 2** (`7b8c2a1`): o ADR-0027.
- **Tarefa 9, rodada 1** (`ba30ae5`): o ADR-0028 e a corrida de papel (Q-M1).

Os demais commits da branch são de plano e documento: `7bde561`, `6cc721a`, `9138da3`, `a52d2e5`,
`95f3eb0`, `3022ffa`, `469c4c3`, `18e290f`, `bb3a53a`, `149c464` e `53ecf7a`.

## Processo: um commit escapou da revisão

**O `7b8c2a1`, que implementa o ADR-0027 no servidor, não estava em nenhum pacote de revisão. A
falha foi do controlador:** despachou o conserto, recebeu DONE e seguiu para a tarefa seguinte sem
rerrevisar. O livro da sessão chegou a registrar "revisão limpa", o que não valia para esse commit.

**Foi pego pela conferência das faixas de commits que cada revisão cobria, na escrita deste
relatório, e não por acaso.** A rerrevisão da tarefa 8 parava em `2fd14f1`.

Revisado depois, no Fable 5.2: **CONFORME com o ADR-0027, 0 Grave, 1 Importante (documental),
7 Menores.** A bateria não foi repetida nessa revisão. O que ela conferiu:

- A máscara está **na própria consulta**: `case when c.arquivado and` não-dono
  `then json_build_object('id', null, 'nome', null, 'arquivado', true)`. **O nome não sai do banco**,
  então não há caminho que esqueça de apagá-lo. Há uma única consulta de lista, com uma única
  projeção; `busca`, `cliente=` e `cliente_arquivado=` só mexem no `where`, então toda combinação
  mascara **por construção**. É a diferença entre uma regra garantida pelo desenho e uma garantida
  por disciplina.
- Um limite desse desenho: quem decide se mascara é um parâmetro que o serviço passa à consulta.
  Hoje há um só chamador, e o que não for `true` mascara (R-M2).
- O papel vem de `autorEhDono`, na **mesma transação e conexão** da consulta. Do token vem só a
  identidade.
- A ficha continua entregando nome e identificador aos dois papéis: a `RN-02-014` está intacta.
- Nenhuma asserção foi afrouxada.

O Importante era **documental** e foi pago em `53ecf7a`: o DOC-03 §6 e a `RN-02-014` do DOC-02 agora
descrevem as duas formas por papel e dizem que a diferença é **da consulta, não da tela**. O ADR-0028
tinha ganhado documento; o 0027 não.

## Modelos (ADR-0017)

| Trabalho | Modelo |
| --- | --- |
| Implementação da tarefa 8 e o conserto do I-1 | **Sonnet 5.6** |
| Implementação da tarefa 9 e o conserto dela | **Sonnet 5.6** |
| Revisão e rerrevisão das tarefas 8 e 9, e a revisão do `7b8c2a1` | Fable 5.2 |
| Este relatório | Sonnet 5.6 |

O relatório da tarefa 8 não diz em que modelo foi feito o `7b8c2a1` (ADR-0027).

**Desvio do ADR-0017, por falha do controlador.** As duas tarefas tocam regra `[INVIOLÁVEL]`
(`RN-03-003`, `RN-03-011`, `RG-002`, `RN-02-013`, `RN-03-010`), que a tabela põe na faixa Alta
(Fable 5.2), e o controlador despachou as duas em Sonnet. **Os dois implementadores apontaram isso
por conta própria, antes de qualquer revisor.** É a mesma falha que o relatório da CAD-1A registrou,
repetida.

O remédio escolhido foi revisar no Fable 5.2 com atenção dobrada, em vez de refazer trabalho já
provado por defeitos plantados. **Resultado:** as duas revisões disseram que as partes invioláveis
que examinaram estão sólidas, conferidas no código. O achado sobre regra inviolável que a primeira
trouxe (I-1) era de decisão tomada por leitura, não de erro de execução.

O `7b8c2a1` ficou fora dessas revisões e foi revisado à parte (seção "Processo"). O relatório da
tarefa não registra o modelo dele nem anota ali o desvio (R-M6).

## Decisões

**Aceitas nesta sessão, afirmadas pelo dono em 23/12/2026:**

- **ADR-0027:** na lista de veículos o mecânico não recebe o nome do cliente arquivado; vê, em texto,
  que o cliente está arquivado. Ao abrir o veículo o nome aparece, marcado (`RN-02-014`). Para o dono
  nada muda. Resolve o choque entre a `RN-02-013` `[INVIOLÁVEL]` e a `RN-02-014`, que nenhuma das
  duas previa na lista de veículos.
- **ADR-0028:** a lista de veículos ganha o filtro de arquivados, só para o dono, e dali se
  desarquiva. Sem confirmação ao arquivar. **Fecha a LACUNA-023.**

**Pendência da CAD-1A resolvida no começo da sessão:** o dono afirmou os ADR-0024, 0025 e 0026,
registrados em `6cc721a`. O ADR-0021 continua "Aceita (leitura a confirmar)".

**Rulings do controlador, sem ADR.** Não são decisão do dono:

- A migração `0007` fica, embora fora do brief: sem a forma normalizada do modelo, a busca por
  modelo não funciona.
- `GET /veiculos?cliente=<id>` entra, porque a ficha do cliente precisa dos veículos dele.
- O parâmetro `cliente_arquivado` (alarga a busca pelo nome) foi separado de `arquivados` (veículo).
- Na lista, sai também o **identificador** do cliente arquivado, além do nome. **Não cria barreira
  nova:** o identificador do veículo, na mesma linha, já dá nome e identificador por
  `GET /veiculos/:id`, que é o que o ADR-0027 manda. Só deixa limpa a letra da `RN-02-013`.
- Critério para estender regra `[INVIOLÁVEL]` a caso que ela não previu: estender para negar é
  seguro; para permitir, só o dono autoriza.

## O que foi achado e consertado

Em ordem de gravidade. As revisões das tarefas não acharam nada Grave e acharam três Importantes. A
revisão do `7b8c2a1` achou mais um, documental, tratado na seção "Processo".

### 1. Cliente arquivado chegando ao mecânico pela busca de veículos (I-1)

O mecânico digitava o nome de um cliente arquivado e recebia o carro dele. A `RN-02-013`
`[INVIOLÁVEL]` proíbe isso "nem pedindo". Consertado em `80311c6` e, para a lista, em `7b8c2a1`
(ADR-0027). Placa e modelo continuam achando o carro para os dois papéis. O papel é lido no banco a
cada pedido.

### 2. Arquivar veículo era caminho só de ida na tela (C-I1, LACUNA-023)

O dono arquivava com um clique, sem confirmação. Saindo da ficha, o veículo sumia de lista, busca e
ficha do cliente, e **a placa continuava ocupada**: nem recadastrar resolvia. Consertado em
`ba30ae5` pelo filtro do ADR-0028. O veículo desarquivado volta à operação com a mesma placa;
cadastrar essa placa de novo continua recusado, agora como repetida (`RN-03-003`).

O fecho da LACUNA-023 dizia "a placa volta a servir", o que contraria a `RN-03-003`. Corrigido em
`149c464`.

### 3. Quilometragem apagada em silêncio por texto mal convertido (I-2)

Risco medido no contrato da API, antes de haver tela: `Number('82000,5')` é `NaN`, o JSON grava
`null`, e a edição **apagaria a quilometragem respondendo 200**. Virou requisito da tarefa 9. A tela
distingue vazio, valor e inválido; `null` só sai com a caixa "Deixar o veículo sem …" marcada; a
edição manda só o que mudou. `Number()` cru plantado de volta derruba 41 testes.

### 4. Menor consertado

**Q-M1:** se o dono virasse mecânico com um pedido de lista no ar, a resposta antiga podia entrar na
tela com os nomes. Hoje o pedido é descartado e refeito.

### As quatro vezes em que a verificação corrigiu o controlador

Ficam registradas porque mostram a verificação funcionando.

1. **A divisão do I-1 não parava em pé.** O controlador decidiu que o nome ficava na lista e saía só
   da busca, e chegou a chamar isso de decidido. A rerrevisão mostrou que a lista sem busca entregava
   o nome de qualquer jeito, até o teto de 200. Foi ao dono e virou o ADR-0027.
2. **O nome do parâmetro mentia.** `arquivados=incluir` em `/veiculos` não trazia veículo arquivado,
   só alargava a busca pelo cliente, e ocupava o nome que o filtro da LACUNA-023 ia precisar. Quem
   apontou foi o implementador; virou `cliente_arquivado` antes de qualquer tela usar.
3. **A instrução contrariava a regra.** O controlador mandou provar que, depois de desarquivar, "a
   placa volta a servir". Pela `RN-03-003` ela continua recusada, porque o veículo voltou a existir
   ativo. A rerrevisão apontou; obedecida ao pé da letra, a instrução geraria um teste contra a
   regra.
4. **A razão dada para tirar o identificador estava errada.** O controlador disse, no livro e ao
   dono, que isso fechava um caminho, porque com o identificador um `GET /clientes/:id` daria o nome.
   A revisão do `7b8c2a1` desmontou: o identificador do veículo, na mesma linha, já leva ao nome. A
   mudança continua boa; a razão não era aquela.

### Relatos dos implementadores contra o próprio trabalho

- O desvio de modelo, nas duas tarefas.
- O backend deixado **vermelho de propósito** (6 falhas na integração) antes do conserto do filtro,
  sinal de que os testes novos medem a regra.
- O identificador do cliente tirado da lista **além do pedido**, e declarado como premissa. A
  justificativa que o acompanhava não se sustenta (item 4 acima).
- As suposições marcadas como premissa em vez de decididas. Na tarefa 8, parte delas está em
  `[PREMISSA]` no código; **as da tarefa 9 estão só no relatório da tarefa**, sem marcador no código.
- Os documentos atrasados (LACUNA-023 e DOC-03 §6) apontados e não editados, por fora do escopo;
  acertados em `18e290f`.
- A LACUNA-022 sem a placa, o fecho da LACUNA-023 e a branch no `CLAUDE.md`, apontados pelo escritor
  deste relatório; acertados em `149c464`.

## Matriz

Caminhos do backend relativos a `apps/backend/`; os do frontend (`frontend:`), a
`apps/frontend/src/`. `veiculo.spec.ts` e os demais testes de integração estão em
`test/integracao/`.

| Regra | O que diz | Cumprida por | Afirmada por |
| --- | --- | --- | --- |
| RN-03-001 `[INVIOLÁVEL]` | Veículo é de uma oficina; consulta sem contexto falha | `migracoes/0004_cliente_e_veiculo.sql`, `src/cadastro/veiculo.repositorio.ts` | `veiculo.spec.ts`, `isolamento-das-tabelas.spec.ts`, `contrato-de-tabelas.spec.ts` |
| RN-03-002 | Placa, cliente e modelo obrigatórios; placa só de separadores recusada | `src/cadastro/veiculo.service.ts`, `migracoes/0004_cliente_e_veiculo.sql` | `veiculo.spec.ts`, `isolamento-das-tabelas.spec.ts` |
| RN-03-003 `[INVIOLÁVEL]` | Placa não se repete na oficina; a do arquivado continua ocupada | `migracoes/0004_cliente_e_veiculo.sql` (índice único), `src/comum/forma-normalizada.ts`, `src/cadastro/veiculo.service.ts` | `veiculo.spec.ts` (cenários e concorrência), `isolamento-das-tabelas.spec.ts`, `src/comum/forma-normalizada.spec.ts` |
| RN-03-004 | Placa gravada e exibida como digitada | `src/cadastro/veiculo.service.ts`, `veiculo.repositorio.ts`; frontend: `app/veiculos/lista-de-veiculos.tsx` | `veiculo.spec.ts`; frontend: `app/veiculos/lista-de-veiculos.spec.tsx` |
| RN-03-005 `[INVIOLÁVEL]` | Placa estranha é gravada com aviso, sem bloquear | `src/comum/forma-normalizada.ts`, `src/cadastro/veiculo.service.ts`; frontend: `app/veiculos/ficha-do-veiculo.tsx` | `veiculo.spec.ts`, `src/comum/forma-normalizada.spec.ts`; frontend: `app/veiculos/lista-de-veiculos.spec.tsx` |
| RN-03-006 `[INVIOLÁVEL]` | Ano e quilometragem inteiros | `src/cadastro/veiculo.service.ts`, `migracoes/0004_cliente_e_veiculo.sql`; frontend: `veiculos/digitado.ts`, `veiculos/envio.ts` | `veiculo.spec.ts`, `isolamento-das-tabelas.spec.ts`; frontend: `veiculos/digitado.spec.ts`, `veiculos/envio.spec.ts` |
| RN-03-007 `[INVIOLÁVEL]` | Vencimento do shaken é data em JST | `src/comum/data-jst.ts`, `src/cadastro/veiculo.service.ts`, `migracoes/0004_cliente_e_veiculo.sql` | `src/comum/data-jst.spec.ts`, `veiculo.spec.ts`, `isolamento-das-tabelas.spec.ts`; frontend: `veiculos/digitado.spec.ts` |
| RN-03-008 | Vencido é anterior a hoje em JST | `src/cadastro/veiculo.repositorio.ts`, `src/comum/data-jst.ts` | `veiculo.spec.ts`; frontend: `app/veiculos/lista-de-veiculos.spec.tsx` |
| RN-03-009 | Quilometragem menor é aceita com aviso | `src/cadastro/veiculo.service.ts`; frontend: `app/veiculos/ficha-do-veiculo.tsx` | `veiculo.spec.ts`; frontend: `app/veiculos/lista-de-veiculos.spec.tsx` |
| RN-03-010 `[INVIOLÁVEL]` | Apagar não existe; arquivado sai da busca; só o dono o inclui (ADR-0028) | `src/cadastro/veiculo.controller.ts`, `veiculo.service.ts`, `veiculo.repositorio.ts`, `migracoes/0004_cliente_e_veiculo.sql` (sem `delete`); frontend: `app/veiculos/lista-de-veiculos.tsx` | `veiculo.spec.ts`; frontend: `app/api/rotas.spec.ts`, `app/veiculos/lista-de-veiculos.spec.tsx`, `veiculos/controle-de-veiculos.spec.ts` |
| RN-03-011 `[INVIOLÁVEL]` | Só o dono arquiva e desarquiva | `src/cadastro/veiculo.controller.ts`, `src/seguranca/guarda-de-acesso.ts`; frontend: `app/veiculos/ficha-do-veiculo.tsx` | `veiculo.spec.ts`; frontend: `app/veiculos/lista-de-veiculos.spec.tsx` |
| RN-03-012 | Mecânico cadastra e edita, inclusive troca o cliente | `src/cadastro/veiculo.controller.ts`, `veiculo.service.ts` | `veiculo.spec.ts` |
| RN-03-013 `[INVIOLÁVEL]` | Trocar o cliente não move o histórico | `src/cadastro/veiculo.service.ts` | `veiculo.spec.ts` (só parcial: ver abaixo) |

São 13 regras, todas com algum teste. Os limites:

- **RN-03-013:** ordem de serviço ainda não existe. O teste só afirma que o registro do veículo é o
  mesmo depois da troca. A OS terá de provar o resto.
- **RN-03-002:** a falta de placa e de modelo é afirmada na edição (mesma validação do cadastro); no
  cadastro, os testes afirmam a falta de cliente e a placa só de separadores.
- **Os 21 cenários do DOC-03 §5** têm teste com o mesmo nome. O plano falava em 15
  (`[CONFLITO]` apontado pelo implementador); valeram os 21.
- **DOC-03 §6:** o histórico de ordens de serviço na ficha fica para o DOC-05. A tela tem um controle
  que o §6 não lista (ver "Premissas").

### Fora do DOC-03

| Requisito | Arquivo | Teste |
| --- | --- | --- |
| RN-02-013 e ADR-0027 | `src/cadastro/veiculo.repositorio.ts`, `veiculo.service.ts`; frontend: `app/veiculos/cliente-do-veiculo.tsx` | `veiculo.spec.ts`; frontend: `app/veiculos/lista-de-veiculos.spec.tsx`, `veiculos/controle-de-veiculos.spec.ts` |
| ADR-0026, marca da sessão nas rotas novas | `src/seguranca/guarda-de-acesso.ts` (sem mudança) | `veiculo.spec.ts`, `marca-de-sessao.spec.ts` |
| Veículos na ficha do cliente (DOC-02 §6) | `src/cadastro/veiculo.service.ts`; frontend: `app/veiculos/veiculos-do-cliente.tsx` | `veiculo.spec.ts`; frontend: `app/veiculos/lista-de-veiculos.spec.tsx` |

## Saída real dos comandos

Medida pelo controlador no commit `18e290f` e colada como está. Depois dele entraram `bb3a53a`,
`149c464` e `53ecf7a`, que mudam só documentos.

`pronto-cad1b-01-lint-build.txt`

```
# CAD-1B — definição de pronto, saída real, medida pelo controlador

Commit:   18e290f4dd0b0ad5e3f1458e1daff9229f104392
Branch:   sessao/cad-1b
Data:     2026-12-23T21:20:53Z (UTC)
Node:     v22.23.5   pnpm: 9.0.0
Postgres: PostgreSQL 16.15 (Ubuntu 16.15-0ubuntu0.24
TESTE_BANCO_URL_ADMIN=postgres://postgres@127.0.0.1:5432/postgres

## $ pnpm lint   (raiz: tsc nos dois pacotes + prettier --check)
exit=0
Scope: 2 of 3 workspace projects
apps/backend lint$ tsc -p tsconfig.json --noEmit
apps/frontend lint$ tsc --noEmit
apps/frontend lint: Done
apps/backend lint: Done
Checking formatting...
All matched files use Prettier code style!

## $ pnpm build
exit=0
○  (Static)   prerendered as static content
ƒ  (Dynamic)  server-rendered on demand
```

`pronto-cad1b-02-bateria.txt`

```
# CAD-1B — bateria, duas execuções seguidas, no commit 18e290f

## EXECUÇÃO 1

### $ pnpm test
exit=0
apps/backend test:  Test Files  22 passed (22)
apps/backend test:       Tests  523 passed (523)
apps/backend test:    Duration  10.09s (transform 765ms, setup 0ms, import 3.40s, tests 3.77s, environment 2ms)
apps/frontend test:  Test Files  31 passed (31)
apps/frontend test:       Tests  1554 passed (1554)
apps/frontend test:    Duration  10.12s (transform 1.16s, setup 0ms, import 2.93s, tests 2.67s, environment 3ms)
ocorrências de 'skipped': 0

### $ pnpm test:integration
exit=0
 Test Files  12 passed (12)
      Tests  1140 passed (1140)
   Duration  52.19s (transform 852ms, setup 0ms, import 3.61s, tests 47.33s, environment 1ms)
ocorrências de 'skipped': 0

## EXECUÇÃO 2

### $ pnpm test
exit=0
apps/backend test:  Test Files  22 passed (22)
apps/backend test:       Tests  523 passed (523)
apps/backend test:    Duration  10.69s (transform 878ms, setup 0ms, import 3.46s, tests 4.18s, environment 2ms)
apps/frontend test:  Test Files  31 passed (31)
apps/frontend test:       Tests  1554 passed (1554)
apps/frontend test:    Duration  10.90s (transform 1.42s, setup 0ms, import 3.16s, tests 3.03s, environment 3ms)
ocorrências de 'skipped': 0

### $ pnpm test:integration
exit=0
 Test Files  12 passed (12)
      Tests  1140 passed (1140)
   Duration  52.58s (transform 854ms, setup 0ms, import 3.53s, tests 47.80s, environment 1ms)
ocorrências de 'skipped': 0
```

**A integração exige `TESTE_BANCO_URL_ADMIN`.** Sem a variável ela falha alto, de propósito, em vez
de pular calada.

Da linha de comandos do `CLAUDE.md`, a saída acima **não inclui** `docker compose up` nem
`curl /health/ready`. O implementador da tarefa 9 relata que `/health/ready` respondeu `PRONTO`
durante o ensaio e que `docker compose up` não rodou (sem daemon).

O ensaio no Chrome (58 de 58, com os dois papéis e duas oficinas, sobre `ba30ae5`) foi relatado pelo
implementador, é manual e **não faz parte da bateria**. Roteiro e capturas em
`.superpowers/sdd/2026-12-22-cadastros-cad1/task-9-telas/`.

## Premissas a confirmar

Além da que está destacada no começo:

| Premissa | Observação |
| --- | --- |
| `82.000` é oitenta e dois mil; `82,000` é recusado | Na dúvida, recusa |
| Data do shaken digitada como texto (`dd/mm/aaaa` ou `aaaa-mm-dd`), sem calendário | Atrito no balcão. **Candidata à SHA-1.** Quem digitar na ordem mês-dia pode errar sem perceber (Q-M8) |
| "Deixar o veículo sem …" explícito vale para quilometragem, ano e shaken | |
| A lista tira do mecânico também o identificador do cliente arquivado | O ADR-0027 fala do nome. Não cria barreira nova |
| `?cliente=<id>` responde ao mecânico também para cliente arquivado | Extensão da `RN-02-014` |
| Caixa "Procurar também pelo nome de cliente arquivado", só do dono | Não está no DOC-03 §6 (C-M1, proibição 15) |
| Cliente arquivado não recebe veículo novo nem transferido | O código cita `RN-02-008`, que não diz isso |
| Veículo arquivado abre e é editado pelos dois papéis por identificador | Ligada à premissa destacada |
| Aviso de placa só no cadastro e quando a placa muda | |
| Lista por placa, teto de 200; placa até 50, modelo 200, observação 2000; ano 1 a 9999; quilometragem até 9 999 999 | |
| Pontas do texto aparadas; a auditoria da troca de dono não guarda quem era o dono | Sem a OS, o dono anterior se perde (M-6) |

## Um achado de produto: o limite medido do `RG-002`

- `82000.00000000000001` no JSON chega como `82000`: o `JSON.parse` arredonda antes de qualquer
  código.
- Literal SQL `82000.5` em coluna inteira vira `82001`. **O banco só recusa a fração quando ela vem
  como texto ou parâmetro**, que é como a API grava.
- O comentário da migração `0004` promete mais do que isso. Migração aplicada não se edita.

**O importador da IMP-1 tem de conferir inteiro na aplicação.** A nota ainda não está na
arquitetura nem no DOC-07.

## Lacunas

- **LACUNA-023:** aberta na tarefa 8 e **fechada pelo ADR-0028**.
- **LACUNA-022:** passa a valer também para o veículo, porque a **placa** viaja na linha de consulta
  (`?busca=`), como o nome. Registrado na lacuna em `149c464`.
- **LACUNA-001 (APPI):** continua **bloqueando o primeiro dado real**, agora também o do veículo.
- **LACUNA-014** continua bloqueando produção; **017** (revogação) e **020** continuam abertas.

## Débitos

- O importador conferir inteiro (IMP-1) e gravar `modelo_normalizado`.
- Linha de veículo anterior à `0007` só é achada pelo modelo depois de o modelo ser gravado de novo.
  A aplicação não tinha rota que criasse veículo antes.
- Idioma `'pt'` fixo nos textos do veículo; se o japonês voltar, `82.000` e `dd/mm/aaaa` têm de ser
  relidos por idioma (C-M3). Sem marcador `[DEBITO]` no código.
- Histórico de ordens de serviço na ficha (DOC-05). Sem marcador `[DEBITO]` (C-M2).
- Confirmação ao arquivar: candidata se o uso real mostrar arquivamento por engano.
- Edição concorrente do mesmo campo: quem grava por último vence.
- Seguem os débitos da CAD-1A, menos "a ficha do cliente não lista os veículos", que foi pago.

## Pendentes adiados

Ficam para a revisão ampla, que **não foi feita**.

| Item | O que é |
| --- | --- |
| M-1 | Teste do arquivamento concorrente depende de espera de 300 ms; se errar, erra passando |
| M-2 | "Hoje em JST" depende do formato de localidade do ICU |
| M-3 | A `0007` não tem asserção própria em `migracoes.spec.ts` |
| M-5 | Premissas do veículo que não chegaram ao DOC-02 nem ao DOC-03 |
| M-7 | Veículo usa utilitários que moram em arquivos de cliente |
| M-8 | O aviso de quilometragem menor se contorna limpando o campo |
| Q-M2 | O pedido no ar usa a marca da sessão como chave, e não a geração |
| Q-M3 | Falha do seletor de cliente não passa pelo tratamento comum |
| Q-M4 | Uma falha alheia reabilita o botão durante uma gravação |
| Q-M5 | Campo desabilitado sem diferença visível |
| Q-M6 | `veiculos?:` opcional na ficha do cliente esconde a falta (espírito da proibição 3) |
| Q-M7 | Arrumação: componente em pasta de cliente, apoio de teste na árvore de produção e outros |
| Q-M8 | A data do shaken não é confirmada por extenso |
| Testes | Falta `POST` da mesma placa após desarquivar; dono achando por placa e modelo carro de cliente arquivado; mecânico com `cliente=` e nome do arquivado |

Menores da revisão do `7b8c2a1` (numerados com R para não confundir com os da tarefa 8):

| Item | O que é |
| --- | --- |
| R-M1 | Posições de parâmetro da consulta amarradas à ordem do vetor |
| R-M2 | A decisão de mascarar é parâmetro do chamador, e o papel é lido em instrução separada |
| R-M3 | Sem teste das combinações de `cliente=` com `busca` e `cliente_arquivado` |
| R-M4 | O teste do dono rebaixado depende da ordem da lista |
| R-M5 | O comentário da premissa do identificador não diz que a extensão é inócua |
| R-M6 | O relatório da tarefa não registra o modelo do `7b8c2a1` |
| R-M7 | `autorEhDono` mora no serviço de cliente; agora roda em toda lista de veículos |

M-4 (limite do `RG-002`) está na seção própria. M-6, C-M1, C-M2 e C-M3 estão nas premissas e nos
débitos. C-M4 (falta da saída inteira da bateria) se resolve com a seção de saída acima.

**Só um ambiente de verdade resolve:** se o proxy de produção deixa passar o cabeçalho
`x-oficina-sessao` (se cortar, toda gravação é recusada), e se `docker compose up` sobe limpo com a
`0007`. Não há ambiente de Tóquio.

## O que o dono precisa fazer na própria máquina

1. **`git pull`** na branch `sessao/cad-1b`. Se ela não estiver no GitHub, precisa ser publicada
   antes.
2. **Recriar o banco de desenvolvimento**, porque a migração `0007` acrescenta coluna. Pela leitura
   do arquivo, ela só acrescenta e nenhuma migração anterior mudou nesta sessão, então aplicá-la
   sobre o banco que já está na `0006` deveria bastar; recriar é o caminho sem surpresa. Nenhum dos
   dois foi testado na máquina do dono, e recriar apaga o que houver no banco.

Depois: decidir a ressalva do identificador, confirmar as premissas e o ADR-0021, e abrir ou
aprovar o pull request.
