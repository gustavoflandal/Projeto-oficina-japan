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

**Renomear continua livre, e a resposta avisa quando o nome novo existe na base.** A tela diz que aquele
nome está na base e que os modelos de lá deixarão de aparecer dentro dele.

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
- Os outros três casos da tabela **continuam valendo como estão**, inclusive o nome arquivado voltando pela
  base ao ser renomeado. Nenhum deles foi alterado por esta decisão.
- Tasks 7 e 8 nascem sabendo: o texto do aviso é string de interface, sujeita à `RG-008`, e nunca só cor
  (`RG-011`).
