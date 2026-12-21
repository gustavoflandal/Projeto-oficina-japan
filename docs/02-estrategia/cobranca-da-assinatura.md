# Cobrança da mensalidade — SaaS de oficina no Japão

> Levantado em 2026-12-20. Cenário: prestador com CNPJ no Brasil, clientes (oficinas) no Japão, preço em iene.

## Conclusão

O que resolve o problema não é "white label" e sim **Merchant of Record (MoR)**: a plataforma
vira juridicamente a vendedora, cobra em iene do cliente no Japão, responde pelo imposto de
consumo japonês e repassa o líquido em USD/EUR para o Brasil.

**Escolha recomendada: Paddle.**

- Aceita vendedor sediado no Brasil (Polar e Stripe Managed Payments não aceitam).
- Cobra em JPY nativamente (zero casas decimais, cobrança mínima ¥100).
- Saldo mantido em USD, EUR, GBP, AUD ou CAD.
- 5% + US$ 0,50 por venda; repasse mensal até o dia 15; mínimo de US$ 100 acumulado.
- Pagamento por transferência bancária ou Payoneer.

## Por que não Stripe Brasil

Dá para cobrar em moeda estrangeira, mas o dinheiro não chega nela:

- Conta Stripe aberta no Brasil só faz payout em reais, para conta bancária brasileira em BRL
  da mesma titularidade do CNPJ.
- Conversão forçada, com spread a partir de 2%.
- Mais 1,5% por cartão emitido fora do país da conta e mais 1% quando a moeda da cobrança
  difere da moeda de liquidação.
- A responsabilidade pelo imposto japonês e pelo recibo do cliente continua sendo sua.

## Comparativo

| | Paddle (MoR) | Stripe Brasil | Stripe c/ entidade no Japão |
|---|---|---|---|
| Preço em ¥ | sim | sim, mas converte | sim |
| Responde pelo imposto japonês | Paddle | você | você |
| Cartão japonês cobrado em ¥ | sim | sim | sim |
| Konbini / PayPay / furikomi | não | não | sim |
| Custo | 5% + US$ 0,50 | ~3,4% + FX | 3,6% |
| Exige PJ no Japão | não | não | sim |

## Meios de pagamento — a restrição real

Cartão cobre a maioria (cartões = 82,7% do gasto cashless no Japão), mas o público-alvo é micro
e pequena empresa, e aí a transferência bancária (furikomi) ainda é o padrão em B2B; PMEs
japonesas também esperam konbini e PayPay.

**Consequência de produto:** usando Paddle, só vira cliente quem paga com cartão. Esse é um
filtro de mercado anterior a qualquer tela do sistema.

### Segundo trilho possível: KOMOJU (Degica, gateway japonês)

- Assinaturas recorrentes por API, em JPY, com período mensal.
- Paga em iene, dólar ou euro para conta bancária fora do Japão; não exige conta japonesa.
- **Pegadinha:** sem pessoa jurídica japonesa, só libera konbini, transferência bancária,
  Pay-easy e Paidy. Cartão de crédito é exclusivo de empresa japonesa — registrar filial ou
  nomear representante fiscal não resolve.

Ou seja: Paddle para cartão agora; KOMOJU depois, como segundo trilho para quem não paga com
cartão. Abrir uma 合同会社 (GK) só entra na conta se muita gente recusar cartão.

## Imposto de consumo japonês (JCT)

- Serviço digital **B2B**: vale o reverse charge — quem apura e recolhe é o cliente japonês.
  A empresa estrangeira não precisa se registrar na NTA para B2B.
- O limite de ¥10 milhões conta apenas vendas **B2C** de serviços eletrônicos; B2B fica de fora.
- Qualified Invoice System (desde out/2023): comprar de fornecedor não registrado dá crédito de
  80% até set/2026, 50% até set/2029 e zero depois. Com MoR a fatura sai no nome da plataforma,
  que já trata disso — argumento extra a favor do Paddle contra montar a cobrança sozinho.

## Lado Brasil

Fluxo: Paddle paga em USD -> recebimento via Wise/Payoneer/Nomad/Husky -> câmbio vinculado ao
CNPJ -> NFS-e de exportação.

- Exportação de serviços: sem incidência de ISS nem de PIS/Cofins; IOF-câmbio 0%.
- Obrigatório: ingresso por canal bancário oficial ou plataforma autorizada de câmbio, com
  contrato de câmbio vinculado ao CNPJ.
- NFS-e de exportação é devida a cada recebimento; o fato gerador ocorre quando o recurso fica
  disponível na conta internacional, não quando é trazido para o Brasil.

**Ressalva:** não é parecer contábil nem jurídico. A isenção de ISS depende de a prefeitura
entender que o resultado do serviço se verifica fora do Brasil — defensável com SaaS rodando
para oficina no Japão, mas é conversa para o contador antes da primeira nota. O enquadramento
no Simples muda bastante a alíquota final.
