# ADR-0017 — Modelo de IA conforme a complexidade

Estado: Aceita · 20/12/2026

## Contexto

Todo o desenvolvimento é conduzido por IA. Usar sempre o modelo mais caro desperdiça; usar sempre
o mais barato erra onde custa caro. O portfólio já adota essa convenção.

## Decisão

Cada agente e cada sessão declara a faixa de complexidade, e o modelo acompanha: alta no Claude
Fable 5.2, média no Sonnet 5.5, baixa no Haiku 5.5. Na dúvida, a faixa mais alta. Regra
`[INVIOLÁVEL]` nunca abaixo de alta. Sem Fable disponível, tarefa alta usa Opus 5.5.

## Alternativas consideradas

- Modelo único para tudo: simples, e errado nas duas pontas.

## Consequências

- Subir de faixa é livre e vai para o relatório; descer no meio de sessão alta, não.
- O relatório de sessão registra o modelo usado.
