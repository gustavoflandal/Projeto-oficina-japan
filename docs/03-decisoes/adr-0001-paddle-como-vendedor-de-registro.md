# ADR-0001 — Paddle como vendedor de registro da assinatura

Estado: Aceita · 20/12/2026

## Contexto

O prestador tem CNPJ no Brasil e os clientes estão no Japão, com preço em iene. Conta Stripe
aberta no Brasil só faz payout em reais, converte à força com spread a partir de 2%, e deixa com
o prestador a responsabilidade pelo imposto de consumo japonês e pelo recibo do cliente.

## Decisão

Cobrar a assinatura através de um Merchant of Record, e o escolhido é o Paddle: aceita vendedor
sediado no Brasil, cobra em JPY nativamente, mantém saldo em USD e responde pelo tratamento
fiscal da venda.

## Alternativas consideradas

- Stripe Brasil: liquidação só em reais, conversão forçada, imposto japonês por conta do
  prestador.
- Polar e Stripe Managed Payments: não aceitam vendedor no Brasil.
- Entidade japonesa (合同会社) com Stripe Japan: resolve pagamento local, mas cria empresa,
  contabilidade e obrigação no Japão antes da primeira venda.

## Consequências

- Custo de 5% + US$ 0,50 por venda; repasse mensal até o dia 15, mínimo de US$ 100 acumulado.
- JPY é moeda de zero casas decimais; cobrança mínima ¥100.
- **Só vira cliente quem paga com cartão.** Konbini e furikomi ficam fora, e isso é filtro de
  mercado anterior a qualquer tela.
- Abre a LACUNA-008: conta aberta, aprovada e com sandbox.
