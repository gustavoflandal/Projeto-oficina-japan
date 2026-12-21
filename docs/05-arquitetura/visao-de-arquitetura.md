# Visão de arquitetura

Estado: Rascunho para revisão · 20/12/2026

## Forma

Aplicação web multi-inquilino, base única, hospedada em região de Tóquio (ADR-0003, ADR-0013).
Frontend servido como PWA instalável; backend em monólito modular; um banco PostgreSQL com RLS.

Não há microsserviço, fila nem segundo banco na v1. Fundador solo opera o que consegue depurar
sozinho às dez da noite.

## Camadas

| Camada | Responsabilidade |
| --- | --- |
| Interface | Telas do balcão e do celular, i18n, formatação de iene e data em JST |
| Aplicação | Casos de uso: abrir OS, apurar total, gerar PDF, marcar aviso |
| Domínio | Regras da OS, precificação de mão de obra, imposto de consumo, janelas de shaken |
| Dados | PostgreSQL com RLS por inquilino |
| Borda | Webhook do Paddle, geração de PDF, importador de planilha |

## Fronteiras que não se cruzam

1. Nada que produza documento legal japonês entra em nenhuma camada (RG-007).
2. Cálculo de valor da OS mora no domínio, não na tela nem no banco.
3. Cobrança da assinatura é borda: o resto do sistema só lê a situação do inquilino.
4. Nenhuma mensagem sai automaticamente para o cliente final da oficina na v1 (ADR-0008).

## O que é plugável depois

Estoque e fornecedores (fase 2) entram como módulo que o núcleo não importa. A OS passa a
consumir uma interface de baixa de peça que, com o módulo desligado, não faz nada.
