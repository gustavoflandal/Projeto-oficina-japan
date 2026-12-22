# ADR-0019 — Placa aceita livre, com aviso quando não parece japonesa

Estado: Aceita · 22/12/2026

## Contexto

A placa japonesa tem quatro partes: região em kanji, classificação de até três dígitos, um kana e
o número de até quatro dígitos — por exemplo `品川 300 あ 12-34`. Mas existem placas reais que não
encaixam nesse molde: a provisória (仮ナンバー), a de veículo importado, e variações de veículo
leve e de moto.

A placa é como a oficina acha o carro. Um erro de digitação não some: vira um segundo veículo, com
histórico partido entre os dois.

## Decisão

O campo aceita qualquer texto e nunca recusa. Quando o valor não se parece com placa japonesa, a
tela mostra um aviso, que não impede gravar. A placa não se repete dentro da mesma oficina.

## Alternativas consideradas

- **Aceitar livre sem aviso.** Menos código. O erro de digitação passa e o veículo duplicado
  aparece semanas depois, quando alguém procura o histórico e acha metade.
- **Validar e recusar o que não encaixa.** Garante placa bem formada e barra a provisória e a
  importada — e aí a oficina não consegue cadastrar o carro que está no pátio. Recusar cadastro
  de serviço que a oficina vai prestar de qualquer jeito é pior que aceitar texto torto.

## Consequências

- Fecha o item em aberto do design aprovado §9 sobre formato de placa.
- "Parece placa japonesa" é heurística: vai avisar em placa válida de vez em quando. Por isso o
  aviso nunca bloqueia, e o texto diz que é conferência, não erro.
- O aviso é texto, não só cor ou ícone (RG-011).
- Fica mais difícil: a unicidade por oficina é sobre o texto gravado. `品川300あ1234` e
  `品川 300 あ 12-34` são a mesma placa para a oficina e textos diferentes para o banco. A
  comparação precisa de forma normalizada, o que vira regra no DOC-03.
