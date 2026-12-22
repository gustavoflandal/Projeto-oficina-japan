# SESSÃO-FND-2 — relatório

2026-12-21 · inquilino, usuário, autenticação, RLS com isolamento verificado por teste, e a
primeira tela: i18n, formatação de iene e de data, entrada no sistema. Cobre as tarefas 6, 7 e 8
do plano `docs/planos/2026-12-21-fundacao-fnd1-fnd2.md`. Branch `sessao/fnd-1`.

Modelos: Fable 5.2 nas três tarefas (faixa Alta: RLS, credenciais e a formatação de iene são
regra `[INVIOLÁVEL]`). Desvio registrado: a segunda revisão da tarefa 7, restrita ao diff de
correção, foi feita em Sonnet por escolha de custo; a revisão completa da tarefa 7 foi em Fable.
A tarefa 8 corresponde, no plano de sessões, a um trabalho de faixa Média (i18n e formatação) e
subiu para Alta por causa da `RG-003`.

`[CONFLITO: plano de implementação, Task 8 vs plano-de-sessoes.md, FND-3]` O plano de sessões
reserva a FND-3 para "i18n completo, português 100%, formatação de iene e data em JST". A tarefa 8
entregou a base disso dentro da FND-2. O que sobra para a FND-3 precisa ser redefinido pelo dono
do projeto; este relatório não altera o plano de sessões.

## Matriz

| Requisito | Arquivo | Teste |
| --- | --- | --- |
| RG-001 política estrita, nega por omissão | `migracoes/0002_oficina_e_usuario.sql` | `test/integracao/contrato-de-tabelas.spec.ts`, `isolamento-das-tabelas.spec.ts` |
| RG-001 isolamento entre oficinas e `FORCE` | `migracoes/0002_oficina_e_usuario.sql`, `test/integracao/apoio/banco-migrado.ts` | `test/integracao/isolamento-das-tabelas.spec.ts` |
| RG-001 tabela nova sem RLS é barrada, em qualquer schema | `banco/contrato-de-tabelas.ts` | `test/integracao/contrato-de-tabelas.spec.ts` |
| RG-001 um único uso sem contexto (localizar o login) | `banco/leitura-de-autenticacao.ts`, `migracoes/0002_oficina_e_usuario.sql` | `contrato-de-tabelas.spec.ts`, `isolamento-das-tabelas.spec.ts` |
| RG-001 a subida recusa papel membro de papel privilegiado | `banco/privilegio-do-papel.ts` | `test/integracao/subida-da-api.spec.ts` |
| RG-001 o contexto de oficina sai só do token | `seguranca/guarda-de-acesso.ts`, `seguranca/token.ts`, `seguranca/declaracoes.ts` | `seguranca/token.spec.ts`, `test/integracao/autenticacao.spec.ts` |
| Auditoria só de inclusão, na mesma transação | `migracoes/0002_oficina_e_usuario.sql`, `banco/unidade-de-trabalho.ts` | `isolamento-das-tabelas.spec.ts`, `contexto-de-empresa.spec.ts` |
| RG-002 e RG-003 inteiro de iene no banco | `migracoes/0002_oficina_e_usuario.sql`, `banco/contrato-de-tabelas.ts` | `isolamento-das-tabelas.spec.ts`, `contrato-de-tabelas.spec.ts` |
| RG-002 e RG-003 iene sem centavo na tela; valor não inteiro lança | `frontend: i18n/formato.ts` | `frontend: i18n/formato.spec.ts` |
| RG-004 fuso da oficina fixo em JST | `migracoes/0002_oficina_e_usuario.sql` | `isolamento-das-tabelas.spec.ts` |
| RG-004 data na tela pelo dia de Tóquio, não pelo fuso do aparelho | `frontend: i18n/formato.ts`, `frontend: vitest.config.mts` | `frontend: i18n/formato.spec.ts` |
| RG-008 nenhum texto de interface fixo; chave inexistente lança | `frontend: i18n/textos.ts`, `i18n/dicionario-pt.ts`, `app/not-found.tsx`, `app/global-error.tsx` | `frontend: i18n/textos.spec.ts`, `sem-texto-fixo.spec.ts`, `app/entrar/tela-de-entrada.spec.tsx` |
| RG-008 a API não manda texto, só código | `comum/erro.ts`, `seguranca/autenticacao.controller.ts` | `comum/erro.spec.ts`, `test/integracao/autenticacao.spec.ts` |
| RG-010 nenhum identificador interno no corpo da entrada | `seguranca/autenticacao.service.ts` | `test/integracao/autenticacao.spec.ts` |
| RG-010 nenhum identificador, código de erro ou chave na tela | `frontend: app/entrar/tela-de-entrada.tsx`, `entrada/entrar.ts` | `frontend: app/entrar/tela-de-entrada.spec.tsx`, `entrada/entrar.spec.ts`, `i18n/textos.spec.ts` |
| RG-013 assinatura com três estados | `migracoes/0002_oficina_e_usuario.sql` | `isolamento-das-tabelas.spec.ts` |
| RG-015 credencial nenhuma em registro ou resposta de erro | `comum/mascara.ts`, `comum/registro.ts`, `comum/erro.ts`, `comum/falha-fatal.ts` | `comum/mascara.spec.ts`, `registro.spec.ts`, `erro.spec.ts`, `falha-fatal.spec.ts`, `test/integracao/autenticacao.spec.ts` |
| RG-015 o repasse da entrada não registra senha nem token | `frontend: servidor/repassar-entrada.ts` | `frontend: servidor/repassar-entrada.spec.ts` |
| Entrada não revela se o email existe (mensagem e tempo) — `[LACUNA-015]`, sem ID no DOC-00 | `seguranca/autenticacao.service.ts`, `banco/leitura-de-autenticacao.ts`, `seguranca/cadastro-de-usuario.ts` | `seguranca/autenticacao.service.spec.ts`, `test/integracao/autenticacao.spec.ts` |
| A tela de entrada não revela se o email existe — `[LACUNA-015]` | `frontend: entrada/entrar.ts`, `app/entrar/tela-de-entrada.tsx` | `frontend: entrada/entrar.spec.ts`, `app/entrar/tela-de-entrada.spec.tsx` |
| Idioma por usuário (ADR-0007); português inteiro, japonês sem texto inventado | `frontend: i18n/idioma.ts`, `i18n/textos.ts`, `app/entrar/formulario-de-entrada.tsx` | `frontend: i18n/textos.spec.ts`, `entrada/entrar.spec.ts` |
| Token só na memória da aba (`[LACUNA-018]`) | `frontend: sessao/sessao-em-memoria.ts` | `frontend: sessao/sessao-em-memoria.spec.ts`, `sem-texto-fixo.spec.ts` |
| Configuração ausente derruba a subida do frontend | `frontend: servidor/configuracao.ts`, `instrumentation.ts` | `frontend: servidor/configuracao.spec.ts`, `instrumentation.spec.ts` |
| RG-009 nenhuma impressão pelo navegador | — (nada imprime) | `frontend: sem-texto-fixo.spec.ts` |

Caminhos sem prefixo são relativos a `apps/backend/src` (ou a `apps/backend`, quando começam por
`test` ou `migracoes`). Os marcados com `frontend:` são relativos a `apps/frontend/src`, e a
`apps/frontend` no caso de `vitest.config.mts`.

## Saída real dos comandos

Ambiente sem docker: PostgreSQL 16.15 real em `127.0.0.1:5432`, com
`TESTE_BANCO_URL_ADMIN=postgres://postgres@127.0.0.1:5432/postgres`. O `Dockerfile` e o
`docker-compose.yml` continuam sem execução aqui.

Bateria completa, duas execuções seguidas, sobre o commit da tarefa 8. Da saída foram retiradas
234 linhas de registro de execução da API escritas pelos testes de integração (as que começam por
`[Nest]`, e as pilhas dos dois erros 500 que os testes provocam de propósito). Nada mais foi
cortado.

```
===== execução 1: pnpm build && pnpm lint && pnpm test && pnpm test:integration

> oficina-japan@0.1.0 build /home/claude/oficina
> pnpm -r --workspace-concurrency=1 run build

Scope: 2 of 3 workspace projects

> @oficina/backend@0.1.0 build /home/claude/oficina/apps/backend
> tsc -p tsconfig.build.json


> @oficina/frontend@0.1.0 build /home/claude/oficina/apps/frontend
> next build

   ▲ Next.js 15.5.28

   Creating an optimized production build ...
 ✓ Compiled successfully in 2.5s
   Linting and checking validity of types ...
   Collecting page data ...
   Generating static pages (0/5) ...
   Generating static pages (1/5) 
   Generating static pages (2/5) 
   Generating static pages (3/5) 
 ✓ Generating static pages (5/5)
   Finalizing page optimization ...
   Collecting build traces ...

Route (app)                                 Size  First Load JS
┌ ○ /                                      131 B         103 kB
├ ○ /_not-found                            131 B         103 kB
├ ƒ /api/autenticacao/entrar               131 B         103 kB
└ ○ /entrar                              2.15 kB         105 kB
+ First Load JS shared by all             103 kB
  ├ chunks/372-a3acc2614ebe8471.js       46.5 kB
  ├ chunks/d02de58d-4922b2630c75b8c8.js  54.2 kB
  └ other shared chunks (total)           1.9 kB


○  (Static)   prerendered as static content
ƒ  (Dynamic)  server-rendered on demand


> oficina-japan@0.1.0 lint /home/claude/oficina
> pnpm -r run lint && prettier --check "apps/*/src/**/*.{ts,tsx}" "apps/backend/test/**/*.ts"

Scope: 2 of 3 workspace projects
apps/backend lint$ tsc -p tsconfig.json --noEmit
apps/frontend lint$ tsc --noEmit
apps/frontend lint: Done
apps/backend lint: Done
Checking formatting...
All matched files use Prettier code style!

> oficina-japan@0.1.0 test /home/claude/oficina
> pnpm -r run test

Scope: 2 of 3 workspace projects
apps/backend test$ vitest run
apps/frontend test$ vitest run
apps/backend test:  RUN  v4.1.12 /home/claude/oficina/apps/backend
apps/frontend test:  RUN  v4.1.12 /home/claude/oficina/apps/frontend
apps/frontend test:  Test Files  9 passed (9)
apps/frontend test:       Tests  136 passed (136)
apps/frontend test:    Start at  22:50:52
apps/frontend test:    Duration  2.63s (transform 394ms, setup 0ms, import 1.00s, tests 188ms, environment 1ms)
apps/frontend test: Done
apps/backend test:  Test Files  13 passed (13)
apps/backend test:       Tests  102 passed (102)
apps/backend test:    Start at  22:50:52
apps/backend test:    Duration  4.89s (transform 376ms, setup 0ms, import 1.31s, tests 2.00s, environment 1ms)
apps/backend test: Done

> oficina-japan@0.1.0 test:integration /home/claude/oficina
> pnpm --filter @oficina/backend run test:integration


> @oficina/backend@0.1.0 test:integration /home/claude/oficina/apps/backend
> vitest run --config vitest.config.integration.mts


 RUN  v4.1.12 /home/claude/oficina/apps/backend

MEDICAO amostras por caso: 25
MEDICAO email inexistente:        mediana 129.71 ms · média 129.77 ms · desvio 4.96 ms · p10 123.19 ms · p90 136.00 ms
MEDICAO email existente, s. errada: mediana 132.03 ms · média 131.79 ms · desvio 5.17 ms · p10 125.25 ms · p90 138.11 ms
MEDICAO diferença das medianas (inexistente - existente): -2.32 ms
MEDICAO diferença das médias: -2.02 ms (erro padrão 1.43 ms)
MEDICAO conferência argon2 sozinha: mediana 124.23 ms

 Test Files  7 passed (7)
      Tests  261 passed (261)
   Start at  22:50:58
   Duration  18.58s (transform 400ms, setup 0ms, import 1.54s, tests 16.28s, environment 1ms)

código de saída: 0
===== execução 2: pnpm build && pnpm lint && pnpm test && pnpm test:integration

> oficina-japan@0.1.0 build /home/claude/oficina
> pnpm -r --workspace-concurrency=1 run build

Scope: 2 of 3 workspace projects

> @oficina/backend@0.1.0 build /home/claude/oficina/apps/backend
> tsc -p tsconfig.build.json


> @oficina/frontend@0.1.0 build /home/claude/oficina/apps/frontend
> next build

   ▲ Next.js 15.5.28

   Creating an optimized production build ...
 ✓ Compiled successfully in 1738ms
   Linting and checking validity of types ...
   Collecting page data ...
   Generating static pages (0/5) ...
   Generating static pages (1/5) 
   Generating static pages (2/5) 
   Generating static pages (3/5) 
 ✓ Generating static pages (5/5)
   Finalizing page optimization ...
   Collecting build traces ...

Route (app)                                 Size  First Load JS
┌ ○ /                                      131 B         103 kB
├ ○ /_not-found                            131 B         103 kB
├ ƒ /api/autenticacao/entrar               131 B         103 kB
└ ○ /entrar                              2.15 kB         105 kB
+ First Load JS shared by all             103 kB
  ├ chunks/372-a3acc2614ebe8471.js       46.5 kB
  ├ chunks/d02de58d-4922b2630c75b8c8.js  54.2 kB
  └ other shared chunks (total)           1.9 kB


○  (Static)   prerendered as static content
ƒ  (Dynamic)  server-rendered on demand


> oficina-japan@0.1.0 lint /home/claude/oficina
> pnpm -r run lint && prettier --check "apps/*/src/**/*.{ts,tsx}" "apps/backend/test/**/*.ts"

Scope: 2 of 3 workspace projects
apps/backend lint$ tsc -p tsconfig.json --noEmit
apps/frontend lint$ tsc --noEmit
apps/frontend lint: Done
apps/backend lint: Done
Checking formatting...
All matched files use Prettier code style!

> oficina-japan@0.1.0 test /home/claude/oficina
> pnpm -r run test

Scope: 2 of 3 workspace projects
apps/backend test$ vitest run
apps/frontend test$ vitest run
apps/frontend test:  RUN  v4.1.12 /home/claude/oficina/apps/frontend
apps/backend test:  RUN  v4.1.12 /home/claude/oficina/apps/backend
apps/frontend test:  Test Files  9 passed (9)
apps/frontend test:       Tests  136 passed (136)
apps/frontend test:    Start at  22:51:57
apps/frontend test:    Duration  2.89s (transform 411ms, setup 0ms, import 1.12s, tests 215ms, environment 1ms)
apps/frontend test: Done
apps/backend test:  Test Files  13 passed (13)
apps/backend test:       Tests  102 passed (102)
apps/backend test:    Start at  22:51:57
apps/backend test:    Duration  5.34s (transform 399ms, setup 0ms, import 1.52s, tests 1.96s, environment 1ms)
apps/backend test: Done

> oficina-japan@0.1.0 test:integration /home/claude/oficina
> pnpm --filter @oficina/backend run test:integration


> @oficina/backend@0.1.0 test:integration /home/claude/oficina/apps/backend
> vitest run --config vitest.config.integration.mts


 RUN  v4.1.12 /home/claude/oficina/apps/backend

MEDICAO amostras por caso: 25
MEDICAO email inexistente:        mediana 136.49 ms · média 136.74 ms · desvio 5.82 ms · p10 128.98 ms · p90 142.12 ms
MEDICAO email existente, s. errada: mediana 136.48 ms · média 136.54 ms · desvio 7.11 ms · p10 127.03 ms · p90 145.80 ms
MEDICAO diferença das medianas (inexistente - existente): 0.01 ms
MEDICAO diferença das médias: 0.20 ms (erro padrão 1.84 ms)
MEDICAO conferência argon2 sozinha: mediana 124.25 ms

 Test Files  7 passed (7)
      Tests  261 passed (261)
   Start at  22:52:04
   Duration  19.48s (transform 431ms, setup 0ms, import 1.68s, tests 16.96s, environment 1ms)

código de saída: 0
```

A subida do frontend sem o endereço da API, e com um endereço inválido:

```
$ OFICINA_API_URL='' PORT=3101 node server.js
   ▲ Next.js 15.5.28
   - Local:        http://127.0.0.1:3101
   - Network:      http://127.0.0.1:3101

 ✓ Starting...
O frontend não sobe. Configuração inválida: OFICINA_API_URL ausente
código de saída: 1
$ OFICINA_API_URL='api:3100' PORT=3101 node server.js
   ▲ Next.js 15.5.28
   - Local:        http://127.0.0.1:3101
   - Network:      http://127.0.0.1:3101

 ✓ Starting...
O frontend não sobe. Configuração inválida: OFICINA_API_URL precisa ser só a origem da API, como http://127.0.0.1:3100
código de saída: 1
```

Ensaio de ponta a ponta, feito à mão: banco descartável com as migrações reais e dois usuários
semeados, API real (`node dist/main.js`, como `oficina_app`), frontend compilado
(`node .next/standalone/apps/frontend/server.js`). O token e a correlação foram trocados por
marcadores antes de colar. O banco e os processos foram removidos ao fim.

```
$ curl -si http://127.0.0.1:3101/   (a raiz leva à entrada; cabeçalhos de proteção)
HTTP/1.1 307 Temporary Redirect
X-Frame-Options: DENY
Content-Security-Policy: frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
location: /entrar

$ POST /api/autenticacao/entrar — email inexistente
HTTP 401
{"codigo":"SEG_CREDENCIAIS_INVALIDAS","correlacao":"<varia>"}
$ POST /api/autenticacao/entrar — email existente, senha errada
HTTP 401
{"codigo":"SEG_CREDENCIAIS_INVALIDAS","correlacao":"<varia>"}
$ diff das duas respostas, sem a correlação
idênticas
$ POST — credenciais certas (dono, idioma herdado da oficina)
HTTP 200
{"tokenDeAcesso":"<omitido>","expiraEmSegundos":900,"idioma":"pt-BR"}
$ POST — credenciais certas (mecânico, idioma ja)
{"tokenDeAcesso":"<omitido>","expiraEmSegundos":900,"idioma":"ja"}
$ POST — corpo malformado
{"codigo":"API_DADO_INVALIDO","correlacao":"<varia>"}
HTTP 400
$ POST — corpo de 5000 bytes
HTTP 400
$ GET /api/autenticacao/entrar
HTTP 405
$ GET /nao-existe (texto visível)
 Gestão da oficina Página não encontrada. Ir para a entrada 
HTTP 404
$ grep -c da senha e do token nos registros da API e do frontend
fumaca/api.log:0
fumaca/front.log:0
```

A mesma tela num Chrome sem interface, com largura de celular (390 px), dirigido pelo protocolo
de depuração. Cada linha é o texto visível na tela depois da ação:

```
1. tela parada: Entrar Email Senha Entrar
   lang da página: pt-BR
   título da aba: Gestão da oficina
2. enviar vazio: Entrar Email Senha Informe o email e a senha. Entrar
3. email inexistente: Entrar Email Senha Email ou senha incorretos. Entrar
   campo de senha depois da recusa: ""
4. email existente, senha errada: Entrar Email Senha Email ou senha incorretos. Entrar
   texto visível igual ao do caso 3: true
   marcação igual à do caso 3 (sem o valor digitado): true
5. credenciais certas: Entrar Você entrou.
   campos e botões na tela: 0
   localStorage: 0
   sessionStorage: 0
   document.cookie: ""
   cookies do navegador (inclusive HttpOnly): 0
   marcação contém "eyJ" (começo de token): false
   marcação contém a senha: false
6. depois de recarregar: Entrar Email Senha Entrar
7. endereço que não existe: Página não encontrada. Ir para a entrada
```

## Lacunas abertas

Abertas nesta sessão, todas em `docs/02-estrategia/lacunas-em-aberto.md`:

- `LACUNA-014` entrada sem limite de tentativas nem proteção contra negação de serviço.
  **Bloqueia produção.** Observação da tarefa 8: o navegador agora chega à API pelo servidor do
  frontend, então a API enxerga o endereço do frontend, não o do cliente. O limite por origem terá
  de receber o endereço do cliente por um cabeçalho em que a API confie.
- `LACUNA-015` o DOC-00 não tem ID de requisito para autenticação; erros e auditoria citam
  `RG-001` de forma provisória.
- `LACUNA-016` convite de usuário confirmado por email.
- `LACUNA-017` renovação e revogação do token de acesso. Bloqueia a primeira tela depois da
  entrada.
- `LACUNA-018` onde a sessão do navegador mora. Hoje o token fica só na memória da aba.
- `LACUNA-001` ganhou a parte de retenção e eliminação sob a APPI, que bloqueia o primeiro dado
  real.

Seguem abertas e tocam esta entrega: `LACUNA-010` (nome e identidade visual: o título da aba e as
cores são provisórios) e `LACUNA-012` (permissão dono × mecânico).

## Débitos

Da tarefa 6:

- `[DEBITO: o webhook de cobrança precisa achar a assinatura sem contexto de oficina; é um segundo
  uso global a declarar + ASS-1]`
- `[DEBITO: fluxo de criação da oficina, que escolhe o id e abre a transação com ele + sessão de
  cadastro ou assinatura]`
- `[DEBITO: chave composta (empresa_id, autor_id) de plataforma.auditoria para plataforma.usuario +
  revisão final da FND-2]`
- `[DEBITO: a verificação de privilégio não cobre o dono das tabelas nem membro dele + revisão
  ampla da fundação]`

Da tarefa 7:

- `[DEBITO: LACUNA-014, LACUNA-016 e LACUNA-017 + sessão de endurecimento da autenticação, a criar
  no plano de sessões, antes da ASS-1]` A sessão ainda não existe no plano: criá-la é decisão do
  dono.
- `[DEBITO: campos-proibidos e verificacao-de-rotas do chassi não copiados + sessão de
  endurecimento]`
- `[DEBITO: InfraModule é global e exporta o pool; falta teste de contrato que impeça módulo novo
  de usar o pool direto + revisão ampla da fundação]`
- `[DEBITO: a derrubada do banco de teste acusa conexão que sobra, mas a janela do erro 57P01 não
  está fechada por construção + revisão ampla da fundação]`

Da tarefa 8:

- `[DEBITO: depois de entrar, a tela só confirma; falta levar à tela Início + CAD-1, ou a primeira
  sessão que entregar tela]`
- `[DEBITO: o frontend não tem alvo no Dockerfile nem serviço no docker-compose.yml + validação
  pelo dono, junto com o compose da FND-1 que também nunca rodou]`
- `[DEBITO: política de conteúdo para script (Content-Security-Policy com nonce); hoje só se proíbe
  embutir a página + junto da LACUNA-018]`
- `[DEBITO: dicionário japonês e escolha de idioma antes da entrada + fase seguinte, ADR-0007]`
- `[DEBITO: formatar data sem hora (vencimento do shaken) e ler valor em iene digitado + SHA-1 e
  CAT-1, quando a primeira tela precisar]`
- `[DEBITO: o ensaio da tela no navegador foi manual; não há teste automático de ponta a ponta +
  CAD-1]`
- `[DEBITO: PWA instalável, previsto no design aprovado, não foi feito + sessão a definir]`
- Pull request para a `main` ainda por abrir; o merge é do dono do projeto.

## Decisões tomadas

Escolhas de implementação, sem ADR. **Nenhuma foi afirmada pelo dono do projeto**; todas valem
como `[PREMISSA]` até confirmação.

Tarefas 6 e 7 (decididas no nível do controlador): uso global em dois passos, com tabela-índice de
login; email único no sistema inteiro; `taxa_hora_iene` anulável; três modos de arredondamento do
imposto (`TRUNCAR`, `ARREDONDAR`, `PARA_CIMA`); `plataforma.assinatura` no schema `plataforma`; a
entrada não grava auditoria enquanto a `LACUNA-001` estiver aberta; token de 15 minutos; o
conteúdo legível do token (`emp` e `sub`) não fere a `RG-010`, que trata do que a interface exibe.

Tarefa 8:

- **Token só na memória da aba.** Não vai para `localStorage`, `sessionStorage` nem cookie. Motivo:
  balcão e celular compartilhado, com token que não pode ser revogado. Custo: recarregar a página
  pede nova entrada. Fica exposto a script injetado enquanto a aba está aberta. Detalhe na
  `LACUNA-018`.
- **O navegador fala só com o frontend**, que repassa a entrada à API (`OFICINA_API_URL`, lida na
  subida, sem valor padrão). A API não tem regra de origem cruzada, e o compose do chassi entrega o endereço da API ao frontend do mesmo jeito.
  O repasse cobre só `POST /autenticacao/entrar`.
- **Recusa por formato (400) aparece como a mesma recusa de credenciais (401).** A tela tem um
  estado só para "não entrou por causa do que foi digitado".
- **Usuário com idioma japonês vê a tela inteira em português** até o dicionário japonês existir.
  Número e data já saem no formato do idioma dele. Nenhum texto japonês foi escrito.
- **Formato de data em japonês: `2027/04/01`.** Em português: `01/04/2027`.
- **Valor negativo: `-¥1.200`**, com o sinal antes do símbolo.
- **`Idioma` na interface é `pt` ou `ja`; a API fala `pt-BR` e `ja`.** A conversão fica em
  `i18n/idioma.ts`.
- **Título da aba "Gestão da oficina", cores do chassi e fonte do aparelho**, enquanto a
  `LACUNA-010` estiver aberta.
- **Páginas de "não encontrada" e de falha não tratada próprias**, de uma frase, porque as do
  Next vêm com texto fixo em inglês (`RG-008`). Não são telas de navegação.
- **Arquivo de configuração do Vitest em `.mts`** e frontend na porta 3101.
