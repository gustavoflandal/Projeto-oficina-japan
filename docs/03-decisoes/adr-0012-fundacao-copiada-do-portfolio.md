# ADR-0012 — Fundação copiada do portfólio, sem pacote compartilhado

Estado: Aceita · 20/12/2026

## Contexto

Login, multi-inquilino, geração de PDF, i18n e infraestrutura Docker já existem nos outros
sistemas do portfólio. Reconstruir custa semanas; compartilhar cria dependência de manutenção.

## Decisão

A fundação é copiada para dentro deste projeto a partir do que já existe no portfólio. Não se
cria pacote compartilhado versionado entre projetos. Cada projeto diverge livremente após a
cópia.

## Alternativas consideradas

- Do zero: semanas a mais na fundação, sem ganho.
- Pacote compartilhado versionado: menos duplicação, mas um fundador solo passa a manter
  biblioteca interna e a versionar quebra entre projetos.

## Consequências

- Correção de falha na fundação precisa ser aplicada projeto a projeto.
- A stack passa a ser a do portfólio por consequência, não por escolha independente (ADR-0015).
