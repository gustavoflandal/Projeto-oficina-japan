# ADR-0032 — A base de marcas e modelos entra como uso global, lida por função

Estado: **Aceita** · 23/12/2026 · Afirmada pelo dono do projeto

## Contexto

O **ADR-0030** e o DOC-10 põem no produto uma **base de marcas e modelos entregue por nós**, que toda
oficina enxerga, mais os **acréscimos de cada oficina**, que só ela enxerga.

A `RG-001` `[INVIOLÁVEL]` exige, em tabela de dado de oficina, coluna de oficina **não nula** e política
estrita, **sem `IS NULL OR`**. Logo uma tabela só, com oficina anulável para dizer "esta linha é de
todos", **é proibida** — e proibida pelo motivo certo: `IS NULL OR` em política é exatamente o furo que
a regra existe para fechar.

O DOC-10 resolveu separando: a base em tabelas de **plataforma**, os acréscimos em tabelas da oficina,
e a ponte pela **adoção** — escolher uma sugestão da base cria a linha na oficina, e veículo e documento
só apontam para linha da oficina. Faltava dizer **como a aplicação lê a base**.

## O que já existe, e que evita inventar categoria nova

O `contrato-de-tabelas.ts` já tem a categoria: **`USOS_GLOBAIS`**, descrita como "tudo o que pode ser
lido sem contexto de oficina", com o aviso de que "acrescentar um item aqui é decisão de arquitetura,
não detalhe de implementação" — que é exatamente por que este ADR existe.

E o único item de hoje mostra a forma: a leitura de autenticação **não lê a tabela**. A aplicação tem
**zero privilégio** sobre ela e só executa uma função, que busca por igualdade e devolve apenas o que
precisa. O contrato declara a tabela `semRls` com o motivo escrito.

## Decisão proposta

A base de marcas e modelos entra em **`USOS_GLOBAIS`**, seguindo a mesma forma:

- As tabelas vivem em `plataforma`, declaradas `semRls` no contrato, **com o motivo escrito**.
- **A aplicação não tem privilégio sobre elas.** Ela executa uma função que devolve sugestões, e nada
  mais — mesmo desenho da `plataforma.localizar_login`.
- A função **só lê**. Não há caminho de escrita na base pela aplicação: a base muda por migração.
- Os acréscimos da oficina e a adoção ficam em tabelas da oficina, com RLS estrita, como tudo o mais.

## Alternativas consideradas

- **Uma tabela só, com oficina anulável.** Proibida pela `RG-001`, e pelo motivo certo.
- **Copiar a base inteira para cada oficina ao criar a oficina.** Encaixa na RLS sem exceção nenhuma, e
  custa duplicar milhares de linhas por inquilino, com atualização da base virando migração em cada um.
- **Privilégio de leitura direto na tabela de plataforma.** Mais simples de escrever e sai da forma que
  o contrato já tem: hoje nenhuma tabela de plataforma é lida direto pela aplicação, e abrir a primeira
  exceção gasta a clareza da regra por pouco ganho.

## Consequências

- A base é compartilhada **sem nenhuma política frouxa em lugar nenhum**: ela simplesmente não tem dado
  de oficina.
- A aplicação continua sem conseguir ler tabela de plataforma direto, o que mantém o contrato
  verificável por varredura, como já é.
- **A base só muda por migração.** Atualizar a lista de modelos é entregar versão, não editar no
  produto — e isso tem de estar claro no DOC-10, porque muda a expectativa de quem pede "o modelo novo".
- Quem implementar acrescenta o item em `USOS_GLOBAIS` **com o motivo**, e o teste de contrato passa a
  cobrá-lo, como já cobra o de hoje.

## Afirmada em 23/12/2026

O dono do projeto confirmou a entrada em `USOS_GLOBAIS` com leitura por função e **privilégio nenhum**
sobre a tabela. Com isso nenhuma tabela de plataforma passa a ser lida direto pela aplicação, e a
varredura do contrato continua valendo como está.

Ele viu, junto, a consequência: **a base só muda por migração.** Modelo novo que uma oficina precise
hoje entra como acréscimo dela, que funciona na hora; entrar na base compartilhada é versão nova.

## O que foi perguntado

Acrescentar item a `USOS_GLOBAIS` é, pelo próprio comentário do contrato, decisão de arquitetura. Por
isso está como Proposta, e não como detalhe da sessão.
