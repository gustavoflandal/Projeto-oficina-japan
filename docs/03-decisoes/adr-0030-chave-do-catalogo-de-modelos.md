# ADR-0030 — O catálogo identifica o modelo por marca, modelo, ano e motorização

Estado: **Aceita** · 23/12/2026 · Afirmada pelo dono do projeto

## Contexto

O dono do projeto pediu cadastro de marcas e modelos, **já pensando em amarrar peça e serviço a
modelo**. Isso faz da chave do catálogo uma decisão estrutural: é ela que uma peça consultará para
dizer se serve.

Pesquisa feita em 23/12/2026 sobre como o mercado japonês identifica veículo, antes de escrever:

- No Japão o **código de chassi** é o que se usa em primeiro lugar, não marca, modelo e ano. Uma
  publicação japonesa fala "EK9", não "Civic Type R 1999". O código é dado pelo fabricante e por ele se
  identificam cilindrada e tipo de carroceria.
- Esse código vive no **型式 (katashiki)**, impresso no **車検証** — o certificado que a oficina tem na
  mão em todo serviço de shaken.
- Catálogo de peça japonês é chaveado nisso. Um registro real lista código de chassi, motor, grade,
  carroceria e **faixa de datas** — por exemplo chassi `LH120`, motor `2LTE`, de 05.1992 a 08.1993 —,
  nunca "Toyota Hiace 1992".
- O quanto é específico: no N-BOX da Honda a primeira geração é `JF1` e `JF2`, a segunda `JF3` e `JF4`,
  a terceira `JF5` e `JF6`; avançam de dois em dois porque ímpar é tração dianteira e par é 4x4.

## Decisão

**O catálogo identifica o modelo por marca, modelo, ano e motorização.** O katashiki **não** entra
nesta versão.

A decisão é do dono do projeto, tomada com a pesquisa acima na frente, e a razão dela é legítima: é a
estrutura que ele e os donos de oficina **reconhecem**, vindos do Brasil, e o produto inteiro é vendido
por atender brasileiro em português.

## A consequência, dita por inteiro

**Com esta chave, uma peça não poderá afirmar com segurança que serve.** Marca, modelo, ano e
motorização **não distinguem** o que o catálogo japonês distingue — em alguns modelos não separam nem a
tração, como o exemplo do N-BOX mostra.

Então, quando a **CAT-1** chegar e o catálogo de peças for amarrado a modelo, o que existirá é:

- **Organização e sugestão:** "esta peça costuma servir neste modelo" — útil, e é o que uma oficina de
  três pessoas de fato usa.
- **Não decisão:** o sistema não dirá "serve" ou "não serve" sem que alguém confira.

Isto fica registrado para que ninguém, daqui a seis meses, descubra isso dentro da CAT-1 e ache que
foi esquecimento. **Foi escolha, com o custo na mesa.**

## Alternativas consideradas

- **Katashiki como chave**, com marca e modelo como nome legível. É o que o mercado japonês usa e o que
  tornaria a amarração com peça confiável. Custa um campo a mais no veículo, lido de um documento que a
  oficina já tem aberto. **Recusada pelo dono** em favor da estrutura familiar.
- **Só marca e modelo**, sem ano nem motorização. Mais barato, e fecharia qualquer caminho para peça.

## O caminho de volta, se um dia for preciso

Acrescentar o katashiki depois é **uma coluna no veículo e uma no modelo**, mais a tela que a lê. Não
exige refazer o catálogo: marca, modelo, ano e motorização continuam sendo o nome legível, e o
katashiki entraria como a chave fina ao lado.

O custo de adiar não é a migração — é o **dado histórico**: veículos cadastrados sem katashiki não o
ganham sozinhos, e preencher depois significa pegar cada 車検証 de novo. Por isso o custo cresce com o
número de veículos cadastrados, e não com o tempo.

**Nenhum campo especulativo entra agora por causa disto.** A proibição 15 vale: campo que a oficina não
usaria toda semana não entra "por garantia".
