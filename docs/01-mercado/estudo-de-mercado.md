# Benchmark — sistemas de oficina no Japão

> Levantado em 2026-12-20 em sites japoneses do setor (自動車整備ソフト / 整備工場管理システム).

## Preço praticado

| Categoria | Inicial | Mensal |
|---|---|---|
| Nuvem especializada em oficina | ¥0–100.000 | ¥8.000–30.000 |
| Nuvem (faixa mais ampla citada) | ¥0–300.000 | ¥15.000–80.000 |
| Instalado / on-premise | ¥500.000–3.000.000 | ¥30.000–100.000 (manutenção) |
| Desenvolvimento sob medida | ¥3–15 milhões | ¥50.000–200.000 |

Produtos de entrada citados por nome:
- CarRide — versão gratuita; pago a partir de ¥6.000/mês, contrato mensal
- DREAM POWER — a partir de ¥6.000–6.600/mês, contrato mensal; PC adicional ¥2.000 / ¥1.000
- GATCH — a partir de ¥9.800/mês
- Um dos comparativos cita ¥5.000/mês de mensalidade com ¥325.000 de inicial + ¥200.000 de software base

Líderes de mercado (Broadleaf, gNOTE) cobram ¥300.000–1.200.000 só de implantação.
Broadleaf tem mais de 30.000 oficinas instaladas; gNOTE mais de 8.000.

**Implicação para o ticket:** o piso do mercado está em ¥6.000/mês e a faixa típica em
¥8.000–30.000. Não existe pressão para ticket muito baixo — o setor já paga nessa faixa.
Isso melhora bastante a conta de viabilidade levantada antes.

## Conjunto de funções considerado básico lá

Núcleo citado de forma recorrente:
- 顧客・車両管理 — cliente e veículo (incluindo chassi, modelo), histórico de manutenção
- 見積・請求 — orçamento e fatura
- 整備履歴 — histórico de serviço
- 車検満了日管理 + 案内DM — controle da data de vencimento do shaken e geração do aviso
- 部品在庫 — estoque de peças, com alerta de ponto de pedido
- 入庫予約 — agendamento de entrada

**Para oficina de 1 a 3 pessoas**, um dos guias é explícito: bastam três funções —
cadastro de cliente, aviso de shaken e emissão simples de fatura — na faixa de
¥5.000–15.000/mês. Outro guia resume o essencial em quatro: notificação, histórico,
agendamento e fatura.

## O número que justifica o aviso de shaken

- Controle da data de vencimento + confecção e envio dos cartões de aviso consome
  **15 a 20 horas por mês** numa oficina.
- A prática padrão é contato em três ondas: 90, 60 e 30 dias antes do vencimento
  (outra fonte: 2 meses e 1 mês antes; outra: 45–60 dias antes).
- Sistemas atribuem **+15% na taxa de entrada de veículo (入庫率)** ao controle de shaken.
- Elaborar um orçamento à mão leva 20 a 30 minutos por unidade.
- O canal de aviso migrou de cartão postal para LINE e SMS.

## Recomendação de fasagem que o próprio setor dá

Um dos guias recomenda começar por **duas funções apenas — orçamento e aviso de shaken** — e
só depois acrescentar estoque de peças e CRM.

Outro ponto: quando o fluxo de trabalho da oficina é próximo do padrão do setor, pacote de
nuvem resolve; desenvolvimento sob medida só se justifica com operação fora do padrão.
**Para nós isso significa: o diferencial não pode ser a função, tem que ser o idioma e o
atendimento em português.** Em função pura, o incumbente japonês ganha.
