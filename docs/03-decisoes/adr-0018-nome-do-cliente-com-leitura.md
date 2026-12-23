# ADR-0018 — Nome do cliente com campo de leitura opcional

Estado: **Substituída pelo ADR-0022** · 22/12/2026 · era Aceita · 22/12/2026

## Contexto

A clientela da oficina é majoritariamente brasileira (design aprovado §9.4), mas a oficina também
atende japonês, e toda a papelada do veículo é em japonês. Os dois públicos escrevem o nome de
formas incompatíveis:

- O cliente brasileiro tem nome em alfabeto latino. Documento japonês de estrangeiro costuma
  trazer o mesmo nome em katakana.
- O cliente japonês tem nome em kanji, e sistema japonês sempre guarda a leitura em kana
  (フリガナ), porque é por ela que se ordena e se procura. Kanji não tem ordem alfabética útil.

A oficina procura cliente pelo nome todo dia. Errar a modelagem aqui significa migração de dado
depois, com nome já digitado.

## Decisão

Um campo de nome, que aceita qualquer escrita, e um campo de leitura em kana, opcional. A busca
procura nos dois.

## Alternativas consideradas

- **Campo único de nome, sem leitura.** Mais simples de digitar. Ordenar lista de cliente japonês
  passa a ser ordem de ponto de código, que não serve, e o nome não casa com a papelada do carro.
- **Sobrenome e nome separados, com leitura em cada um** (姓/名 + フリガナ, o padrão japonês).
  Mais fiel ao Japão e quatro campos para preencher. Reprovado pelo teste de escopo: oficina de
  três pessoas não digita quatro campos por cliente.

## Consequências

- Fecha a LACUNA-011.
- A busca cobre nome e leitura na mesma consulta.
- A ordenação usa a leitura quando existe e o nome quando não existe.
- Fica mais difícil: hiragana, katakana e kana de meia largura são a mesma leitura para quem
  digita, e o PostgreSQL não os trata como iguais. A busca precisa normalizar, o que vira regra
  verificável no DOC-02 em vez de ficar a cargo de quem implementa.
- A leitura ser opcional é escolha deliberada: obrigá-la atrapalharia o caso comum, que é cliente
  brasileiro. O preço é lista de cliente japonês mal ordenada quando a oficina deixa em branco.
