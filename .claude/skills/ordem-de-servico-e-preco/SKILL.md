---
name: ordem-de-servico-e-preco
description: Regras da ordem de serviço e da apuração de valor. Use ao especificar ou implementar OS, orçamento, catálogo de serviços e peças, mão de obra, imposto de consumo e recebimento.
---

# Ordem de serviço e preço

A OS é o eixo do produto. Erro de valor aparece na frente do cliente da oficina.

## Regras que não se negociam

1. **Dinheiro é inteiro de iene.** Nada de ponto flutuante, nem em cálculo intermediário
   (RG-002, RG-003).
2. **A linha guarda o valor apurado na emissão** (RG-005). Alteração de preço no catálogo nunca
   altera OS já emitida. Guarde quantidade, valor unitário e valor da linha; não referencie preço
   vivo.
3. **Mão de obra tem dois modelos** (ADR-0009): item com preço fixo, ou item com tempo padrão que
   multiplica a taxa-hora do inquilino. A linha guarda o resultado, não a fórmula.
4. **Imposto de consumo exibido** (ADR-0016): alíquota por inquilino, modo 内税 ou 外税, regra de
   arredondamento explícita e testada.
5. **Recebimento é simples** (ADR-0010): pago ou pendente, mais a forma. Sem parcial, sem caixa,
   sem relatório de pendência.
6. **Nada de documento legal japonês** (RG-007). O PDF é orçamento e ordem de serviço, e diz isso.

## Ordem de apuração

Linha a linha: quantidade × valor unitário → valor da linha → soma → desconto, se houver →
imposto conforme o modo do inquilino → total. Arredondamento só uma vez, no ponto definido pelo
parâmetro, nunca a cada linha e de novo no total.

## Casos tortos que precisam de cenário

- Serviço com tempo padrão e inquilino sem taxa-hora configurada.
- Peça lançada e depois removida da OS.
- OS concluída e reaberta.
- Desconto maior que o total.
- Alteração de preço no catálogo entre o orçamento e a OS.
