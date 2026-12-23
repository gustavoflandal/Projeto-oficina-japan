# ADR-0007 — Interface bilíngue, com o japonês fora do caminho crítico

Estado: **Substituída pelo ADR-0022** · 22/12/2026 · era Aceita · 20/12/2026

## Contexto

O requisito é interface em português e japonês. Interface traduzida é barata; dado em dois
idiomas é caro, porque exigiria catálogo de serviços e peças cadastrado nos dois idiomas. A
clientela da oficina é majoritariamente brasileira, e ninguém do lado do fornecedor fala japonês.

## Decisão

Infraestrutura de i18n completa na v1, com português 100% traduzido e escolha de idioma por
usuário. As telas em japonês entram na sequência. Cadastro de serviço e de peça já nasce com
campo para um segundo nome, não usado na v1. Texto livre fica em um idioma só.

## Alternativas consideradas

- Japonês completo na v1: colocaria revisão nativa no caminho crítico do lançamento, por um ganho
  que não é o da primeira venda.
- Tradução automática do dado: produz orçamento errado na frente do cliente final.

## Consequências

- Saídas impressas da v1 saem em português.
- Quem usa a interface em japonês é funcionário japonês ou nikkei da oficina, não o cliente final.
- Catálogo bilíngue vira fase posterior, sem migração de banco.
