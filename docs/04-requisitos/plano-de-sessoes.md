# Plano de sessões

Estado: Rascunho · 20/12/2026

Uma sessão implementa um módulo ou parte dele. Sessão grande se divide em A e B. A complexidade
define o modelo (ADR-0017).

| Sessão | Escopo | Depende de | Complexidade |
| --- | --- | --- | --- |
| FND-1 | Fundação copiada do portfólio, ambiente, banco, definição de pronto | — | Alta |
| FND-2 | Inquilino, usuário, autenticação, RLS e isolamento verificado por teste | FND-1 | Alta |
| FND-3 | i18n completo, português 100%, formatação de iene e data em JST | FND-2 | Média |
| CAD-1 | Clientes e veículos | FND-2 | Média |
| CAD-2A | Marcas e modelos: base, acréscimo da oficina, adoção e migração do veículo | CAD-1 | Alta |
| CAD-2B | Documentos técnicos da oficina ligados a modelo | CAD-2A | Alta |
| CAT-1 | Catálogo de serviços e peças, taxa-hora e tempo padrão | CAD-2A | Média |
| OS-1A | Ordem de serviço: estrutura, linhas, cálculo, imposto de consumo | CAT-1 | Alta |
| OS-1B | Orçamento e OS em PDF A4, recebimento simples, mecânico responsável | OS-1A | Média |
| SHA-1 | Aviso de shaken: lista por dias restantes, marcação e registro de aviso | CAD-1 | Média |
| IMP-1 | Importador de planilha com pré-visualização e erro por linha | CAD-1 | Alta |
| ASS-1 | Assinatura pelo Paddle: checkout, webhook idempotente, estados | FND-2, LACUNA-008 | Alta |
| EST-1 | Estoque e fornecedores | fase 2 | Média |

## Antes da primeira sessão

1. ~~Confirmar o ADR-0015 (stack).~~ Confirmado em 21/12/2026.
2. Fechar a LACUNA-008 (conta Paddle e sandbox), que bloqueia a ASS-1. Não bloqueia FND nem CAD.
3. Fechar a LACUNA-007 (capacidade), que dimensiona as fatias.
