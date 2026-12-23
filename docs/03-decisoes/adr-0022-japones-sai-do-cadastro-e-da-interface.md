# ADR-0022 — O japonês sai do cadastro e da interface; o que é do país fica

Estado: Aceita · 22/12/2026 · Substitui o ADR-0007 e o ADR-0018

## Contexto

Em conversa com possíveis clientes, o dono do projeto apurou que **as oficinas atendem 99% de
clientes brasileiros**. É informação de campo, e derruba a premissa que sustentava duas decisões
anteriores:

- o **ADR-0018** criou o campo de leitura em kana (furigana) no cadastro de cliente, para ordenar e
  procurar nome japonês;
- o **ADR-0007** previa interface bilíngue, com o japonês fora do caminho crítico.

Um campo a mais em todo cadastro para servir a 1 cliente em 100 é custo diário contra benefício
raro, e é exatamente o que a proibição 15 do DOC-00 §7 proíbe.

## Decisão

Saem do sistema: o **campo de leitura em kana** do cadastro de cliente, e a **interface em
japonês**. Se a necessidade aparecer, volta.

**Fica tudo o que é do país e não do cliente**, porque a oficina opera no Japão qualquer que seja a
nacionalidade de quem entra pela porta:

| O quê | Por que fica |
| --- | --- |
| Placa e a normalização dela (ADR-0019) | O carro do brasileiro tem placa japonesa, com kana no meio por lei: `品川 300 あ 12-34` |
| Shaken, janelas de aviso e vencimento (DOC-06) | Inspeção obrigatória do país |
| Iene sem centavos, data em JST | Moeda e fuso do país |
| Imposto de consumo (ADR-0016) | Tributo do país |
| Normalização de largura total (`１２３`, `ＡＢＣ`) | É sobre o **teclado** ser japonês, não sobre o cliente. Um brasileiro em Nagoya digita no mesmo teclado |
| Normalização de invisível e de separador | Universal: texto colado traz isso de qualquer origem |

## Alternativas consideradas

- **Manter o campo opcional e escondido.** Campo opcional ainda ocupa tela, ainda é explicado no
  treinamento e ainda precisa de regra, de teste e de migração quando mudar. Opcional não é grátis.
- **Tirar todo kana do sistema, inclusive da placa.** Impossível sem quebrar o produto: a placa
  japonesa tem um kana no meio, e sem ele não se cadastra o carro que está no pátio.

## Consequências

- O cadastro de cliente perde um campo. A tela encurta, e o balcão digita menos em toda visita.
- O cliente japonês que aparecer **continua sendo cadastrável**: o campo de nome aceita qualquer
  escrita. O que ele perde é ordenação e busca por leitura — degradação aceitável para 1%.
- As colunas de idioma (`plataforma.empresa.idioma_padrao`, `plataforma.usuario.idioma`) **ficam no
  banco, sem uso**. Removê-las é migração que não devolve nada hoje, e as mantém disponíveis se o
  japonês voltar.
- A LACUNA-011, que o ADR-0018 fechou, deixa de existir como pergunta.
- Fica mais difícil: se um dia a decisão se reverter, o dado de leitura dos clientes já cadastrados
  não existirá, e alguém terá de preenchê-lo à mão cliente por cliente.
