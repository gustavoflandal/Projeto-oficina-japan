# ADR-0033 — A primeira grafia cadastrada é a que vale, e a adoção é silenciosa

Estado: **Aceita** · 24/12/2026 · Afirmada pelo dono do projeto

## Contexto

A revisão da Task 3 da CAD-2A achou o que duas revisões anteriores não tinham visto: **a adoção troca a
grafia digitada, em silêncio e para sempre.** Digitar `suzuki` onde já existe `Suzuki` grava `Suzuki`.

Isso contraria a letra de duas regras do DOC-10, que o dono aprovou:

- **RN-10-006:** "O nome é gravado e exibido **como foi digitado**."
- **RN-10-003 `[INVIOLÁVEL]`:** "**Escolher** uma sugestão que veio da base cria a linha na oficina" — e
  no caminho medido não há escolha: a adoção é automática.

**De onde veio.** Não veio do implementador, que transcreveu fielmente o plano, nem do dono: veio de uma
premissa que **o controlador escreveu no plano da sessão** e que **não está** entre as 17 premissas do
DOC-10 §8 que o dono aprovou. Ela atravessou a implementação e **duas revisões** antes de alguém abrir a
regra vizinha e comparar.

## Decisão

**A primeira grafia cadastrada é a que vale, e a adoção é silenciosa.** Digitar uma forma que já existe
no catálogo da oficina liga à linha existente, com a grafia dela, sem perguntar.

As duas regras ganham a ressalva: a RN-10-006 passa a valer para o nome **na sua primeira gravação**, e a
RN-10-003 trata a adoção como automática, não como escolha do balcão.

## Alternativas consideradas

- **Mostrar a sugestão e o balcão escolher** ("Você quis dizer Suzuki?"). Fiel à letra da RN-10-003, e
  nenhuma grafia seria descartada sem alguém ver. Custa um clique por marca nova, todo dia, numa ação que
  o balcão faz ao cadastrar carro.
- **Gravar como foi digitado, cada grafia uma linha.** Fiel à letra da RN-10-006, e **esvazia o cadastro**:
  `suzuki` e `Suzuki` viram duas marcas, que é exatamente o problema que o catálogo existe para resolver.

## Consequências

- O catálogo não acumula grafia duplicada, que é o motivo de ele existir.
- **A grafia do balcão é descartada sem aviso.** Quem digita `TOYOTA` numa oficina onde já existe `Toyota`
  vê `Toyota` depois de gravar, sem explicação. É o custo aceito.
- Vale igual para o mecânico, que não tem como saber que houve troca.
- A ordem de cadastro passa a importar: **quem cadastrou primeiro fixou a grafia da oficina.** Mudar
  depois é o renomear, que é só do dono.
- Uma marca criada antes de a base tê-la **fica com a grafia da oficina**; quando a base ganhar aquele
  nome, a oficina continua com o seu. A base não sobrescreve ninguém.

## O que esta decisão não cobre

**Não** decide o que acontece quando o dono renomeia uma marca e isso a afasta da base — a tarefa do
renomear precisa olhar esse caso, porque hoje a sugestão casa por nome e não por identificador.
