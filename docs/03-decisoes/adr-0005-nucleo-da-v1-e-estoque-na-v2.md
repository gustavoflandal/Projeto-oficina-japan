# ADR-0005 — Núcleo da v1 e estoque na v2

Estado: Aceita · 20/12/2026

## Contexto

O escopo pedido era ordem de serviço, cliente, estoque, fornecedor e controle de serviços. Guias
setoriais japoneses recomendam começar por orçamento e aviso de shaken, acrescentando estoque e
CRM depois; para oficina de 1 a 3 pessoas, cadastro de cliente, aviso de shaken e fatura simples
bastam na maioria dos casos.

## Decisão

A v1 entrega ordem de serviço, orçamento, cliente, veículo, catálogo de serviços e peças e aviso
de shaken. Movimento de estoque e cadastro de fornecedores ficam para a v2.

## Alternativas consideradas

- Entregar tudo de uma vez: estoque é a parte mais pesada de construir e a menos usada por uma
  oficina de três pessoas, que compra a peça com o carro já no elevador.

## Consequências

- A primeira entrega encurta e chega antes na mão de uma oficina real.
- O cadastro de peça já nasce com campo de custo, preparando o estoque da v2 sem migração.
- Quem precisa de controle de prateleira não é cliente da v1.
