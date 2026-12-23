# SESSÃO-CAD-1A — relatório

2026-12-22 · o cliente de ponta a ponta: forma normalizada de texto, papéis dono e mecânico, sessão
em cookie, tabelas de cliente e veículo sob a RLS, API do cliente e as telas do balcão. Cobre as
tarefas 1 a 7 do plano `docs/planos/2026-12-22-cadastros-cad1.md`. Branch `sessao/cad-1`. O veículo
(tarefas 8 e 9) é a CAD-1B e não foi feito: a tabela existe, API e telas de veículo não.

**O que ainda falta para esta metade fechar:** o dono decidir os ADR-0024, 0025 e 0026, e o pull
request para a `main`, que ainda não foi aberto nenhuma vez. Há código rodando sobre os três ADRs, e **o furo entre
oficinas (I-1) está fechado pelo código de um deles, o 0026. Se o 0026 for recusado, o I-1
reabre.**

## As sete tarefas

| Tarefa | O que entregou | Último commit de código |
| --- | --- | --- |
| 1 | Forma normalizada de texto, telefone e placa; heurística de placa japonesa | `ed9c2bf` |
| 2 | Migração 0003: papel do usuário (dono e mecânico) | `ec73665` (o último é só de teste) |
| 3 | Guarda lendo o papel no banco; toda rota declara o acesso (RG-016) | `8a9d95a` |
| 4 | Sessão em cookie `HttpOnly`, renovação, conferência de origem, teto de 12 horas | `e71534e` |
| 5 | Migração 0004: cliente e veículo sob a RG-001 | `d80d495` |
| 6 | API do cliente; migração 0005 (piso do telefone); depois, a saída da leitura em kana e a migração 0006 (ADR-0022) | `a381379` |
| 7 | Telas do cliente, sair, marca da sessão | `c7f77d9` |

Depois de `c7f77d9` vêm o `292c974`, que acrescenta `TESTE_BANCO_URL_ADMIN` ao `.env.exemplo`, e o
`1566ddc`, que só atualiza o arquivo de lacunas.

## Modelos (ADR-0017)

As tarefas foram feitas por subagentes.

- **Tarefa 1:** implementação em Sonnet 5.6; revisão em Fable 5.2.
- **Tarefas 2 a 6:** implementação e revisão em Fable 5.2.
- **Tarefa 7:** sete rodadas, todas em Fable 5.2. O conserto do I-1 (rodada 6, por um implementador
  diferente do das rodadas 1 a 5), a revisão e a rerrevisão também em Fable 5.2, por mexerem em
  caminho de autenticação e em regra `[INVIOLÁVEL]`.

**Desvio do ADR-0017, por falha do controlador e não dos implementadores.** A tabela manda a faixa
Alta para regra `[INVIOLÁVEL]`, e o controlador despachou em Sonnet: a implementação da tarefa 1
(a normalização de placa sustenta a `RN-03-003`), a rerrevisão das tarefas 1 e 4, a terceira
rerrevisão da tarefa 2 e a verificação final da tarefa 3. Isso contraria a tabela. Depois, pelo
mesmo critério, o conserto do I-1 e as duas revisões da tarefa 7 foram no Fable 5.2.

Na última rodada da tarefa 5 o controlador também dispensou a re-revisão (o que entrou foi um
caractere numa lista e um teste que a confere).

## Decisões

**Aceitas pelo dono do projeto:** ADR-0019 (placa livre com aviso), 0020 (dono e mecânico), 0021
(sessão em cookie), 0022 (o japonês sai do cadastro e da interface), 0023 (balcão primeiro).

O **ADR-0021 está como "Aceita (leitura a confirmar)"**: o dono aprovou o plano que descreve o
cookie, mas não houve afirmação separada sobre quem o emite.

**Em Proposta, esperando o dono.** Os três são a mesma conversa e vale decidir juntos:

| ADR | O que o código já faz | O que perguntar |
| --- | --- | --- |
| 0024 | `GET /autenticacao/sessao` conta à tela o idioma, o papel, o prazo e a marca | A rota fica? O campo `idioma` fica ou sai? Ele sai junto com a linha que lê `ja` como português, ou quem tem `ja` gravado fica trancado para fora |
| 0025 | `POST /autenticacao/sair` apaga o cookie deste navegador | O limite é aceitável? Sair **não** invalida um token já copiado |
| 0026 | Todo pedido autenticado que não é `GET` nem `HEAD` leva a marca da sessão, e a API recusa o que não bate | Aceitar ou não. **Recusar reabre o I-1** |

**Escolhas sem ADR, que o dono não afirmou.** Valem como `[PREMISSA]`:

- **`RG-016` `[INVIOLÁVEL]` entrou no DOC-00** (toda rota declara o acesso; papel lido do banco a
  cada pedido; falha é falha, não recusa). A redação é do controlador.
- **Regras do DOC-02 escritas ou mudadas durante a sessão** pelo controlador, entre elas a
  `RN-02-012` (teto de 200), a `RN-02-013` (só o dono inclui arquivados) e a `RN-02-014` (a ficha
  arquivada abre para qualquer papel).
- Sessão com teto de 12 horas; `Authorization: Bearer` deixou de autenticar.
- O parâmetro de papel é o **mínimo**: o dono satisfaz qualquer exigência.
- Tetos de campo: nome 200, telefone 50, observação 2000.
- A barra lateral só mostra módulo que existe (hoje, Clientes). No celular ela vira faixa no alto,
  e não o menu inferior do `telas-e-navegacao.md` (conflito registrado no ADR-0025).
- Foi tirado o botão "Entrar de novo agora" do aviso de teto: entrar de novo é sessão nova e
  apagaria o que o aviso manda gravar.
- A mesma pessoa que sai e entra de novo perde o formulário pela metade. Na aba esquecida, tocar em
  Sair também o descarta; este segundo ponto não está em ADR nenhum (N-3).
- A auditoria do cliente diz que campos mudaram, nunca o conteúdo (LACUNA-001).
- A recusa pela marca cita `RG-001` no registro de execução, por falta de ID próprio.

## O que foi achado e consertado

Em ordem de gravidade.

### 1. Trabalho de uma oficina gravado na outra (I-1)

No balcão: alguém começa a cadastrar um cliente numa aba, logado na oficina A. Em outra aba do
mesmo navegador a pessoa sai e alguém da oficina B entra. A primeira aba não sabe de nada. Ao tocar
em Gravar, o navegador manda a sessão nova, e o cliente digitado na oficina A é gravado na B.

**A RLS não falhou em momento nenhum.** O pedido chegava com credencial válida da B e era gravado
na B. O que falhava era a tela, que atribuía o trabalho à sessão errada.

Conserto (`78ba774`): o pedido diz de que sessão a aba acha que é, e a API recusa quando não bate
com o cookie. A aba recusada volta à entrada com o texto digitado à vista, para copiar. Provado por
integração que confere os dados por fora da RLS, e por ensaio no Chrome com duas abas. **Sobra:** as
leituras não levam a marca, e a aba esquecida pode mostrar a lista de quem entrou por até 15
segundos se alguém procurar nela. Não grava.

### 2. Sessão e acesso

- A renovação criada na tarefa 4 fazia um token roubado valer enquanto o usuário existisse. O
  próprio implementador apontou; entrou o teto de 12 horas.
- Rota com duas declarações respondia sem token (`@Publica` sobre `@Autenticada('dono')`), e duas
  outras formas de montar a declaração faziam o mesmo. Hoje a declaração só vale para a função em
  que nasceu.
- Em oficina sem usuário, um papel inválido era aceito calado e virava dono. Dois primeiros
  cadastros simultâneos viravam dois donos.
- Cookie com um espaço invisível no nome era aceito como sessão.

### 3. Guardas do banco que garantiam menos do que diziam

- A conferência de privilégios não via concessão por coluna nem em sequência.
- O remédio que a arquitetura indicava para criar chave estrangeira em tabela povoada produzia
  restrição **dada por validada com linha que a violava** (LACUNA-021).
- O teste de migração sobre banco povoado rodava como superusuário, que ignora a RLS.

### 4. Dados e telas

- Mesma placa ou mesmo nome com grafias diferentes (traços, `ヶ`/`ケ`, caractere invisível)
  entravam como coisas diferentes.
- Arquivar não tinha volta: não havia como achar quem desarquivar.
- A tela não tinha botão de sair, num balcão de máquina compartilhada.
- Lista antiga voltava à tela depois de gravar; lista que falhava deixava um cartão vazio.

### Relatos de implementadores contra o próprio trabalho

Ficam registrados porque mostram a verificação funcionando.

- Na rodada 6, dois defeitos plantados **passaram verdes na primeira tentativa**: os testes não
  exercitavam a guarda. O implementador reescreveu e replantou.
- Uma asserção da rodada 4 **não media nada** ("o pedido saiu sem cabeçalho `Cookie`", lido por um
  método que respondia "nenhum" para qualquer pedido). Quem achou e corrigiu foi o implementador da
  rodada 6; o da rodada 4, que a escreveu, reconheceu na rodada 7 que tinha relatado uma conferência
  que o teste não fazia.
- Na rodada 5, o roteiro de mutação **deixou um arquivo alterado**. A bateria acusou, o
  implementador restaurou, conferiu por `diff` e contou.

## Matriz

### Regras do DOC-02

Caminhos do backend relativos a `apps/backend/`; os do frontend (`frontend:`), a
`apps/frontend/src/`. Um nome sem pasta está na mesma pasta do anterior na célula, se for código, e
em `test/integracao/`, se for teste.

| Regra | O que diz | Cumprida por | Afirmada por |
| --- | --- | --- | --- |
| RN-02-001 `[INVIOLÁVEL]` | Cliente é de uma oficina; consulta sem contexto falha | `migracoes/0004_cliente_e_veiculo.sql`, `src/cadastro/cliente.repositorio.ts`, `cliente.controller.ts` | `cliente.spec.ts`, `isolamento-das-tabelas.spec.ts`, `contrato-de-tabelas.spec.ts` |
| RN-02-002 | Nome obrigatório, nunca só espaço ou separador | `src/cadastro/cliente.service.ts`, `migracoes/0004_cliente_e_veiculo.sql` | `cliente.spec.ts`, `isolamento-das-tabelas.spec.ts` |
| RN-02-003 | **Removida.** Era a leitura em kana; saiu pelo ADR-0022 e o ID não foi reaproveitado | `migracoes/0006_cliente_sem_leitura.sql` (retira as colunas) | `cliente.spec.ts` ("O campo de leitura não existe mais") |
| RN-02-004 | Busca por nome casa trecho, pela forma normalizada | `src/comum/forma-normalizada.ts`, `src/cadastro/cliente.repositorio.ts` | `cliente.spec.ts`, `src/comum/forma-normalizada.spec.ts` |
| RN-02-004a | Termo que vira vazio é busca ausente | `src/cadastro/cliente.service.ts`, `cliente.repositorio.ts` | `cliente.spec.ts` |
| RN-02-005 | Ordem binária pela forma normalizada do nome | `src/cadastro/cliente.repositorio.ts`, `migracoes/0004_cliente_e_veiculo.sql` | `cliente.spec.ts`, `isolamento-das-tabelas.spec.ts` |
| RN-02-006 | Telefone comparado sem separador nem parênteses; só separador é recusado | `src/comum/forma-normalizada.ts`, `src/cadastro/cliente.service.ts`, `migracoes/0005_piso_do_telefone.sql` | `cliente.spec.ts`, `src/comum/forma-normalizada.spec.ts`, `isolamento-das-tabelas.spec.ts` |
| RN-02-007 `[INVIOLÁVEL]` | Apagar cliente não existe | `src/cadastro/cliente.controller.ts` (sem rota), `migracoes/0004_cliente_e_veiculo.sql` (sem `delete`) | `cliente.spec.ts`; frontend: `app/api/rotas.spec.ts`, `clientes/clientes.spec.ts`, `servidor/repassar-dados.spec.ts`, `app/clientes/ficha-do-cliente.spec.tsx` |
| RN-02-008 `[INVIOLÁVEL]` | Arquivado sai da busca e da lista e continua ligado aos veículos | `src/cadastro/cliente.repositorio.ts` | `cliente.spec.ts` |
| RN-02-009 `[INVIOLÁVEL]` | Só o dono arquiva e desarquiva | `src/cadastro/cliente.controller.ts`, `src/seguranca/guarda-de-acesso.ts`; frontend: `app/clientes/ficha-do-cliente.tsx` | `cliente.spec.ts`; frontend: `app/clientes/ficha-do-cliente.spec.tsx` |
| RN-02-010 | Mecânico cadastra e edita | `src/cadastro/cliente.controller.ts`, `cliente.service.ts` | `cliente.spec.ts`; frontend: `app/clientes/ficha-do-cliente.spec.tsx` |
| RN-02-011 | Aviso de possível duplicata, sem bloquear | `src/cadastro/cliente.repositorio.ts`, `cliente.controller.ts`; frontend: `app/clientes/formulario-de-cliente.tsx` | `cliente.spec.ts`; frontend: `app/clientes/formulario-de-cliente.spec.tsx` |
| RN-02-012 | Lista com teto de 200, avisando o corte | `src/cadastro/cliente.service.ts`; frontend: `app/clientes/lista-de-clientes.tsx` | `cliente.spec.ts`; frontend: `app/clientes/lista-de-clientes.spec.tsx` |
| RN-02-013 `[INVIOLÁVEL]` | Só o dono inclui arquivados na busca e na lista | `src/cadastro/cliente.service.ts`; frontend: `clientes/estado-do-painel.ts`, `app/clientes/lista-de-clientes.tsx` | `cliente.spec.ts`; frontend: `clientes/estado-do-painel.spec.ts`, `app/clientes/lista-de-clientes.spec.tsx` |
| RN-02-014 | Pelo identificador, a ficha arquivada abre e é editada por qualquer papel | `src/cadastro/cliente.service.ts`; frontend: `app/clientes/ficha-do-cliente.tsx` | `cliente.spec.ts`; frontend: `app/clientes/ficha-do-cliente.spec.tsx` |

São 14 regras vigentes, todas com teste, e uma removida. Um limite: o cenário da `RN-02-014` fala em
chegar à ficha **pelo veículo**; como não há tela de veículo, o teste abre pelo identificador.

### O que a sessão entregou fora do DOC-02

| Requisito | Arquivo | Teste |
| --- | --- | --- |
| RG-016 declaração de acesso e papel lido do banco | `src/seguranca/declaracoes.ts`, `guarda-de-acesso.ts` | `src/seguranca/declaracoes.spec.ts`, `guarda-de-acesso.spec.ts` |
| ADR-0021 sessão em cookie | `src/seguranca/cookie-de-sessao.ts`, `token.ts`, `autenticacao.controller.ts` | `src/seguranca/cookie-de-sessao.spec.ts`, `src/seguranca/token.spec.ts`, `autenticacao.spec.ts` |
| ADR-0026 (Proposta) marca da sessão | `src/seguranca/marca-de-sessao.ts`, `guarda-de-acesso.ts`; frontend: `clientes/controle-do-painel.ts` | `src/seguranca/marca-de-sessao.spec.ts`, `marca-de-sessao.spec.ts`; frontend: `clientes/controle-do-painel.spec.ts` |
| RG-001 nas tabelas novas | `migracoes/0004_cliente_e_veiculo.sql` | `isolamento-das-tabelas.spec.ts`, `contrato-de-tabelas.spec.ts`, `migracoes.spec.ts` |
| RN-03-003 placa única pela forma normalizada (só no banco; API na CAD-1B) | `migracoes/0004_cliente_e_veiculo.sql`, `src/comum/forma-normalizada.ts` | `isolamento-das-tabelas.spec.ts`, `src/comum/forma-normalizada.spec.ts` |

## Saída real dos comandos

Medida pelo controlador sobre o commit `292c974` e colada na íntegra. O que veio depois dele até
este relatório (`1566ddc`) é só documento. Do `pnpm build`, o arquivo guarda o código de saída e as
duas últimas linhas.

`pronto-01-lint-build.txt`

```
# Definição de pronto — saída real, medida pelo controlador

Commit:  292c9747c25e91b5b1b34ed8f5f22cffb7c0e56d
Branch:  sessao/cad-1
Data:    2026-12-23T02:55:21Z (UTC)
Node:    v22.23.5   pnpm: 9.0.0
Postgres: PostgreSQL 16.15 (Ubuntu 16.15-0ubuntu0.
TESTE_BANCO_URL_ADMIN=postgres://postgres@127.0.0.1:5432/postgres

## $ pnpm lint   (na raiz: tsc nos dois pacotes + prettier --check)
Scope: 2 of 3 workspace projects
apps/backend lint$ tsc -p tsconfig.json --noEmit
apps/frontend lint$ tsc --noEmit
apps/frontend lint: Done
apps/backend lint: Done
Checking formatting...
All matched files use Prettier code style!
exit=0

## $ pnpm build
exit=0

○  (Static)   prerendered as static content
ƒ  (Dynamic)  server-rendered on demand
```

`pronto-02-bateria.txt`

```
# Bateria — duas execuções seguidas, no commit 292c974

## EXECUÇÃO 1

### $ pnpm test
exit=0
apps/frontend test:  Test Files  26 passed (26)
apps/frontend test:       Tests  1283 passed (1283)
apps/frontend test:    Duration  8.89s (transform 856ms, setup 0ms, import 2.25s, tests 2.40s, environment 3ms)
apps/backend test:  Test Files  21 passed (21)
apps/backend test:       Tests  520 passed (520)
apps/backend test:    Duration  11.26s (transform 777ms, setup 0ms, import 3.59s, tests 4.43s, environment 2ms)
pulados: 0

### $ pnpm test:integration
exit=0
 Test Files  11 passed (11)
      Tests  1077 passed (1077)
   Duration  60.77s (transform 972ms, setup 0ms, import 4.15s, tests 55.25s, environment 1ms)
pulados: 0

## EXECUÇÃO 2

### $ pnpm test
exit=0
apps/frontend test:  Test Files  26 passed (26)
apps/frontend test:       Tests  1283 passed (1283)
apps/frontend test:    Duration  8.39s (transform 941ms, setup 0ms, import 2.08s, tests 2.37s, environment 2ms)
apps/backend test:  Test Files  21 passed (21)
apps/backend test:       Tests  520 passed (520)
apps/backend test:    Duration  10.02s (transform 720ms, setup 0ms, import 2.87s, tests 4.32s, environment 2ms)
pulados: 0

### $ pnpm test:integration
exit=0
 Test Files  11 passed (11)
      Tests  1077 passed (1077)
   Duration  57.83s (transform 727ms, setup 0ms, import 3.50s, tests 52.97s, environment 1ms)
pulados: 0
```

### Achado da verificação: `TESTE_BANCO_URL_ADMIN`

Na primeira execução do controlador a integração **falhou nos quatro primeiros arquivos** porque a
variável faltava. Ela estava em prosa no `CLAUDE.md` (linha 71) e no DOC-00 (linha 89), e não no
`.env.exemplo`, que é de onde a pessoa copia. Corrigido em `292c974`.

**Nesse ponto o produto está certo:** sem a variável os testes falham alto em vez de pular calados.
É a proibição 3 funcionando. Se tivessem pulado, o controlador teria visto verde sobre nada.

Os ensaios no Chrome (balcão 64 de 64, sair 30 de 30, sobre `c7f77d9`; duas abas 51 de 51, sobre
`78ba774`) foram relatados pelos implementadores, são manuais e **não fazem parte da bateria**.

## Lacunas

Conferidas em `docs/02-estrategia/lacunas-em-aberto.md`.

**Abertas nesta sessão:**

- `LACUNA-019` se o telefone basta como contato, ou se o aviso de shaken precisa de outro canal.
- `LACUNA-020` política de conteúdo para script (`Content-Security-Policy`). Importa antes de dado
  real: o cookie `HttpOnly` protege o token, não o que um script faça com a sessão aberta.
- `LACUNA-021` chave estrangeira em tabela povoada com `FORCE`. Atinge o débito da chave composta
  da auditoria (`0002`, linha 145).
- `LACUNA-022` o nome do cliente vai em `?busca=` entre o servidor do frontend e a API, e pode
  parar em registro de acesso. Decidir junto com a LACUNA-001.

**Fechadas:** `LACUNA-012` (ADR-0020); `LACUNA-018` (ADR-0021), **só quanto a onde a sessão mora**;
`LACUNA-011` já não existe como pergunta, porque o campo de leitura saiu (ADR-0022).

**Estreitadas:** `LACUNA-015` (a `RG-016` cobre o acesso por rota; entrada e cadastro de usuário
continuam sem requisito, e a auditoria do cadastro segue gravando `RG-001` provisório);
`LACUNA-017` (a renovação saiu dela, porque existe desde o ADR-0021; **a revogação continua
aberta**, porque não há registro de sessão no servidor: sair apaga o cookie e não invalida token
já copiado).

**Continuam e pesam:** `LACUNA-001` (APPI) **bloqueia o primeiro dado real** deste cadastro.
`LACUNA-014` (entrada sem limite de tentativas) **bloqueia produção**.

O arquivo foi posto em dia em `1566ddc` (linhas da 017 e da 018). O detalhe da 018 mantém o texto
como foi apurado, agora com um aviso de que está desatualizado.

## Débitos

- Revogação de token: sair e o teto não invalidam token copiado (sessão de endurecimento, que ainda
  não está no plano de sessões; criá-la é decisão do dono).
- Cookie sem o prefixo `__Host-`.
- A ficha mostra quantos veículos o cliente tem, sem a lista nem o cadastro (CAD-1B).
- `?busca=` no trecho até a API (LACUNA-022).
- A regra do primeiro dono vale no serviço e não no banco, e nada impede rebaixar o último dono
  (ADR-0020).
- A conferência de privilégio do papel roda só na subida; a do contrato de tabelas, só nos testes.
- Seguem os débitos da fundação marcados no código.

## Pendentes adiados

Ficam para a revisão ampla, que **não foi feita**.

| Item | O que é | Por que ficou |
| --- | --- | --- |
| M-1 | Saída que deu certo mas não pôde ser conferida diz que a sessão continua aberta, e depois mostra o rascunho | Janela estreita, erra para o lado seguro |
| M-2 | Saída que falha reabilita Gravar com a gravação ainda no ar; o segundo toque **cria o cliente duas vezes** | Exige a saída falhar; o efeito é dado duplicado, não vazamento |
| M-9 | Duas linhas de comentário acima de 100 colunas | Cosmético |
| N-3 | "Sair na aba esquecida descarta o rascunho" não está em ADR | Menor; decidir junto com o 0025 e o 0026 |
| N-4 | Cabeçalho de `estado-do-painel.ts` desatualizado | Só comentário |
| N-5 | A conferência da sessão não tem prazo; leitura que não volta trava as seguintes | A API continua recusando a gravação |
| N-6 | A continuação de Sair não confere a geração e pode limpar a sessão nova desta aba | Janela de um pedido; ninguém é deslogado |

**O M-3 está fechado, e não entra na lista.** Ele dizia que a releitura de papel, ao voltar depois
de a sessão cair, apagava o rascunho que estava à vista. **O redutor ainda o apagaria:** se
`SESSAO_ABERTA` chega com a fase `ENCERRADA`, a primeira ramificação devolve o estado inicial. O
que impede é a porteira: todo despacho de `SESSAO_ABERTA` em `controle-do-painel.ts` passa antes por
`aindaVale()`, e a releitura de uma sessão encerrada nunca chega ao redutor.

Quem fechou o M-3 foi, portanto, o conserto do I-2. O I-2 parecia só falta de teste; a porteira era
carga, estava solta nesse caminho, e agora tem teste que morre sem ela. Quem acrescentar outro
despacho de `SESSAO_ABERTA` precisa passar por ela.

**Três coisas que a rerrevisão não pôde verificar:**

1. Que um navegador de verdade apaga o cookie ao sair: só o ensaio manual mostra. O cliente de teste
   **não** apaga.
2. Que o cabeçalho `x-oficina-sessao` atravessa o proxy de produção. Se um proxy o cortar, toda
   gravação é recusada. Não há ambiente de Tóquio para testar.
3. A ligação do temporizador e do foco no componente, sem teste automático.

**Menores das tarefas 1 a 6**, registrados no livro da sessão. O que mais importa: com os testes em
ordem embaralhada caem de 3 a 6 (dependência de ordem, tarefa 6), e as duas execuções seguidas não
pegam isso. Houve também testes instáveis por relógio e por identificador sorteado, consertados;
um deles significa que baterias verdes anteriores passaram por sorte naquele caso.

## O que o dono precisa fazer na própria máquina

1. **Trazer o código** (`git pull` na branch `sessao/cad-1`). Na cópia usada para este relatório a
   branch ainda não aparece no remoto do GitHub; se continuar assim, ela precisa ser publicada
   antes.
2. **Recriar o banco de desenvolvimento**, depois de atualizar o código e antes de subir a API:
   - a migração `0004` mudou de conteúdo durante a sessão, e o migrador recusa um banco que tenha
     aplicado a versão anterior;
   - a `0006` **apaga dado**: remove as colunas de leitura do cliente e o que houver nelas. Se houver
     algo no banco que valha guardar, copie antes.
3. Conferir o `.env` contra o `.env.exemplo`: `OFICINA_ORIGEM_PUBLICA` passou a ser obrigatória na
   API e no frontend, com o mesmo valor nos dois; a integração pede `TESTE_BANCO_URL_ADMIN`.

O `README.md` não traz o passo a passo para recriar o banco, e este relatório não testou nenhum.

Depois disso: decidir os ADR-0024, 0025 e 0026, confirmar a leitura do 0021, e abrir ou aprovar o
pull request. O merge é do dono do projeto.
