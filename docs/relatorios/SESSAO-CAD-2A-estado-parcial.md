# CAD-2A — estado parcial, 25/12/2026

Sessão **não encerrada**. Este documento existe porque o diário da sessão vive em `.superpowers/sdd/`,
que o git ignora: sem ele, as decisões tomadas durante a execução se perderiam com o contêiner. O que
está aqui é o que não está em nenhum commit.

## Onde parou

**Seis das nove tarefas entregues**, mais uma rodada de correção. Bateria de integração em **1.666
casos**, duas vezes seguidas, zero pulados. Unidade do backend 556. `pnpm lint` e `pnpm build` limpos.

**O frontend está vermelho em 2 casos** desde a Task 5 — `texto-do-codigo.spec.ts` e
`formulario-de-veiculo.spec.tsx` — e isso é **esperado até a Task 7**, que é quem os conserta. Quem
retomar não deve ler isso como regressão.

## A pergunta aberta, que trava a Task 8

Quando o dono corrige `Suzuky` para `suzuki` e os modelos da base **passam a aparecer** dentro da marca,
**a tela deve avisar?**

O dono afirmou o caso contrário (nome antigo na base, modelos somem). Este nunca lhe foi posto — a frase
da Decisão do ADR-0035 misturava o gatilho de um com a consequência do outro, erro de quem a escreveu,
já corrigido e marcado no próprio ADR.

A resposta do renomear já carrega os dois fatos, um código cada: `MMO_NOME_ANTIGO_NA_BASE` e
`MMO_NOME_NOVO_NA_BASE`. **Tirar um é trivial; a tela é que aguarda.**

## Decisões tomadas durante a execução, sem o dono

| Decisão | Por quê | Custo se estiver errada |
| --- | --- | --- |
| Código próprio no 409 de nome ocupado por linha arquivada | Analogia ao ADR-0028, que o dono fixou: arquivado tem de ser achável | Um código a menos para a tela |
| Recusa de renomear arquivada vale nos **três** níveis, motorização inclusive | O ADR diz "linha arquivada" sem nível; uma regra só, o balcão não guarda exceção por nível | Motorização mais rígida que o necessário; afrouxar é uma linha |
| Modelo ativo de marca arquivada continua renomeável | Testado: nada volta pela base, não há o que avisar | Nenhum caminho novo se abre |

## O contrato que a Task 8 vai ler

- Renomear responde `{ id, nome, arquivado, avisos }`, com `avisos` **sempre presente**.
- Linha arquivada: 409 `MMO_LINHA_ARQUIVADA`, `detalhes: { nivel }`.
- Nome ocupado por arquivada: 409 `MMO_NOME_DE_ARQUIVADO`, `detalhes: { nivel, linha }`. `MMO_NOME_REPETIDO`
  continua **sem** identificador.
- Os **dez textos `MMO` são do implementador**, escritos sem a tela existir ("a lista que vem com o
  sistema" em vez de "base"). A Task 8 os relê no lugar.

## Limites medidos, declarados de propósito

**O impasse a três existe.** O dono renomeia `Corola` → `Corolla`; o balcão 2 cria `Corolla` sem
confirmar com a placa P; o balcão 1 grava no `Corola` com a mesma placa P. Resultado: um `40P01` e um
500 genérico para o dono, cerca de 1 s por caso pelo `deadlock_timeout`. Vale em modelo e motorização;
em marca não fecha, porque o veículo não tem chave para a marca.

**O desfecho está travado em teste para as três vítimas possíveis:** sempre um veículo só fica com a
placa, nada se perde. Por isso não foi eliminado — foi declarado. Limite medido e declarado vale; limite
negado por escrito, não. Detalhe em `docs/05-arquitetura/seguranca-e-multiempresa.md`.

## Pendências nomeadas para a Task 9

- **A RN-10-018 do DOC-10 não reflete nada desta rodada.** Encerrar a sessão sem isso seria rebaixar
  pendência a "não crítica", que a proibição 14 barra.
- 409 por linha além do corte da lista.
- Achados C3, C4 e Q3 a Q9 da revisão da Task 6, não tratados por estarem fora do brief da rodada.
- O arquivo de teste cresceu porque os apoios não são exportados.

## Erros de quem conduziu, para não se repetirem

1. **Abençoei no ADR-0035 uma contradição com a RN-10-012**, que o dono havia aprovado, sem ver que era
   contradição — porque a premissa que a criava não estava na tabela que lhe mostrei. A revisão pegou.
2. **A frase da Decisão do mesmo ADR misturava dois casos opostos.** O implementador recusou adivinhar e
   não editou o ADR afirmado. Acertou nas duas coisas.
3. **Despachei dois implementadores na mesma árvore ao mesmo tempo**, contra regra explícita. O dano foi
   contido pelo implementador, não por mim. **Um implementador por vez, sem exceção.**
4. Duas instruções minhas no brief da Task 6 estavam erradas, e o implementador acertou ao recusar as
   duas. Pedir discordância no brief em vez de obediência é o que fez isso aparecer.
