---
name: importacao-idempotente
description: Regras do importador de planilha. Use ao especificar ou implementar a importação de clientes, veículos e datas de vencimento.
---

# Importação idempotente

O importador existe porque a tela de shaken nasce vazia e ninguém digita centenas de carros antes
de ver utilidade (ADR-0014). Ele é operado pelo próprio dono da oficina, sem ninguém para
socorrê-lo.

## Regras

1. **Pré-visualização antes de gravar** (RG-012). O dono vê o que vai entrar e confirma.
2. **Erro por linha**, com o número da linha e o motivo em linguagem de gente. Linha inválida não
   grava nada.
3. **Idempotente**: importar o mesmo arquivo duas vezes não duplica cliente nem veículo. A chave
   natural do veículo é a placa dentro do inquilino.
4. **Nunca aborta tudo por uma linha ruim**: grava as válidas, reporta as outras, permite
   reenviar só as corrigidas.
5. **Nada de migração assistida** pelo fornecedor. O importador é autoatendido, e é essa a
   diferença que o ADR-0014 registra.

## Casos tortos que precisam de cenário

- Planilha com cabeçalho diferente, fora de ordem, ou com coluna a mais.
- Data em formato japonês, brasileiro ou de era (令和).
- Placa repetida no mesmo arquivo.
- Cliente novo com veículo já existente em outro cliente.
- Arquivo grande o bastante para estourar o tempo de uma requisição.
