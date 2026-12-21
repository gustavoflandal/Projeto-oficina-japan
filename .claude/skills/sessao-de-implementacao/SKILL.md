---
name: sessao-de-implementacao
description: Protocolo de uma sessão de implementação deste projeto, do carregamento dos documentos ao relatório final. Use ao iniciar, conduzir ou encerrar qualquer sessão do plano de sessões (FND, CAD, CAT, OS, SHA, IMP, ASS, EST).
---

# Sessão de implementação

Uma sessão implementa um módulo ou parte dele. Sessão grande se divide em A e B. Passou de 20 a 25
mensagens: feche o que está pronto e abra outra.

## 0. Antes de tudo

O ADR-0015 (stack) ainda é Proposta. **Enquanto for, nenhuma sessão de implementação começa.**
Confirme com o dono do projeto antes de abrir a primeira.

## 1. Abrir

1. Leia `docs/04-requisitos/00-documento-mestre.md`, o documento do módulo e o último relatório em
   `docs/relatorios/`. Só esses três.
2. Confirme a sessão em `docs/04-requisitos/plano-de-sessoes.md` e as dependências.
3. Se o pedido citar tecnologia fora do DOC-00 §3, pare e pergunte.
4. Use o modelo da faixa de complexidade da sessão (ADR-0017). Regra `[INVIOLÁVEL]` nunca abaixo
   de Alta.
5. Liste os IDs de requisito que a sessão cobre. Essa lista vira a matriz do relatório.
6. Crie a branch da sessão.

## 2. Conduzir

- Implemente por requisito, com o teste junto.
- Cenário Gherkin vira teste literalmente (skill `testes-gherkin`).
- Falta informação: `[LACUNA: descrição]`, pare naquele ponto, siga o resto.
- Dificuldade adiada: `[DEBITO: descrição + sessão-alvo]`. O que bloqueia a definição de pronto
  não pode ser adiado.
- Divergência entre documentos: `[CONFLITO: doc §n vs doc §m]`. O DOC-00 vence.

## 3. Proibido

As 15 proibições do `CLAUDE.md`. As que mais aparecem em sessão: enfraquecer `[INVIOLÁVEL]` para
teste passar, RLS permissiva, ponto flutuante em dinheiro, centavo em iene, declarar pronto sem
saída real, e acrescentar tela que a oficina não usaria toda semana.

## 4. Fechar

1. Bateria completa, duas execuções seguidas, zero pulados, com a saída colada.
2. Relatório em `docs/relatorios/SESSAO-<id>-relatorio.md` pelo modelo de `docs/_modelos`:
   modelo usado, matriz requisito → arquivo → teste, saída real, lacunas, débitos, decisões.
3. Lacuna nova entra em `docs/02-estrategia/lacunas-em-aberto.md`. Decisão nova vira ADR
   (skill `registrar-decisao`).
4. Commit na branch e pull request para a `main`. O merge é do dono do projeto.

Definição de pronto em vermelho significa que a sessão não terminou.
