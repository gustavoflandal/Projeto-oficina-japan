# ADR-0014 — Importador de planilha autoatendido

Estado: Aceita · 20/12/2026

## Contexto

A tela de aviso de shaken só tem valor depois que os veículos estiverem cadastrados, e nenhum
dono digita centenas de carros antes de ver utilidade. Por outro lado, migração assistida pelo
fornecedor é anti-objetivo declarado: mata o autoatendimento e torna o fundador solo o gargalo.

## Decisão

A v1 inclui importação de CSV ou planilha de clientes, veículos e data de vencimento, operada
pelo próprio dono da oficina.

## Alternativas consideradas

- Só digitação manual: a tela de shaken nasce vazia e o valor do produto não aparece no primeiro
  dia.
- Migração feita pelo fornecedor: contraria o anti-objetivo 2.

## Consequências

- Importador precisa de pré-visualização e relatório de erro por linha, porque não haverá ninguém
  para socorrer o usuário.
- O que está proibido é migração assistida, não importador autoatendido. Leitura registrada aqui
  para não se perder.
