# ADR-0008 — Aviso de shaken como recurso de retenção, sem envio automático

Estado: Aceita · 20/12/2026

## Contexto

No setor japonês, controlar vencimento de shaken e preparar os avisos consome 15 a 20 horas por
mês, e os fornecedores atribuem +15% na taxa de entrada de veículo a esse controle. A cadência
padrão é 90, 60 e 30 dias antes. O canal migrou para LINE e SMS. As oficinas-alvo executam o
shaken, não apenas encaminham.

## Decisão

O aviso de shaken é o recurso de retenção do produto, e entra na v1 como tela de veículos por
dias restantes, marcação de avisado e registro de data e canal do aviso. O texto da mensagem sai
pronto para o dono enviar. O envio automático fica fora.

## Alternativas consideradas

- Envio automático por LINE na v1: esbarra na LACUNA-002, exigências da conta oficial do LINE
  para empresa estrangeira.
- Nenhum controle de shaken: descartado. É o que transforma o sistema em gerador de trabalho em
  vez de registro do que já aconteceu.

## Consequências

- É uma data, não um documento: não conflita com o ADR-0006.
- A tela só tem valor com veículos cadastrados, o que exige o ADR-0014.
- Fechado o envio automático, resta a LACUNA-002 para reabrir o assunto.
