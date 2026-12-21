# ADR-0016 — Imposto de consumo exibido no orçamento

Estado: Aceita · 20/12/2026

## Contexto

A oficina cobra 消費税 do cliente dela, e o orçamento e a fatura entregues precisam exibir o
imposto. Isso é diferente do imposto sobre a assinatura, que é do Paddle (ADR-0001), e não se
confunde com documento legal japonês (ADR-0006).

## Decisão

Orçamento e ordem de serviço exibem o imposto de consumo, com alíquota configurável por inquilino
e escolha entre preço com imposto embutido (内税) e imposto destacado (外税).

## Alternativas consideradas

- Não exibir: o papel entregue ao cliente fica errado e inutilizável.
- Alíquota fixa no código: quebra quando a alíquota mudar ou quando houver item com alíquota
  reduzida.

## Consequências

- Arredondamento precisa de regra explícita por inquilino, e vira requisito do módulo de OS.
- Valor monetário nunca em ponto flutuante.
