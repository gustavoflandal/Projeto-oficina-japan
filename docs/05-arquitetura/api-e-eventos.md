# API e eventos

Estado: Rascunho inicial · 20/12/2026

## Superfície externa

A v1 tem uma única entrada externa: o **webhook do Paddle**.

| Aspecto | Regra |
| --- | --- |
| Verificação | Assinatura do provedor conferida antes de qualquer efeito (RG-014) |
| Idempotência | Evento repetido não produz segundo efeito. Chave: identificador do evento |
| Efeito | Atualiza a situação da assinatura do inquilino. Nada além disso |
| Falha | Erro retorna para nova tentativa do provedor; nunca engole evento |

Nenhuma API pública para terceiros na v1. Nenhuma integração com fornecedor de peças — é onde o
incumbente japonês ganha, e não vamos disputar (ADR-0002).

## Eventos internos

Não há barramento na v1. Quando o estoque entrar (fase 2), a baixa de peça pela conclusão da OS
é o primeiro candidato a evento, com chave de idempotência por linha da OS.

## Saída de mensagem

Nenhuma. O aviso de shaken gera texto para o dono copiar, não mensagem enviada pelo sistema
(ADR-0008). Enquanto a LACUNA-002 estiver aberta, isso é proibição do DOC-00 §7, item 8.
