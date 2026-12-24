# ADR-0035 — Renomear continua livre, e avisa quando o nome existe na base

Estado: **Aceita** · 24/12/2026 · Afirmada pelo dono do projeto

## Contexto

A Task 6 da CAD-2A entregou o renomear, e documentou com quatro casos medidos o que ele provoca. A ponte
entre o catálogo da oficina e a base que entregamos é a **forma normalizada do nome** — premissa P1 do
DOC-10, aprovada pelo dono —, não um vínculo gravado. Então renomear **move a linha para longe da base**,
ou **para perto dela**, conforme o nome novo.

Os quatro casos, travados em teste:

| O dono faz | O que o balcão passa a ver |
| --- | --- |
| `Suzuki` → `Suzuki Motors` | Dentro dela, só os modelos que a oficina já tem; os da base somem |
| (o mesmo) | **`Suzuki` volta a ser sugerida pela base, e quem a escolher cria uma segunda marca** |
| `Suzuky` → `suzuki` | Passa a receber os modelos da base, com a grafia que o dono digitou |
| Arquiva `Mitsuoka` adotada e depois a renomeia | Ela **volta pela base** — a única porta por onde nome arquivado reaparece |

A segunda linha é a que pesa: **a oficina pode ficar com duas marcas iguais**, uma renomeada e outra
adotada da base, sem nada avisar.

O implementador **não** recusou o renomear, porque recusar impediria corrigir `Corola` → `Corolla`. E
**não** avisou, porque avisar exige campo novo na resposta e texto na tela — decisão de produto. Deixou
como `[PREMISSA]` e trouxe duas saídas.

## Decisão

**Renomear continua livre, e a resposta avisa quando o nome encosta na base.**

> **Correção de 24/12/2026 — erro de quem escreveu, não do dono.** Esta frase dizia "quando o **nome
> novo** existe na base" e, na mesma linha, que os modelos de lá "deixarão de aparecer". **São casos
> contrários**, e a implementação os separou:
>
> | Caso | O que acontece no balcão |
> | --- | --- |
> | O nome **antigo** está na base (`Suzuki` → `Suzuki Motors`) | Os modelos da base **somem** de dentro dele, e `Suzuki` volta pela base — é a duplicata da tabela acima |
> | O nome **novo** está na base (`Suzuky` → `suzuki`) | Os modelos da base **passam a aparecer** |
>
> **O dono afirmou o primeiro caso**, que é o da tabela que lhe foi mostrada: a tela avisa que o nome
> está na base e que os modelos de lá vão sumir de dentro dele. **O segundo caso nunca lhe foi posto** —
> quem escreveu misturou o gatilho de um com a consequência do outro.
>
> A resposta carrega os dois fatos, um código cada (`MMO_NOME_ANTIGO_NA_BASE`,
> `MMO_NOME_NOVO_NA_BASE`). **O que a tela mostra no segundo caso aguarda o dono.**

O dono decide **vendo**, em vez de descobrir quando alguém estranhar duas marcas iguais na lista.

## Alternativas consideradas

- **Deixar livre e calado**, como a Task 6 entregou. Nenhum trabalho a mais, e a duplicata aparece sem
  aviso.
- **Gravar o vínculo com a base**, para a linha lembrar de onde veio e o renomear não a desgrudar. Resolve
  de vez — e **derruba a P1**, que o dono aprovou, além de pedir migração. Fica como caminho conhecido se
  a duplicata incomodar na prática.

## Consequências

- Renomear ganha um campo na resposta e um texto na tela. **O aviso não impede nada** — é informação, não
  barreira.
- **A duplicata continua possível.** O aviso a torna uma escolha em vez de uma surpresa; não a elimina.
- Dois dos outros casos da tabela continuam valendo como estão.

> **Correção de 24/12/2026, antes de qualquer código.** Esta seção dizia que **os três** outros casos
> continuavam valendo, "inclusive o nome arquivado voltando pela base ao ser renomeado". **Isso estava
> errado, e a revisão da Task 6 mostrou por quê:** esse caso desfaz o propósito da **RN-10-012** e do
> cenário "marca arquivada não volta pela base". Eu o abençoei sem perceber que era contradição com regra
> aprovada — e não percebi porque ele só existe por causa de outra premissa, "renomear linha arquivada é
> permitido", que **não estava na tabela que levei ao dono**. Separadas, a segunda parecia detalhe.
>
> **O dono decidiu em 24/12/2026: renomear linha arquivada passa a ser recusado.** Fecha a porta na
> origem e honra a RN-10-012 **sem exceção**. Para corrigir o nome de uma linha arquivada, o dono
> desarquiva, renomeia e arquiva de novo — três passos numa ação rara.
>
> Recusadas: escrever a exceção na RN-10-012, que deixaria a regra com uma fresta; e marcar a linha
> renomeada como "não sugerir da base", que resolveria sem tirar o renomear e acrescentaria estado novo
> que **toda** consulta passaria a ter de respeitar.
- Tasks 7 e 8 nascem sabendo: o texto do aviso é string de interface, sujeita à `RG-008`, e nunca só cor
  (`RG-011`).
