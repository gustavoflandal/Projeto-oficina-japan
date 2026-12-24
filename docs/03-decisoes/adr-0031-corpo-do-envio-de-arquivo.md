# ADR-0031 — Envio de arquivo vai em corpo bruto, e `multipart/form-data` é recusado

Estado: **Aceita** · 23/12/2026 · Afirmada pelo dono do projeto

## Contexto

O **ADR-0029** pôs documento técnico em `bytea` no PostgreSQL. Falta dizer **como os bytes chegam**.

O **ADR-0021**, aceito, fixou que rota com corpo só aceita `application/json`. Essa exigência é parte
da defesa contra pedido forjado de outro site: o §34 dele diz que, sem ela, "forjar uma entrada não
precisa do cookie da vítima".

Arquivo em JSON significaria codificá-lo em texto, o que **cresce um terço** e passa pela memória do
servidor duas vezes — e o ADR-0029 já avisa que `bytea` atravessa a memória inteira a cada pedido.

## O que foi examinado, e que muda a conclusão

A proteção do ADR-0021 **não vem de o corpo ser JSON**. Vem de o tipo de conteúdo **não ser um dos três
que um formulário consegue enviar de outro site sem pedir licença ao navegador**: `text/plain`,
`multipart/form-data` e `application/x-www-form-urlencoded`. Qualquer outro tipo obriga o navegador a
perguntar antes, e é aí que o pedido forjado morre.

Então aceitar `image/jpeg` ou `application/octet-stream` **preserva a garantia**; aceitar
`multipart/form-data` — a forma mais comum de enviar arquivo na web — **a destrói**.

## Decisão proposta

- **O arquivo vai no corpo, bruto**, com o tipo do arquivo declarado no cabeçalho de tipo de conteúdo.
- **`multipart/form-data` é recusado**, assim como `text/plain` e `application/x-www-form-urlencoded`.
  Recusa explícita, não omissão: a lista é de tipos **aceitos**, e o que não está nela cai fora.
- O que descreve o documento — título, texto, a que modelo pertence — vai em **JSON, numa rota
  separada**, que cria o documento antes de o arquivo subir. Assim nenhuma rota mistura os dois.
- As defesas existentes continuam valendo por cima, e são três camadas, não uma: a conferência de
  origem, a marca da sessão do **ADR-0026** (que toda rota que grava exige) e o teto de tamanho.

## Alternativas consideradas

- **Arquivo em JSON, codificado em texto.** Não abre exceção nenhuma, e custa um terço a mais de
  tamanho e uma passagem a mais pela memória, sobre um `bytea` que já é caro de trafegar.
- **`multipart/form-data`**, o caminho comum da web. Recusado: é justamente um dos três tipos que um
  formulário de outro site envia sem licença, então desfaria a defesa que o ADR-0021 comprou.
- **Endereço assinado, com o arquivo indo direto ao armazenamento.** Não se aplica: o arquivo vai para
  o banco, não para armazenamento de objeto.

## Consequências

- O ADR-0021 ganha **uma exceção estreita e nomeada**, em vez de ser contrariado em silêncio.
- A tela faz **dois pedidos** para criar documento com arquivo. É mais trabalho na tela, e mantém a
  rota que recebe bytes sem lógica de negócio.
- Quem implementar **prova a recusa**: pedido com `multipart/form-data`, com `text/plain` e sem tipo
  nenhum tem de ser recusado, com teste que morra se a lista virar lista de proibidos.

## Afirmada em 23/12/2026

O dono do projeto confirmou o corpo bruto com recusa de `multipart/form-data`. A exceção ao ADR-0021
fica nomeada e estreita, e o raciocínio que a sustenta é o de que a defesa vem do tipo de conteúdo não
ser um dos três que um formulário envia de outro site, não de ele ser JSON.

## O que foi perguntado

Isto abre exceção a uma decisão que você já afirmou (ADR-0021), e por isso está como Proposta. A
exceção é estreita e o raciocínio está acima: ou ela é afirmada, ou o arquivo vai em JSON codificado,
pagando tamanho e memória.
