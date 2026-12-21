# ADR-0010 — Recebimento simples na ordem de serviço, sem módulo financeiro

Estado: Aceita · 20/12/2026

## Contexto

A ordem de serviço registra valor. Oficina de três pessoas precisa saber diariamente o que já foi
pago, mas um razão de contas a receber é módulo próprio e contraria "completo porém simples".

## Decisão

A ordem de serviço guarda a situação de pagamento (pago ou pendente) e a forma de pagamento, como
campos. Não entram pagamento parcial, relatório de pendências nem fechamento de caixa. A OS
também registra o mecânico responsável, em campo opcional, sem permissão associada.

## Alternativas consideradas

- Só o valor na OS: deixa o dono sem saber quem deve, que é pergunta diária.
- Contas a receber completo: vira módulo financeiro, com parcial, caixa e relatório.

## Consequências

- Situação e forma de pagamento são campos da OS, não entidades de um razão.
- Quem precisa de controle de inadimplência de verdade não é atendido na v1.
- O campo de mecânico sustenta relatório de produtividade depois.
