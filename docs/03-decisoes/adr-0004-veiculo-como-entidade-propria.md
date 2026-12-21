# ADR-0004 — Veículo como entidade própria

Estado: Aceita · 20/12/2026

## Contexto

Em oficina o histórico pertence ao carro, não ao cliente. Um veículo troca de dono e o histórico
continua valendo; um cliente tem vários veículos.

## Decisão

Veículo é cadastro próprio, com placa, modelo, ano e quilometragem, ligado ao cliente por
relação, não por campo.

## Alternativas consideradas

- Veículo como campo do cadastro de cliente: mais simples no primeiro dia, caro de consertar
  depois, e impede histórico por carro.

## Consequências

- O histórico de serviço pendura no veículo.
- A data de vencimento do shaken é atributo do veículo, o que viabiliza o ADR-0008.
- Abre a LACUNA-011: formato de placa japonesa e grafia do nome do cliente.
