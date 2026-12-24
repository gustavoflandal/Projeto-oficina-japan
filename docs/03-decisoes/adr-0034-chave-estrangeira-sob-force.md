# ADR-0034 — Chave estrangeira nova desliga o `FORCE` dentro da transação e religa

Estado: **Aceita** · 24/12/2026 · Afirmada pelo dono do projeto

> **O que o dono afirmou, e o que veio depois.** Ele afirmou **o caminho**: desligar o `FORCE` das duas
> tabelas, acrescentar a chave e religar na mesma transação, com as alternativas recusadas abaixo. Duas
> partes deste documento **foram acrescentadas depois, pelo controlador**, e estão marcadas no lugar:
> a seção "o que este caminho NÃO protege", que é **medição** e não decisão, e o **item 4** das
> exigências, que é **decisão do controlador** e aguarda afirmação do dono. Apontado pela revisão da
> Task 5 — sem esta nota, o documento dava por afirmado o que o dono não viu.

## Contexto

A CAD-2A precisa ligar o veículo a marca, modelo e motorização por **chave estrangeira composta**,
carregando a oficina — é ela que impede modelo de uma oficina pendurado em marca de outra.

A CAD-1 já havia medido que `ADD FOREIGN KEY` sobre tabela **povoada** sob `FORCE ROW LEVEL SECURITY`
produz restrição **falsamente dada por validada**: `convalidated = true` por cima de linha que a viola.
Ficou a **LACUNA-021**, com a pergunta de se o mesmo valia para tabela **vazia** — que é o caso de hoje,
porque a LACUNA-001 bloqueia dado real e não há veículo cadastrado.

A **Task 4 da CAD-2A** mediu, em PostgreSQL 16.15, com dono comum e a política real do projeto. O
resultado nega a hipótese:

**Sem contexto de oficina — que é como a migração roda — o `ADD FOREIGN KEY` falha, mesmo com as duas
tabelas vazias**, com `42704 unrecognized configuration parameter`. A política entra na consulta de
validação **antes de haver linha para ler**. Tabela vazia não muda nada.

A medição rendeu outras três coisas que valem para sempre:

- O **`FORCE` da tabela apontada** tem papel próprio, diferente do `FORCE` da que aponta: um cega a
  validação e deixa passar linha de outra oficina que viola; o outro recusa linha **válida** de outra
  oficina.
- **`NOT VALID` seguido de `VALIDATE` não difere do `ADD` direto** em nenhum cenário medido.
- Quando a restrição fica, **ela recusa de fato**. O defeito é só da validação do que **já estava
  gravado**.

## Decisão

**A migração desliga o `FORCE` das duas tabelas, acrescenta a chave e religa, tudo numa transação só, sem
contexto de oficina.**

Medido: a chave entra **validada de verdade**; havendo linha que viola, falha com `23503`; e a transação
desfeita deixa o `FORCE` **ligado** e nenhuma restriçāo. Enquanto a transação está aberta, outra sessão
que leia qualquer das duas tabelas **espera a trava** — não existe janela em que elas fiquem legíveis sem
`FORCE`.

Serve também com tabela povoada, então é o padrão do projeto para **toda** chave estrangeira nova para
tabela de oficina, não só para esta.

## Alternativas consideradas

- **Recriar a tabela com as chaves no `create table`.** Medido e funciona, e não encosta no `FORCE`.
  Recusada pelo modo de falhar: exige **refazer à mão** tudo que as migrações anteriores puseram na
  tabela — política, concessões, dois índices, gatilho, coluna normalizada —, e **uma dessas esquecida é
  furo de isolamento silencioso**. Além disso só serve enquanto a tabela estiver vazia.
- **Sem chave estrangeira**, deixando o vínculo só com a aplicação. Recusada: as outras tabelas têm a
  chave, e o vínculo entre oficinas é o que ela impede.
- **`ALTER TABLE` dentro de um contexto, com a tabela provada vazia por `CHECK (false)` na mesma
  transação.** Medido, passa, e o `convalidated = true` é verdadeiro. **Recusada pelo controlador antes de
  chegar ao dono:** apoia-se na **mesma cegueira** que produz a validação falsa, e a garantia passaria a
  depender de a prova de vazio estar na mesma transação — acoplamento sutil demais para regra
  `[INVIOLÁVEL]`.

## Consequências

- A migração passa a **mexer no mecanismo da `RG-001`**, ainda que por instantes e sob trava. É o custo
  aceito, e a razão de isto ser um ADR e não um detalhe de implementação.
- **Migração que esqueça de religar não é impedida pelo banco.** Quem acusa é o teste do contrato de
  tabelas, que cobra `relforcerowsecurity`. Toda migração que usar este caminho **tem de provar, com
  defeito plantado, que o contrato acusa se o religar sumir.**
- A **proibição 2** do `CLAUDE.md` continua inteira: isto não é `USING (true)` nem `IS NULL OR`. É o
  `FORCE` desligado e religado na mesma transação, com a política intacta o tempo todo.

## O que este caminho NÃO protege — medido na CAD-2A Task 5

*Acrescentado pelo controlador em 24/12/2026, depois da afirmação. É medição, não decisão: descreve o que foi observado, e não muda o caminho escolhido.*

**A chave composta não confere linha com coluna nula.** Medido ao plantar o defeito: com a coluna da
chave anulável, a migração entrou **sobre tabela povoada**, pelo caminho deste ADR, com as chaves
**validadas de verdade** — porque não havia o que conferir nas linhas antigas.

Ou seja: este caminho garante que a validação **não mente**. Ele **não** garante que a tabela estava no
estado que a migração supõe. Migração que dependa de a tabela estar vazia, ou de as colunas estarem
preenchidas, **precisa da sua própria guarda** — e a guarda é a única coisa entre ela e a perda calada
do dado antigo.

## O que esta decisão exige de quem a usar

1. Desligar, acrescentar e religar **na mesma transação**, sem contexto.
2. **Defeito plantado** mostrando que o contrato de tabelas acusa a ausência do religar.
3. Não afirmar em teste **só** o código de erro `42704`: a Task 4 mediu que ele vira `22P02` em conexão
   reaproveitada, conforme o estado da conexão.
4. **Emenda de 24/12/2026, da Task 5 — `[DECISÃO DO CONTROLADOR, aguarda o dono]`:** a migração traz, no fim, um bloco que **falha se o `FORCE` não
   estiver de volta** nas tabelas que ela desligou. Assim o `COMMIT` se torna impossível em produção, em
   vez de o esquecimento ser pego depois por teste. O item 2 continua valendo — os dois juntos, porque o
   bloco protege a migração que o tem, e o contrato protege as que esquecerem o bloco.
