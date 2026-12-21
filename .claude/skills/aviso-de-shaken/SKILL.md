---
name: aviso-de-shaken
description: Regras do aviso de vencimento do shaken. Use ao especificar ou implementar a tela de shaken, as janelas de aviso, o registro de aviso e o texto da mensagem.
---

# Aviso de shaken

É o recurso de retenção do produto (ADR-0008). Também é a função que mais facilmente escorrega
para fora do escopo.

## O que é

Uma data por veículo, mais o registro de que o dono avisou o cliente. Nada além disso.

## Regras

1. **Vencimento é `date`, em JST** (RG-004). Não é timestamp e não sofre conversão de fuso.
2. **Janelas configuráveis por inquilino**, padrão 90, 60 e 30 dias.
3. **Registro de aviso** guarda data e canal, para não avisar duas vezes. Quem envia é o dono.
4. **Nenhuma mensagem sai do sistema** enquanto a LACUNA-002 estiver aberta (DOC-00 §7, item 8).
   O produto gera o texto pronto para copiar.
5. **Não é documento legal** (RG-007). O texto é um convite para agendar, não um aviso oficial.

## Cenários obrigatórios

- Virada do dia em JST: veículo que entra na janela de 90 dias à meia-noite de Tóquio.
- Veículo com vencimento no passado: aparece como vencido, não some da lista.
- Veículo já avisado na janela de 90 dias que entra na de 60: volta a aparecer.
- Veículo sem data de vencimento: aparece em uma lista de pendência de cadastro, não na de aviso.

## O que não entra

Agendamento de entrada, carro reserva, envio automático, histórico de campanha.
