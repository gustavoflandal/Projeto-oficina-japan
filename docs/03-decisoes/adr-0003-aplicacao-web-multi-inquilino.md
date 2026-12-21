# ADR-0003 — Aplicação web multi-inquilino, sem loja de aplicativo

Estado: Aceita · 20/12/2026

## Contexto

O diferencial do produto é entrar sem implantação, contra um incumbente que cobra ¥500.000 a
¥1.200.000 para começar. O produto é operado por um fundador solo, do Brasil.

## Decisão

Aplicação web responsiva, multi-inquilino, instalável como PWA. Navegador no balcão e no celular.
Online-first, sem sincronismo offline na v1. Base única com isolamento por inquilino, não
instância por cliente.

## Alternativas consideradas

- Aplicativo de loja primeiro: a vitrine japonesa não é onde oficina procura sistema de gestão;
  ferramenta B2B não é descoberta por busca em loja. Soma revisão a cada versão e a cobrança da
  Apple de 15% a 30%, que atropela o Paddle.
- Desktop instalado, como o incumbente: fundador solo não sustenta instalação, atualização e
  suporte remoto em máquina de cliente do outro lado do mundo, e joga fora o único trunfo real.

## Consequências

- Nenhuma vitrine de loja; a aquisição depende inteiramente de indicação.
- Saídas impressas precisam de PDF A4 gerado pelo servidor.
- Uma base para todos os inquilinos exige isolamento verificado por teste, não por disciplina.
