# ADR-0006 — Documento legal japonês fora do escopo

Estado: Aceita · 20/12/2026

## Contexto

Oficina autorizada emite registros regulamentados (分解整備記録簿, 指定整備記録簿) e lida com
procedimentos eletrônicos (OSS). Produzir esses documentos implica responsabilidade regulatória
japonesa e suporte em japonês.

## Decisão

O produto não emite nem substitui documento legal ou fiscal japonês. Isso não é fase adiada: é
fronteira do produto.

## Alternativas consideradas

- Incluir registro legal na v1: colocaria uma operação conduzida do Brasil, sem japonês, dentro
  de obrigação regulatória japonesa.

## Consequências

- O produto convive com o sistema que a oficina já use para a parte legal, em vez de substituí-lo.
- Perde-se a oficina que quer sistema único. É perda aceita.
- O 消費税 do orçamento não cai nesta proibição: é aritmética, não documento legal (ADR-0016).
