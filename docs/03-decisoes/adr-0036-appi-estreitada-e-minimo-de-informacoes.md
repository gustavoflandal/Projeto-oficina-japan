# ADR-0036 — LACUNA-001 estreitada a quatro entregas, e mínimo de informações como princípio

Estado: **Aceita** · 24/12/2026 · Afirmada pelo dono do projeto

## Contexto

A LACUNA-001 estava escrita como "exigências concretas da APPI para operador estrangeiro de pequeno
porte", e nessa largura **bloqueava o primeiro dado real** de cliente, de veículo e — por arrasto — o
primeiro arquivo técnico do catálogo. Uma lacuna desse tamanho não fecha nunca: não dá para saber
quando acabou.

O dono trouxe em 24/12/2026 a informação de um cliente interessado: o sistema atenderá só clientes
brasileiros, com o mínimo de informações cadastradas, e isso não é tido como problema dentro da
comunidade nikkei.

Apurado em fonte pública, **a parte jurídica dessa informação não se sustenta**, em três pontos: não há
piso de tamanho desde 2015; a lei alcança dado de **pessoas no Japão**, qualquer que seja a
nacionalidade do titular; e ser processador a mando da oficina **não isenta**, porque a restrição de
transferência internacional alcança também o 委託 e o Brasil não está na lista curta de países
reconhecidos. O detalhe e as fontes estão em `docs/07-regulatorio/panorama-regulatorio.md` §4.

**A parte operacional, porém, é boa e aproveitável:** mínimo de informações reduz de verdade o que há a
proteger, a declarar e a perder.

## Decisão

Duas coisas.

**1. A LACUNA-001 passa a ser quatro entregas nomeadas**, cada uma com dono e sessão: texto de
finalidade de uso (001-a), cláusula de medidas equivalentes no contrato com cada oficina (001-b),
resposta a pedido de acesso e exclusão (001-c), caminho de notificação de vazamento (001-d). As três
primeiras travam o primeiro dado real de cliente e de veículo; a quarta trava qualquer piloto.

**O primeiro arquivo técnico do catálogo destrava agora.** Material da própria oficina não é dado
pessoal de ninguém.

**2. Mínimo de informações vira princípio de projeto.** Campo de dado pessoal só entra se a oficina o
usar na operação. Na dúvida, fica fora. Casa com a proibição 15 do `CLAUDE.md`, que já barra tela e
campo que uma oficina de três pessoas não usaria semanalmente — esta decisão estende a mesma régua ao
dado pessoal, com um motivo a mais: o que não se guarda não vaza.

## Alternativas consideradas

- **Fechar a LACUNA-001** com base na informação do cliente. Recusada: nem o cliente, nem o dono, nem
  quem escreve isto faz avaliação jurídica, e os três pontos acima mostram que a conclusão não segue da
  premissa. Fechar seria registrar como resolvido algo que ninguém resolveu.
- **Deixar como estava.** Recusada: trava trabalho que nada tem a ver com dado pessoal, e não diz quando
  teria acabado.

## Consequências

- Quatro itens pequenos e verificáveis no lugar de um bloqueio sem fim. Três deles são documento, não
  código.
- **O risco não foi eliminado, foi dimensionado.** A lei continua alcançando a operação, e o Artigo 28
  continua pedindo uma rota.
- A premissa do cliente fica registrada **como premissa de operação**, atribuída e datada, e não como
  avaliação jurídica. Se alguém a ler daqui a um ano, verá de onde veio e o que ela não resolve.
- Antes de haver dinheiro de cliente envolvido, uma hora de advogado japonês ou de 行政書士 substitui o
  que está escrito aqui.
