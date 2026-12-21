---
name: localizacao-iene-e-idioma
description: Regras de moeda, data e idioma. Use ao formatar valor em iene, tratar data em JST, escrever string de interface, ou mexer em qualquer coisa de i18n e grafia japonesa.
---

# Localização: iene, data e idioma

## Iene

- Zero casas decimais, em toda parte: tela, PDF, campo de entrada, cálculo (RG-003).
- Armazenamento em inteiro (RG-002). Ponto flutuante é proibido.
- Separador de milhar conforme o idioma da interface; o símbolo é ¥.
- Cobrança mínima da assinatura: ¥100.

## Data

- Toda data operacional em JST (RG-004). O servidor pode rodar em UTC; a regra de negócio, não.
- Vencimento de shaken é `date`. Nunca converta para timestamp "por garantia".
- Teste de virada de dia é obrigatório onde houver janela (skill `aviso-de-shaken`).

## Idioma

- Nenhuma string fixa no código, nem mensagem de erro (RG-008).
- Idioma é por usuário, herdando o padrão do inquilino (ADR-0007). A oficina pode ter funcionário
  japonês e dono brasileiro na mesma tela.
- Português 100% na v1; japonês das telas na fase seguinte, sem mudança de arquitetura.
- `item_catalogo` tem campo para segundo nome, **não usado na v1**. Não invente tradução de
  serviço nem de peça: tradução automática de item vira orçamento errado na frente do cliente.
- Texto livre (observação) fica em um idioma só, sem tradução.

## Grafia japonesa

Nome japonês mistura kanji, kana e alfabeto latino, e a ordenação depende da leitura.
`[LACUNA-011]` decide se haverá campo de leitura. Até lá, não assuma ordenação alfabética
ingênua.
