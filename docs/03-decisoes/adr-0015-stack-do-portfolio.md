# ADR-0015 — Stack herdada do portfólio

Estado: Aceita · 21/12/2026

## Contexto

O design aprovado (§7) citava PostgreSQL, backend em TypeScript e frontend React com Vite. Em
seguida ficou decidido copiar a fundação do portfólio (ADR-0012), cuja stack é Next.js no
frontend, NestJS em monólito modular no backend e PostgreSQL 16 com RLS.

As duas coisas não combinam: copiar o chassi e trocar o framework de frontend anula o ganho da
cópia.

## Decisão

Adotar a stack do portfólio: Next.js com Tailwind, NestJS em monólito modular, PostgreSQL 16 com
RLS. Redis só se um requisito o exigir, não por padrão.

Esta decisão **substitui a linha "React com Vite"** do design aprovado (§7).

## Leitura a confirmar

O dono do projeto respondeu "sim, siga em frente" a uma pergunta que oferecia as duas opções e
recomendava esta. A decisão foi registrada como aceita a partir dessa leitura. Se a intenção era
React com Vite, este ADR precisa ser substituído antes da sessão FND-1 avançar.

## Alternativas consideradas

- Manter React com Vite: frontend mais leve, mas fundação copiada deixa de servir e o portfólio
  passa a ter dois padrões de frontend para uma pessoa manter.

## Consequências

- A fundação vem pronta: autenticação, multi-inquilino, PDF, i18n e Docker.
- O projeto herda também o peso do NestJS, acima do necessário para o tamanho da v1.
- Pedido que cite tecnologia fora desta lista: parar e perguntar.
