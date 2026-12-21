---
name: especificar-modulo
description: Escrever ou revisar a especificação de um módulo deste projeto. Use ao preencher qualquer DOC de docs/04-requisitos/modulos.
---

# Especificar módulo

Modelo em `docs/_modelos/modulo-modelo.md`. O DOC-00 §4 já tem as regras globais: não as repita no
módulo, referencie.

## Passos

1. Leia o DOC-00, o design aprovado (`docs/00-visao/design-aprovado-v1.md`) e os ADRs ligados.
2. Escreva o objetivo em duas ou três frases, e **o que fica de fora**, dizendo qual módulo faz.
3. Liste os dados de que o módulo é dono, com a chave natural.
4. Escreva as regras com ID no padrão `RN-<módulo>-NNN`, cada uma verificável por um teste.
   Marque `[INVIOLÁVEL]` o que nunca pode ser enfraquecido.
5. Escreva um cenário Gherkin por regra importante, incluindo o caso torto.
6. Descreva as telas e **o que não aparece nelas**.
7. Descreva as saídas impressas e o idioma de cada uma.
8. O que faltar vira `[LACUNA: ...]` aqui e uma linha em
   `docs/02-estrategia/lacunas-em-aberto.md`.

## Teste de escopo

Antes de aceitar um requisito, pergunte: o dono de uma oficina de três pessoas usaria isso toda
semana? Se não, registre como candidato de fase posterior em vez de especificar.
