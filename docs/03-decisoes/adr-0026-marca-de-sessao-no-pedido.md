# ADR-0026 — A marca da sessão viaja no pedido, e a API recusa o que não bate

Estado: **Aceita** · 22/12/2026 · Afirmada pelo dono do projeto em 23/12/2026

## Contexto

A revisão da CAD-1 achou um furo **entre oficinas** (I-1). O caso é comum no balcão:

1. O dono abre duas abas e começa a cadastrar um cliente numa delas.
2. Noutra aba, ele sai — ou a sessão dele cai e o mecânico entra.
3. A aba esquecida **não sabe de nada**: ela não lê o cookie, que é `HttpOnly` por desenho
   (ADR-0021).
4. Ao tocar em Gravar, o navegador manda o cookie **novo**. O rascunho digitado na oficina A é
   gravado na oficina **B**.

A RLS não falha em momento nenhum: o pedido chega com credencial válida da oficina B e é gravado na
oficina B, corretamente. O isolamento do banco não é o que falha — **é a tela que atribui o trabalho
à sessão errada.**

A peça que a CAD-1 já tinha não fecha isto. A geração da sessão muda quando a aba **vê** a própria
sessão cair; na aba esquecida nada cai. Só quem enxerga o cookie sabe que a sessão do navegador
deixou de ser a da aba, e quem enxerga o cookie é um servidor.

## Decisão proposta

**O pedido diz de que sessão a aba acha que é, e a API recusa quando não bate com o cookie.**

A marca é **derivada do token** — usuário, oficina e início da sessão —, devolvida junto com a
leitura da sessão, e reenviada pela página em cabeçalho a cada pedido que grava. Quando a marca do
cabeçalho não corresponde à do cookie que veio junto, a API recusa.

Derivada, não guardada: não há tabela nova, nada para invalidar, nada que expire sozinho.

A marca **não é credencial** e não autoriza nada. Quem autoriza continua sendo o cookie, e o papel
continua saindo do banco a cada pedido (RG-016 `[INVIOLÁVEL]`).

A aba recusada cai no caminho já decidido na CAD-1: a entrada no lugar da tela, com o que foi
digitado **à vista como texto**, para copiar. Para a aba esquecida parar de mostrar lista, ficha e
papel **antes** de alguém tocar nela, ela confere a marca ao voltar o foco e a cada passo do relógio.

## O que a implementação teve de fixar

Quatro pontos que a decisão acima deixava em aberto, fixados na CAD-1 e escritos aqui para não
ficarem só no relatório da tarefa:

1. **"Pedido que grava" é todo método que não é `GET` nem `HEAD`, em rota autenticada**, sem lista de
   exceção. Isso cobre `POST /autenticacao/renovar`, `POST /autenticacao/sair` e
   `POST /clientes/parecidos`, que não gravam dado de oficina. A regra pelo método, e não por lista,
   faz rota nova nascer coberta — e tira da aba esquecida a capacidade de renovar ou de deslogar a
   sessão de quem entrou. A entrada é pública e fica de fora: não há sessão cuja marca conferir.
2. **A abertura da tela inverteu:** era renovar e depois ler; passou a **ler e depois renovar**,
   porque a aba só aprende a marca lendo, e renovar agora a exige.
3. **A recusa é 401, com código próprio `SEG_SESSAO_NAO_CONFERE`**, tanto para cabeçalho ausente
   quanto para marca velha. 401 de propósito: toda tela já trata 401 mostrando a entrada **sem perder
   o digitado**. Com outro número, um caminho que ninguém lembrasse de ensinar mostraria um erro e
   deixaria a aba aberta.
4. **A marca é conferida depois de o token valer e antes de ler o papel.** A aba esquecida recebe a
   recusa da marca, e não um "sem permissão" que a faria reler a sessão. A resolução de papel não foi
   tocada (RG-016 `[INVIOLÁVEL]`).

A marca é **HMAC-SHA256** de usuário, oficina e início da sessão, com o segredo do token. Derivada,
sem tabela, e não revela identificador (RG-010).

## O que esta decisão não cobre

**As leituras não levam a marca.** Se alguém procurar na aba esquecida antes do passo do relógio, ela
mostra por até 15 segundos a lista de quem entrou. **Não grava nada** — o inviolável é sobre gravar.

Estender a marca às leituras dobraria o contrato para fechar um vazamento de vista que a conferência
a cada 15 segundos já fecha sozinha. Fica declarado, não consertado.

## Alternativas consideradas

- **Marca emitida pelo servidor do frontend** (um segundo cookie sorteado por ele, conferido por ele).
  Não mexeria na API. Recusada por **onde a regra moraria**: o ADR-0021 fez do servidor do frontend
  só repasse, de propósito, e isto o tornaria emissor de cookie. Pior: a conferência ficaria num
  lugar que qualquer caminho direto à API contorna.
- **Só aviso entre abas**, com canal entre abas e releitura ao voltar o foco. Sem contrato novo, e
  **não cumpre**: aviso entre abas é melhor esforço, e conferir antes de gravar deixa janela entre a
  conferência e a gravação. Para um item inviolável, janela é janela — o projeto proíbe `IS NULL OR`
  e manda negar por omissão. Entra **por cima** desta decisão, como rapidez, nunca como garantia.
- **Não fechar, e avisar na tela** que abas antigas podem gravar na oficina errada. Recusada: o
  aviso transfere ao balcão um cuidado que o sistema pode ter.

## Consequências

- Todo pedido que grava passa a carregar um cabeçalho. Pedido sem ele, ou com marca velha, é
  recusado — **negar por omissão**, como manda o projeto.
- **A mesma pessoa, saindo e entrando de novo em outra aba, perde o rascunho da aba esquecida.** É
  sessão nova, e a tela não sabe quem entrou. Troca deliberada, igual à já tomada na CAD-1: perde-se
  comodidade para fechar o caminho entre oficinas.
- Mais um contrato na API enquanto o **ADR-0024** ainda é Proposta. É o custo desta escolha, e está
  declarado.

## Afirmada em 23/12/2026

O dono do projeto **confirmou o mecanismo**. Com isso o achado I-1 da revisão da CAD-1A — aba
esquecida gravando o rascunho da oficina A na oficina B — deixa de estar fechado por código de
decisão pendente: **está fechado por decisão aceita**. A CAD-1B apoia-se nele, e as rotas de veículo
exigem a marca como as de cliente.

## O que foi perguntado

Este ADR, o **0024** e o **0025** são a mesma conversa — a sessão — e valem ser vistos juntos:

1. **0024:** a rota que lê a sessão existe, e o campo `idioma` fica ou sai.
2. **0025:** sair limpa o cookie deste navegador e não invalida token já copiado.
3. **0026 (este):** a marca da sessão viaja no pedido, e a API recusa o que não bate.
