---
name: assinatura-paddle
description: Regras da assinatura e da cobrança pelo Paddle. Use ao especificar ou implementar checkout, webhook, estados da assinatura e bloqueio de inquilino inadimplente.
---

# Assinatura pelo Paddle

O Paddle é o vendedor de registro (ADR-0001). O sistema não é o cobrador: ele lê a situação.

## Antes de implementar

Confira a **LACUNA-008**: conta aberta, aprovada para vendedor brasileiro e com sandbox. Sem
sandbox não se constrói nem se testa o checkout. Sessão ASS-1 não abre sem isso.

## Regras

1. **Plano único, sem teste grátis** (ADR-0011). Estados: ativa, inadimplente, cancelada
   (RG-013). Não existe estado de teste nem contador de uso.
2. **Webhook verificado por assinatura** antes de qualquer efeito, e **idempotente** pela chave do
   evento (RG-014). Evento repetido não produz segundo efeito.
3. **Falha retorna erro** para o provedor tentar de novo. Nunca engolir evento.
4. **Nenhum dado de cartão** entra no sistema, em nenhuma forma, nem em log.
5. **Iene é zero casas**; cobrança mínima ¥100 (RG-003).
6. **Provedor é substituível**: o resto do sistema lê a situação do inquilino, não a API do
   Paddle. Nenhum módulo de negócio importa biblioteca de cobrança.

## Inadimplência

O que acontece com o inquilino inadimplente ainda não está definido em requisito. Proponha e
registre por ADR antes de implementar; não decida no código.

## Fora deste produto

NFS-e de exportação, câmbio e enquadramento no Simples são do dono do projeto, não do sistema.
Ver `docs/02-estrategia/cobranca-da-assinatura.md`.
