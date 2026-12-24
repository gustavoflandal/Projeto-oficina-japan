# Segurança e multiempresa

Estado: Rascunho para revisão · 20/12/2026

## Isolamento

Base única com `tenant_id` em toda tabela de dado de oficina e política RLS que **nega por
omissão** (RG-001). `USING (true)` e `IS NULL OR` são proibidos no DOC-00 §7.

O isolamento é verificado por teste de integração contra PostgreSQL real, não por disciplina de
quem escreve a consulta. A sessão FND-2 só fecha com teste que prove que o inquilino A não
enxerga linha do inquilino B em nenhuma das tabelas.

## Acesso

Autenticação herdada da fundação do portfólio (ADR-0012). Um usuário pertence a um inquilino.
Permissão interna (dono × mecânico) decidida pelo ADR-0020, com o papel na coluna
`plataforma.usuario.papel` e **lido no banco a cada pedido**, dentro da unidade de trabalho, para
que mudança de papel valha na hora.

## De onde vem, de fato, a garantia da RG-001

Apurado e medido na CAD-1 Task 3, em PostgreSQL 16. O projeto repete que "sem contexto de oficina
a consulta **falha**, não devolve conjunto vazio". É verdade, mas por **dois** motivos diferentes,
e quem souber só o primeiro pode tirar a garantia sem perceber:

| Estado da conexão | `current_setting('app.empresa_id')` devolve |
| --- | --- |
| Nova, variável nunca definida nela | **erro**: `unrecognized configuration parameter` |
| Reaproveitada do pool, depois de um `set_config(..., true)` que já foi confirmado | **texto vazio, sem erro** |
| `''::uuid`, o cast da política | **erro**: `invalid input syntax for type uuid: ""` |

Como `set_config(..., true)` é local à transação, a variável **continua existindo com valor vazio**
depois do commit. Então, na conexão reaproveitada — que é o caso comum em produção, não a exceção —
quem faz a consulta falhar **não** é a leitura estrita da variável: é o **cast para `uuid`** dentro
da política.

Consequências práticas:

1. A política RLS tem de manter o `::uuid`. Comparar como texto (`empresa_id::text = current_setting(...)`)
   passaria a devolver conjunto vazio em conexão reaproveitada, em silêncio, que é exatamente a
   falha que a RG-001 existe para impedir.
2. Código que leia a variável fora de uma política, para conferir contexto, **não pode** confiar em
   receber erro: pode receber texto vazio. Tem de comparar, como a guarda de acesso faz.
3. Teste que prove "falha sem contexto" numa conexão nova prova o primeiro motivo, não o segundo. O
   segundo só aparece em conexão que já serviu uma transação com contexto.
4. **Manter o `::uuid` é necessário e não é suficiente.** A forma estrita de um argumento e o cast
   cobrem estados de conexão **diferentes**, e tirar qualquer um dos dois cala a consulta em algum
   estado:

   | Política | Conexão nova | Conexão reaproveitada |
   | --- | --- | --- |
   | `= current_setting(x)::uuid` (a atual) | erro: parâmetro desconhecido | erro: `""` não é uuid |
   | `empresa_id::text = current_setting(x)` | erro | **0 linhas, sem erro** |
   | `= current_setting(x, true)::uuid` | **0 linhas, sem erro** (`NULL::uuid` é nulo, e `= NULL` não casa) | erro pelo cast |
   | `= nullif(current_setting(x), '')::uuid` | **0 linhas, sem erro** | **0 linhas, sem erro** |

   Medido com papel comum e RLS `ENABLE + FORCE`, em `select`, `count`, busca por chave, `update` e
   `delete`. O `insert` falha em todas, pela cláusula `WITH CHECK`.

5. Só a **consulta da guarda de acesso** se comporta como o item 4 descreveria, porque ali a
   comparação é feita em TypeScript e não em SQL: a leitura devolve vazio, a comparação com o token
   não bate, e lança. Pela resposta é indistinguível; a diferença está na causa do erro.

6. `DISCARD ALL` **não** apaga a variável. Conexão devolvida ao pool continua com o valor vazio.

7. A bateria pega as quatro mutações da tabela, por dois caminhos independentes: o contrato de
   tabelas compara a política com a forma estrita **literal**, e o teste de isolamento afirma que a
   leitura **falha** numa conexão que acabou de servir outra oficina. Quem mexer na política tem de
   derrubar os dois para passar.

## O que a política não vê: chave estrangeira e migração

Apurado e medido na CAD-1 Task 5, em PostgreSQL 16.15, com dono comum (sem superusuário, sem
`BYPASSRLS`) e RLS `ENABLE + FORCE`.

**A conferência de chave estrangeira não passa pela RLS.** Ao gravar a linha filha, o PostgreSQL
procura a linha mãe como o dono da tabela e **sem** aplicar a política, mesmo com `FORCE`. Com
chave só em `cliente_id`, a aplicação, no contexto da oficina A, grava veículo da A ligado a
cliente da B, e nenhuma política é violada: a linha gravada é da A. É a RG-001 furada por dentro.
Quem impede é a chave que carrega a oficina — `(empresa_id, cliente_id)` contra a restrição única
`(empresa_id, id)` da tabela mãe. Toda tabela de dado de oficina que for alvo de chave estrangeira
leva essa restrição única, e toda chave entre tabelas de oficina é composta. O teste de isolamento
troca a chave composta pela simples numa transação desfeita e mostra a ligação cruzada entrando.

**Migração roda como dono, e o `FORCE` vale para o dono.** O que uma migração pode fazer sobre
tabela de oficina **já povoada**, sem contexto de oficina:

| Instrução | Dono comum, sem contexto |
| --- | --- |
| `ADD CONSTRAINT ... CHECK` | passa: a conferência das linhas não usa a política |
| `ADD COLUMN ... NOT NULL DEFAULT <constante>`, `SET NOT NULL` | passa |
| `CREATE [UNIQUE] INDEX` | passa |
| `UPDATE` de preenchimento | **falha**: `unrecognized configuration parameter "app.empresa_id"` |
| `ADD FOREIGN KEY` | **falha** do mesmo jeito: a validação é uma consulta, e passa pela política. **Falha também com a tabela vazia** (CAD-2A Task 4, abaixo) |
| `ADD FOREIGN KEY ... NOT VALID` seguido de `VALIDATE CONSTRAINT` | o primeiro passa, o segundo **falha** |

`UPDATE` e `ADD FOREIGN KEY` passam com superusuário, que ignora a RLS (medido). Por isso o teste
de migrações sobre banco povoado aplica a pasta real com dono comum: migrar com superusuário
esconderia as que falham. Chave estrangeira declarada no próprio `CREATE TABLE` não valida nada, porque a tabela
nasce vazia — é o caso de `oficina.veiculo`.

### Como validar chave sobre tabela povoada, e o que **não** fazer

**Não valide oficina por oficina dentro de contexto.** Medido: `ADD FOREIGN KEY` no contexto da
oficina A **passa** e a restrição sai com `convalidated = true` **tendo uma linha da oficina B que a
viola**. A validação enxerga só o que a política deixa ver, e o PostgreSQL registra como validado o
que ele conseguiu checar. O resultado é pior que não ter restrição: é uma restrição que o banco
afirma ter validado e que não vale. Esta frase substitui um remédio errado que esteve escrito aqui.

O que funciona: desligar o `FORCE` das **duas** tabelas, a que referencia e a referenciada, pelo
tempo da validação, e religar em seguida, na mesma migração. Desligar só na filha **falha**.

**`CHECK` não tem esse defeito, medido na CAD-1 Task 6.** Uma restrição `CHECK` acrescentada por
dono comum, sem contexto, sobre tabela povoada com `FORCE`: entra e fica validada quando o dado
está certo, e **falha** quando há linha que a viola, em vez de ficar validada por cima. A validação
falsa é problema de **chave estrangeira**, cuja checagem é uma consulta à tabela referenciada e
portanto passa pela política. Quem ler a LACUNA-021 não deve concluir que toda restrição tem o
problema: a `0005` acrescentou um `CHECK` exatamente assim e se comportou como devia.

### Tabela vazia não muda o resultado: a medição da CAD-2A Task 4

Medido em 24/12/2026, em PostgreSQL 16.15, com dono comum (sem superusuário, sem `BYPASSRLS`), a
política de `plataforma.aplicar_rls` e chave composta `(empresa_id, mae_id)` contra a restrição
única `(empresa_id, id)`, acrescentada por `ALTER TABLE`. Cada linha abaixo é uma afirmação de
`apps/backend/test/integracao/chave-composta-sob-force.spec.ts`, que fica na bateria: se o servidor
mudar de comportamento, é ali que aparece. O que segue vale para essa versão e esse cenário; fora
deles, meça.

**Sem contexto de oficina — como a migração roda:**

| `FORCE` em | Tabela que aponta | Tabela apontada | `ADD FOREIGN KEY` |
| --- | --- | --- | --- |
| as duas | **vazia** | **vazia** | **falha**: `42704 unrecognized configuration parameter "app.empresa_id"` |
| as duas | **vazia** | povoada por duas oficinas | **falha**, igual |
| só a que aponta | vazia | vazia ou povoada | **falha**, igual |
| só a apontada | vazia | vazia ou povoada | **falha**, igual |
| nenhuma | vazia | povoada | passa, `convalidated = true`, e recusa a linha que viola |
| nenhuma | com linha que viola, de qualquer oficina | povoada | **falha** com `23503`: a validação vê a linha |

Em conexão reaproveitada, em que a variável volta como texto vazio, a falha é a do cast:
`22P02 invalid input syntax for type uuid: ""`. A tabela estar vazia não poupa nada: a política
entra na consulta de validação e a variável é lida sem haver linha nenhuma para ler. E o `FORCE` da
tabela **apontada** pesa tanto quanto o da que aponta — basta um dos dois.

**Com contexto posto — de uma oficina, ou de um identificador que não é de oficina nenhuma:**

| Tabela que aponta | Contexto | `ADD FOREIGN KEY` | `convalidated` | Linhas que violam, gravadas |
| --- | --- | --- | --- | --- |
| **vazia** | oficina A, ou nenhuma oficina | passa | `true` | 0 — não há linha |
| linha da A, válida | oficina A | passa | `true` | 0 |
| linha da A, que viola | oficina A | **falha**, `23503` | — | 1 |
| linha da B, válida | oficina A | passa | `true` | 0, mas ninguém a conferiu |
| linha da B, **que viola** | oficina A | **passa** | **`true`** | **1** |
| linha de qualquer oficina, que viola | nenhuma oficina | **passa** | **`true`** | **1** |

É o defeito da CAD-1, com o contorno medido: a validação confere só as linhas que a política deixa
o dono ver. Quem a cega é o `FORCE` da tabela **que aponta** — com `FORCE` só nela, a linha da outra
oficina que viola passa. Com `FORCE` só na **apontada**, o erro é o contrário: a validação vê a
filha inteira, não vê a mãe da outra oficina, e recusa com `23503` uma linha **válida**.

Com a tabela que aponta **vazia**, o `convalidated = true` é verdadeiro, porque não há linha
nenhuma. Mas "vazia" aí tem de ser provado **por fora da política**: a contagem que o dono faz em
contexto devolve zero para a tabela que tem linha de outra oficina (medido). Quem prova é um
`CHECK`, abaixo.

**O que não depende de qual linha é de quem:**

- **A restrição criada recusa a linha nova que a viola, em todas as células acima** em que ela
  ficou — mãe inexistente e mãe de outra oficina, gravando pela aplicação em contexto e pelo
  superusuário (`23503`). Inclusive quando foi dada por validada por cima de linha antiga que a
  viola: o defeito é da validação do que já estava gravado, não da conferência do que entra.
- **`NOT VALID` seguido de `VALIDATE CONSTRAINT` dá, célula por célula, o mesmo resultado do `ADD`
  direto.** O `NOT VALID` sozinho entra sem contexto, por cima de linha que viola, com
  `convalidated = false`, e recusa a linha nova. Medido para saber: **não é remédio**, e o
  `VALIDATE` depois cai nas mesmas tabelas acima.
- **`CHECK (false)` não passa pela política.** Em tabela vazia entra, sem contexto ou com qualquer
  um. Em tabela com uma linha da oficina B, falha com `23514` citando o nome da restrição — sem
  contexto, no contexto da oficina A e no de oficina nenhuma. É a prova de tabela vazia que a
  política não consegue enganar.

**As duas saídas que não dependem de contexto, medidas:**

1. **Desligar o `FORCE` das duas tabelas, acrescentar a chave e religar, numa transação só.**
   Sem contexto: entra com `convalidated = true` com a tabela vazia, com linha válida da A e com
   linha válida da B; falha com `23503` havendo linha que viola, de qualquer oficina, e a transação
   desfeita deixa as duas tabelas com `FORCE` e sem a restrição. Enquanto a transação está aberta,
   outra sessão que tente ler qualquer das duas tabelas **espera a trava** (`55P03` com
   `lock_timeout`); nenhuma leitura foi observada com o `FORCE` desligado. O que **não** foi medido:
   migração que desliga e confirma **sem** religar — nada no banco impede; quem acusaria é o
   contrato de tabelas.
2. **A chave nascendo no `CREATE TABLE`**, apontando para tabela povoada e sob `FORCE`, sem
   contexto: entra, `convalidated = true`, e recusa a linha que viola. É o que a `0004` e a `0008`
   fazem.

**Isto atinge um débito que já está escrito no repositório.** O `[DEBITO]` de
`apps/backend/migracoes/0002_oficina_e_usuario.sql:145` pede chave composta `(empresa_id, autor_id)`
em `plataforma.auditoria` para `plataforma.usuario`. A auditoria já nasce povoada e com `FORCE`,
então aquele `ADD FOREIGN KEY` **falha para o dono comum** com
`unrecognized configuration parameter "app.empresa_id"`. A bateria pega a tentativa, no bloco de
migração sobre banco povoado. Quem for pagar aquele débito lê esta seção primeiro: a `0002` não pode
mais ser editada, porque o migrador recusa migração aplicada cujo conteúdo mudou.

## O commit que não confirma

Medido em 24/12/2026, com o cliente `pg` 8.23.0 no Node 22 e PostgreSQL 16.15, pelo caminho que a
aplicação usa: conexão do pool com `role=oficina_app` (sem superusuário, sem `BYPASSRLS`), tabela
com RLS `ENABLE + FORCE`, `begin` e `set_config('app.empresa_id', ..., true)`. Cada linha abaixo é
uma afirmação de `apps/backend/test/integracao/confirmacao-do-commit.spec.ts`, que fica na bateria.
O que segue vale para essas versões e esse cenário; fora deles, meça.

**O que o servidor faz quando a transação chega abortada ao `commit`:**

| Cenário | `commit` rejeita? | Etiqueta devolvida (`result.command`) | Linhas gravadas |
| --- | --- | --- | --- |
| Transação sã | não | `COMMIT` | as do trabalho |
| Uma consulta falhou (`22P02`) e o erro foi engolido | **não** | **`ROLLBACK`** | **0**, inclusive as incluídas antes do erro |
| Consulta seguinte ao erro, ainda na transação | — | recusada com `25P02` | — |

Um `commit` que não rejeita não quer dizer que gravou. Entre a consulta que falha e o `commit`, o
único sinal que o servidor dá a quem engoliu o erro é a etiqueta.

**O que a unidade de trabalho faz com isso.** `emTransacao` confere a etiqueta e só devolve o
resultado do trabalho quando ela é `COMMIT`. Qualquer outra, ou nenhuma, vira
`TransacaoNaoConfirmada`, que não é `DatabaseError` e não leva SQLSTATE: no registro de execução
aparece como 5xx com a mensagem "A transação não foi confirmada e nada foi gravado". É conferência
sobre a resposta do próprio `commit`, sem consulta a mais.

| Situação dentro do trabalho | Antes da conferência | Com a conferência |
| --- | --- | --- |
| Tudo certo | devolve o valor do trabalho | igual (mesmo objeto; `undefined`, `null`, `0`, `''` e `false` também) |
| Erro que **sobe** | `rollback` e relança o erro original | igual |
| Erro **engolido**, trabalho retorna | **devolvia o valor do trabalho, sem gravar** | lança `TransacaoNaoConfirmada` |
| Erro engolido, depois outro que sobe | relança o que subiu | igual |
| Erro engolido com `savepoint` + `rollback to savepoint` | confirma e grava | igual |
| Trabalho que **só lê** e engole erro | devolvia o que leu | lança `TransacaoNaoConfirmada` |

Depois de `TransacaoNaoConfirmada` a conexão volta ao pool e serve a transação seguinte, de outra
oficina, sem herdar contexto (medido com pool de uma conexão).

Consequências práticas:

1. `catch` em volta de consulta, dentro do trabalho, só é seguro com `savepoint` antes e
   `rollback to savepoint` depois. Sem isso a transação inteira está perdida, e agora a unidade
   diz isso em vez de responder sucesso.
2. `TransacaoNaoConfirmada` no registro é **defeito de código**, não falha de infraestrutura: há um
   erro engolido em algum serviço. Tentar de novo não resolve.
3. A última linha da tabela é mudança de comportamento em leitura: trabalho que lia, engolia um erro
   e devolvia o que tinha lido passa a falhar. Nenhum serviço fazia isso em 24/12/2026 (a bateria
   inteira passa com a conferência).

**O que a conferência não vê, medido:** trabalho que emite `rollback` (ou `commit`) por conta
própria. O `commit` da unidade roda então fora de transação, o servidor avisa (`WARNING`, 25P01) e
devolve a etiqueta `COMMIT`; `emTransacao` devolve o valor do trabalho e nada do que veio antes do
`rollback` fica. A etiqueta não distingue esse caso. Nenhum serviço encerra a transação por dentro,
e o comentário de `emTransacao` não autoriza; o teste que afirma este limite está no mesmo arquivo.

**Fora da unidade de trabalho:** o migrador (`apps/backend/src/banco/migrar.ts`, `aplicar`) emite o
próprio `commit` e **não** confere a etiqueta. Ali o SQL da migração vai em uma consulta só e erro
de instrução rejeita a consulta, então o caminho do erro engolido não é o mesmo; não foi medido.

## O impasse a três do renomear: medido, não eliminado

Medido em 24/12/2026, em PostgreSQL 16, primeiro com SQL cru (revisão da Task 6 da CAD-2A) e depois
pelas rotas, em `apps/backend/test/integracao/marcas-e-modelos.spec.ts` ("o impasse a três"): o dono
renomeia `Corola` para `Corolla` e espera, no índice único do nome, o balcão 2, que criou `Corolla`
sem confirmar; o balcão 1 grava um veículo com a placa P no `Corola` e espera o dono, na chave
estrangeira; o balcão 2 grava um veículo com a **mesma placa P** e espera o balcão 1, no índice da
placa. O PostgreSQL desfaz uma das três com `40P01`, depois de `deadlock_timeout` (1 s); nas
medições a vítima foi o renomear. **Desfecho, travado em teste para qualquer das três vítimas:** a
vítima recebe o erro genérico (500) e não deixa nada gravado, as outras duas terminam, fica um
veículo só com a placa e nenhum dado se perde. Fecha em modelo e em motorização; em marca não,
porque o veículo não tem chave para a marca. **Não foi eliminado, por decisão:** exige a mesma placa
em dois balcões no instante em que o dono renomeia. O `40P01` não tem nova tentativa nem código
próprio — é o padrão da casa para erro de banco.

## Dado pessoal

Os titulares são residentes no Japão: nome, contato, veículo. Hospedagem em Tóquio (ADR-0013) e
operação conduzida do Brasil, o que caracteriza transferência internacional.

`[LACUNA-001]` APPI: exigências concretas e conteúdo da política de privacidade. Não bloqueia
construção; bloqueia divulgação ampla.

## Credenciais

Nenhuma credencial no repositório (RG-015). Chave do Paddle, do banco e do provedor de
hospedagem ficam fora, injetadas no ambiente. Ausência de configuração derruba a subida, em vez
de assumir valor padrão.
