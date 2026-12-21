# ADR-0011 — Plano único, sem teste grátis

Estado: Aceita · 20/12/2026

## Contexto

A primeira entrega é medida pela primeira oficina pagante. Teste grátis e múltiplos planos
acrescentam estado, expiração, trava de recurso por plano e contador de uso no modelo de dados.

## Decisão

Um plano só, cobrado desde o primeiro dia, sem período de teste.

## Alternativas consideradas

- Plano único com teste de 14 a 30 dias: acrescenta estado de teste e expiração.
- Dois planos: exige travar recurso por plano e contar uso desde o começo.

## Consequências

- A máquina de estados da assinatura se resume a ativa, inadimplente e cancelada.
- Nenhum contador de uso no modelo de dados da v1.
- Sem teste grátis, a demonstração precisa acontecer fora do produto — vídeo, tela compartilhada
  ou conta de demonstração operada pelo dono do projeto.
- Abre a LACUNA-006: preço em iene.
