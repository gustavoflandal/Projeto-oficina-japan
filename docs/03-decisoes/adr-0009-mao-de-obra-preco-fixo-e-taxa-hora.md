# ADR-0009 — Mão de obra por preço fixo e por taxa-hora

Estado: Aceita · 20/12/2026

## Contexto

O mercado japonês precifica mão de obra por taxa-hora (レバーレート) multiplicada pelo tempo
padrão do serviço. A oficina brasileira costuma misturar preço fechado por serviço com hora
trabalhada.

## Decisão

O catálogo de serviços aceita preço fixo ou tempo padrão. O inquilino configura uma taxa-hora;
quando o item tem tempo padrão e não preço, a linha da ordem de serviço calcula tempo × taxa. A
linha guarda o valor apurado e não recalcula pelo catálogo atual.

## Alternativas consideradas

- Só preço fixo: não atende a prática japonesa e obriga o dono a recalcular à mão.
- Só taxa-hora: não atende serviço vendido por pacote.

## Consequências

- O catálogo e a linha da OS ficam um pouco mais complexos desde o início.
- Alteração de preço no catálogo não altera OS já emitida.
- Base para relatório de produtividade por mecânico, com o campo do ADR-0010.
