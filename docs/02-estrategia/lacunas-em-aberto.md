# Lacunas em aberto

Estado: Vivo · 22/12/2026

Uma linha por lacuna. Fechada, fica registrada com o ADR que a fechou — não se apaga.

| ID | Lacuna | Bloqueia | Situação |
| --- | --- | --- | --- |
| LACUNA-001 | Exigências da APPI para operador estrangeiro de pequeno porte e conteúdo da política de privacidade. Inclui retenção e eliminação de dado: ver o detalhe abaixo | Divulgação ampla, não a construção. **A parte de retenção e eliminação bloqueia a gravação do primeiro dado real** | Aberta |
| LACUNA-002 | Exigências da conta oficial do LINE para empresa estrangeira | Envio automático do aviso de shaken | Aberta |
| LACUNA-003 | Confirmar com oficina real o tempo de orçamento e as horas de controle de shaken | Nada. Valida a premissa de valor | Aberta |
| LACUNA-004 | Enquadramento no Simples e entendimento da prefeitura sobre exportação de serviço | Emissão da primeira NFS-e | Aberta |
| LACUNA-005 | Número real de oficinas de brasileiros no Japão | Decisão de seguir ou mudar de recorte | Aberta |
| LACUNA-006 | Preço da assinatura em iene | Publicação do checkout | Aberta |
| LACUNA-007 | Capacidade de desenvolvimento por semana e data-alvo | Dimensionamento das sessões | Aberta |
| LACUNA-008 | Conta Paddle aberta e aprovada para vendedor brasileiro, e disponibilidade de sandbox | Sessão de assinatura. Sem sandbox não se constrói nem testa o checkout | Aberta |
| LACUNA-009 | Oficina-piloto nomeada e comprometida | Ordem das telas e validação contra operação real | Aberta |
| LACUNA-010 | Nome do produto e identidade visual dentro do portfólio | Marca, domínio, checkout | Aberta |
| LACUNA-011 | Modelagem do nome do cliente: kanji, kana e alfabeto latino; campo de leitura (furigana) | Modelo de dados do cadastro de cliente | **Fechada pelo ADR-0018**, que o **ADR-0022** substituiu em 22/12/2026: o campo de leitura saiu e a pergunta deixou de existir |
| LACUNA-012 | Estrutura de permissão dentro da oficina (dono × mecânico) na v1 | Autenticação e telas | **Fechada pelo ADR-0020** em 22/12/2026 |
| LACUNA-013 | Backup, retenção e procedimento de restauração | Entrada em produção | Aberta |
| LACUNA-014 | A rota de entrada (`POST /autenticacao/entrar`) não tem limite de tentativas, bloqueio temporário nem proteção contra negação de serviço. A tabela de credencial do chassi, que guarda falhas e bloqueio, não foi copiada. Ver o detalhe abaixo | **Entrada em produção** | Aberta |
| LACUNA-015 | **Estreitada em 22/12/2026, não fechada.** A RG-016 deu ID à autorização por rota; a **entrada no sistema e o cadastro de usuário** continuam sem requisito próprio, e é o DOC-01 que os especifica — hoje um esqueleto. O `cadastro-de-usuario.ts` segue gravando `RG-001` na auditoria, que é só de inclusão. Originalmente: Os erros e a auditoria da FND-2 citam `RG-001` de forma provisória. A auditoria é só de inclusão: linha gravada com o ID provisório não pode ser corrigida depois, então o ID definitivo precisa existir antes de o cadastro de usuário rodar com dado real (`[DEBITO]` em `cadastro-de-usuario.ts`) | Matriz requisito → arquivo → teste da autenticação; **primeiro cadastro de usuário real** | Aberta |
| LACUNA-016 | Convite de usuário confirmado por email. Sem ele, a recusa de cadastro de email repetido ainda diz a um usuário autenticado que o email já é de alguém | Rota ou tela de cadastro de usuário | Aberta |
| LACUNA-017 | **Revogação** do token de acesso. A **renovação saiu** desta lacuna: existe desde o ADR-0021, com teto de 12 horas. Revogar continua impossível — medido na CAD-1 ao decidir o ADR-0025: **não há registro de sessão no servidor**, então sair limpa o cookie e não invalida token já copiado. A guarda **passou a consultar o banco** na CAD-1 Task 3, então o caminho de que a revogação precisa já existe | O bloqueio de oficina inadimplente valer na hora (ASS-1) | **Estreitada** em 22/12/2026, aberta quanto à revogação |
| ~~LACUNA-018~~ **Fechada pelo ADR-0021** em 22/12/2026, **só quanto a onde a sessão mora**. O item de política de conteúdo saiu para a LACUNA-020 | Onde a sessão do navegador mora. Hoje o token fica só na memória da aba, porque a API entrega o token no corpo e não há renovação nem revogação. Guardá-lo fora do alcance de script pede cookie `HttpOnly` emitido pelo servidor. Ver o detalhe abaixo | Primeira tela depois da entrada | **Fechada** quanto a onde a sessão mora; o resto virou LACUNA-020 |

| LACUNA-021 | Como acrescentar chave estrangeira composta a tabela já povoada e com `FORCE ROW LEVEL SECURITY`. Medido na CAD-1: `ADD FOREIGN KEY` falha para o dono comum, e validar oficina por oficina dentro de contexto produz restrição **falsamente** dada por validada. O caminho que funciona desliga o `FORCE` das duas tabelas pelo tempo da validação. Atinge o `[DEBITO]` da `0002:145`, que a `0002` não pode mais editar. **Medido na CAD-2A Task 4 (24/12/2026, PostgreSQL 16.15): com a tabela vazia o `ADD FOREIGN KEY` sem contexto falha do mesmo jeito** — ver o detalhe abaixo | Pagar o débito da chave composta da auditoria, que depende da LACUNA-001 | **Fechada** pelo ADR-0034 em 24/12/2026 |
| LACUNA-022 | Nome de cliente **e placa de veículo** viajam em `?busca=` na chamada do servidor do frontend para a API. Cadeia de registro de acesso costuma gravar a linha de consulta inteira, então o nome do cliente da oficina pode acabar em log que ninguém decidiu guardar. Medido na CAD-1 Task 7 | Decidir o registro de acesso, junto com a LACUNA-001 (APPI) | Aberta |
| ~~LACUNA-023~~ **Fechada pelo ADR-0028** em 23/12/2026 | Como o dono achava um veículo arquivado para desarquivar. Hoje o único caminho é tentar cadastrar a placa de novo e ler o identificador no erro `VEI_PLACA_DE_ARQUIVADO`. Apurado na CAD-1B Task 8 | Telas de veículo (Task 9) | **Fechada** |
| LACUNA-020 | Política de conteúdo (`Content-Security-Policy` para script) no frontend. Hoje a página só é proibida de ser embutida. Era um item do detalhe da LACUNA-018 e **não foi decidido** quando ela fechou: separado em 22/12/2026 para não ficar dado por resolvido | Defesa em profundidade contra script injetado. Não bloqueia a construção; importa antes de dado real, porque o cookie `HttpOnly` protege o token e não protege o que um script faça em nome da sessão aberta | Aberta |
| LACUNA-019 | Se o telefone basta como contato do cliente da oficina, ou se o aviso de shaken vai precisar de outro canal gravado no cadastro (LINE, email) | Cadastro de cliente completo e aviso de shaken (DOC-06) | Aberta |

## Detalhe das lacunas

### ~~LACUNA-021~~ · **FECHADA pelo ADR-0034** — chave composta por `ALTER TABLE` sob `FORCE`: tabela vazia (medido em 24/12/2026, CAD-2A Task 4)

PostgreSQL 16.15, dono comum, política de `plataforma.aplicar_rls`. A medição está fixada em
`apps/backend/test/integracao/chave-composta-sob-force.spec.ts`; a tabela inteira está em
`docs/05-arquitetura/seguranca-e-multiempresa.md`, "Tabela vazia não muda o resultado".

| Cenário | `ADD FOREIGN KEY` composta |
| --- | --- |
| Sem contexto, as duas tabelas **vazias**, `FORCE` nas duas | **falha** (`42704`; `22P02` em conexão reaproveitada) |
| Sem contexto, `FORCE` em só uma das duas, qualquer das duas | **falha**, igual |
| Sem contexto, `FORCE` em nenhuma | passa e valida de verdade; falha havendo linha que viola |
| Em contexto, tabela que aponta **vazia** | passa, `convalidated = true`, verdadeiro por não haver linha |
| Em contexto, linha **de outra oficina** que viola | **passa, `convalidated = true`, com a linha gravada** |
| Em contexto, linha **da própria oficina** que viola | falha (`23503`) |
| `NOT VALID` + `VALIDATE` | o mesmo do `ADD` direto, em cada célula |
| `CHECK (false)` | entra em tabela vazia; falha em tabela povoada, sem passar pela política |

Em todas as células em que a restrição ficou, ela recusa a linha nova que a viola.

**O que isto responde:** a hipótese "com a tabela vazia, basta o `ALTER TABLE`" **não se
sustenta** para migração aplicada sem contexto, que é como o migrador roda. **O que continua
aberto:** qual caminho o projeto adota para acrescentar chave a tabela de oficina que já existe —
desligar o `FORCE` das duas tabelas dentro da transação, ou recriar a tabela com a chave no
`create table`. As duas foram medidas e funcionam; a escolha mexe em regra `[INVIOLÁVEL]` e é do
dono do projeto. Acrescentar a chave dentro de um contexto, com a tabela provada vazia por
`CHECK (false)`, também passou na medição, e **não está proposto**: usa a mesma cegueira que produz
a validação falsa, e o plano da CAD-2A proíbe validar dentro de contexto.

### LACUNA-001 — retenção e eliminação sob a APPI (apurado em 21/12/2026, revisão da FND-2)

A migração 0002 fez duas coisas que, juntas, tocam o direito de eliminação:

- `plataforma.auditoria` é **só de inclusão**. Gatilhos barram `update`, `delete` e `truncate`,
  inclusive para o dono do banco.
- `plataforma.auditoria.empresa_id` é chave estrangeira para `plataforma.empresa`.

Consequências, como o banco está hoje:

1. Uma oficina que já tenha qualquer linha de auditoria **não pode ser apagada**: a chave
   estrangeira impede, e a linha de auditoria não sai.
2. O que foi gravado em `antes` e `depois` **não pode ser removido nem corrigido**. Se um dia essas
   colunas levarem nome, contato ou placa de um cliente da oficina, o dado pessoal fica para sempre.
3. Pedido de eliminação de um titular, ou encerramento de contrato de uma oficina, não tem hoje
   caminho técnico que o atenda por inteiro.

Isto não é só papelada: é o desenho do banco contra um direito do titular. Precisa de decisão do
dono do projeto **antes de haver dado real**, sobre pelo menos:

- prazo de retenção da auditoria e do dado da oficina depois do cancelamento;
- como se atende a eliminação: anonimização do conteúdo, exclusão por procedimento privilegiado e
  registrado, ou auditoria sem dado pessoal por regra;
- o que pode e o que não pode entrar em `antes` e `depois`.

Enquanto a decisão não vem, a regra adotada no código é conservadora: a auditoria do cadastro de
usuário (FND-2) grava só o idioma — sem email, sem senha, sem resumo de senha — e a entrada no
sistema não grava auditoria. `[PREMISSA: auditoria sem dado pessoal até a LACUNA-001 fechar]`

### LACUNA-014 — entrada sem freio (apurado em 21/12/2026, revisão da Task 7 da FND-2)

São dois riscos, e o segundo é o mais próximo:

1. **Força bruta.** Nada limita quantas senhas se tenta contra um email. O único freio é o custo
   de um argon2 por tentativa.
2. **Negação de serviço.** A rota é pública e cada pedido custa um argon2 — de propósito, para o
   tempo de resposta não revelar que um email existe. Poucas dezenas de pedidos simultâneos enchem
   a fila de threads do Node e a API inteira para de responder, para todas as oficinas.

O chassi resolve o primeiro com uma tabela de credencial (contagem de falhas e bloqueio
temporário), que **não foi copiada** na FND-2: é tabela nova, com migração, RLS e contrato. O
segundo pede limite por origem e teto de conferências simultâneas, e o freio não pode reabrir o
orículo de tempo — bloquear só email que existe diria quais existem.

**O servidor do frontend entra na conta** (apurado em 21/12/2026, revisão ampla da fundação). O
navegador não fala com a API: fala com `POST /api/autenticacao/entrar`, no servidor do frontend,
que repassa o pedido (`apps/frontend/src/servidor/repassar-entrada.ts`). Duas consequências:

- **Tamanho do corpo.** O repasse lia o corpo inteiro antes de aplicar o teto: um único POST de
  300 MB levava o processo de 102 MB para 992 MB, e a memória não voltava. Corrigido na onda de
  correção: o que passa de 4096 bytes é recusado com 413 pelo `content-length`, sem ler, e a
  leitura conta os bytes e desiste no pedaço que passa do teto, para o caso de o tamanho declarado
  faltar ou mentir. O teto protege a memória; **não é freio de tentativas** — pedido pequeno em
  grande quantidade continua passando.
- **A API não vê quem pediu.** Todo pedido de entrada chega à API vindo do endereço do servidor do
  frontend; o endereço do navegador não segue adiante. Um limite por origem feito na API contaria
  todas as oficinas como uma origem só: bloquearia todo mundo junto, ou não bloquearia ninguém.
  O freio por origem terá de ser feito **no servidor do frontend**, ou o repasse terá de levar o
  endereço de quem pediu por um caminho em que a API possa confiar (cabeçalho aceito só quando o
  pedido vem do frontend, o que pede que a API saiba distinguir o frontend de qualquer outro
  cliente). O freio por email e o teto de conferências simultâneas continuam sendo da API.
  `[DEBITO]` marcado em `repassar-entrada.ts`.

**Bloqueia produção.** Sessão-alvo: uma sessão própria de endurecimento da autenticação, a criar
no plano de sessões, **antes da ASS-1**. As LACUNA-016 e LACUNA-017 são candidatas à mesma sessão;
a LACUNA-015 é do revisor de especificação. No código, os pontos estão marcados com `[DEBITO]` e
o número da lacuna em `apps/backend/src/seguranca/`.

### LACUNA-018 — sessão do navegador (apurado em 21/12/2026, Task 8 da FND-2)

A tela de entrada guarda o token de acesso numa variável, na memória da aba
(`apps/frontend/src/sessao/sessao-em-memoria.ts`). Nada vai para `localStorage`, `sessionStorage`
ou cookie. Foi o que deu para fazer só com o que a autenticação da FND-2 entrega.

O que essa escolha custa e o que deixa exposto:

- Recarregar a página ou fechar a aba encerra a sessão. Somado ao token de 15 minutos sem
  renovação (LACUNA-017), o balcão entra de novo várias vezes por dia.

> **Desatualizado a partir de 22/12/2026.** A renovação passou a existir (ADR-0021), com teto
> de 12 horas, aviso antes do teto e rota de sair (ADR-0025). O que continua verdadeiro aqui é
> a **revogação**, que segue na LACUNA-017, estreitada. O texto acima fica como foi apurado.
- Script injetado na página consegue usar o token enquanto a aba está aberta. A memória não
  protege contra isso; só evita deixar o token gravado no aparelho.
- Quem pega o celular com a aba aberta está dentro até o token vencer. Não há botão de sair,
  porque ainda não há tela depois da entrada, e não há como revogar o token no servidor.

Precisa de decisão do dono do projeto, junto com a LACUNA-017, sobre pelo menos:

- quem emite o cookie de sessão `HttpOnly`: a API (como o chassi faz, com tabela de sessão) ou o
  servidor do frontend, que hoje já repassa a entrada;
- se a página passa a falar com a API só pelo servidor do frontend ou direto, o que pede regra de
  origem cruzada na API, que hoje não existe;
- ~~política de conteúdo (`Content-Security-Policy` para script) no frontend~~ **movida para a
  LACUNA-020**: não foi decidida com o ADR-0021.
- o que o repasse da entrada aceita. Hoje `POST /api/autenticacao/entrar` atende pedido de
  **qualquer origem** — não confere `Origin` nem `Sec-Fetch-Site` — e com **qualquer tipo de
  conteúdo**, que ele reescreve para `application/json` antes de mandar à API. Enquanto a resposta
  não cria cookie, uma página de terceiro que dispare o pedido não ganha nada: não lê a resposta e
  não deixa sessão no navegador. No dia em que a sessão for para cookie, o mesmo pedido forjado
  passa a abrir sessão no navegador da vítima com a conta de quem forjou. A conferência de origem
  e de tipo de conteúdo entra junto com a decisão do cookie. `[DEBITO]` marcado em
  `apps/frontend/src/servidor/repassar-entrada.ts` (apurado em 21/12/2026, revisão ampla da
  fundação).


## LACUNA-022 — O nome do cliente na linha de consulta

A busca de clientes viaja como `GET /clientes?busca=<termo>` entre o servidor do frontend e a API.
O termo é, na vida real, o nome de um cliente da oficina.

Linha de consulta é a parte do endereço que quase toda camada grava sem perguntar: servidor de
aplicação, proxy reverso, balanceador, provedor de hospedagem. O corpo de um `POST`, não.

Isto não é furo de isolamento — a RLS continua inteira, e a chamada é de processo a processo dentro
da hospedagem. É **dado pessoal em lugar que ninguém decidiu**, e a decisão de onde o log vive e
quanto tempo dura ainda não existe: é a LACUNA-001 (APPI).

Opções, para quando a LACUNA-001 fechar:

- **Deixar como está** e decidir no registro de acesso que a linha de consulta não é gravada. Mais
  barato, e põe a regra num lugar só.
- **Trocar a busca para `POST`** com o termo no corpo. Resolve na origem, custa a semântica de
  leitura: a rota deixa de ser idempotente e some de qualquer cache.
- **Mandar o termo em cabeçalho.** Resolve e mantém o método, mas é incomum o bastante para
  surpreender quem vier depois.

Minha inclinação é a primeira, porque a regra do log precisa existir de todo jeito — mas o dono do
projeto decide junto com a APPI, não antes.

Apurado em 22/12/2026, na Task 7 da CAD-1.

**Vale também para veículo, apurado em 23/12/2026 na CAD-1B:** a busca de veículos leva a **placa** na
linha de consulta, pelo mesmo caminho. Placa identifica o carro e, por ele, o cliente — então o que
vale para o nome vale para ela.


## ~~LACUNA-023~~ — achar veículo arquivado para desarquivar · **FECHADA pelo ADR-0028**

Arquivar veículo existe e funciona. **Desarquivar também** — o que não existe é o caminho até ele.

O veículo arquivado sai da lista, da busca e da contagem do cliente, de propósito (RN-03-010). Então
o único jeito de um dono chegar nele hoje é **tentar cadastrar a mesma placa de novo** e ler o
identificador que vem no erro `VEI_PLACA_DE_ARQUIVADO`. Isso é descobrir por acidente, e esbarra na
`RG-010`, que proíbe identificador interno aparecer para o usuário.

O caso real: a oficina arquiva o carro achando que o cliente não volta, e ele volta seis meses
depois. Hoje o balcão não consegue trazê-lo de volta sem ajuda.

Opções:

- **Filtro de arquivados na lista de veículos, só para o dono**, como já existe na lista de clientes.
  É o caminho simétrico, e o mais provável.
- **Busca que encontra arquivado e o mostra marcado**, sem filtro próprio.
- **Nada agora**, e o dono usa o banco quando acontecer. Barato, e transfere o problema.

Minha inclinação é a primeira, pela simetria com cliente — mas é decisão do dono, e cabe na Task 9.

**Pior do que parecia, apurado na Task 9.** Há um caminho de volta, e ele é frágil: o dono desarquiva
**na ficha que continua aberta logo depois de arquivar**. Saindo dela, a tela não tem como voltar ao
veículo. Ou seja, desarquivar hoje depende de o dono perceber o engano **na mesma tela, antes de
navegar**. Dois minutos depois, não dá mais.

Isso muda a urgência: não é só "falta um filtro", é **arquivar ser praticamente irreversível pela
interface**, o que contraria a própria razão de existir do arquivar — a RN-02-013 diz que desarquivar
existe e que por isso o dono precisa achar quem desarquivar.

Apurado em 23/12/2026, nas Tasks 8 e 9 da CAD-1B.

**Fechada em 23/12/2026 pelo ADR-0028:** a lista de veículos ganhou o filtro de arquivados, só para
o dono, simétrico ao que a lista de clientes já tinha. Ele liga "incluir arquivados", acha o veículo
marcado em texto e desarquiva dali, e o veículo **volta à operação**. O mecânico não recebe arquivado, nem
pedindo. **Confirmação ao arquivar não entrou** — o dono preferiu o filtro sozinho, e a confirmação
fica como candidata se o uso real mostrar arquivamento por engano.

**Correção, apontada pela rerrevisão:** o fecho desta lacuna **não é** "a placa volta a servir".
Pela `RN-03-003`, desarquivar faz o veículo voltar a existir **ativo**, então cadastrar a mesma placa
de novo continua recusado — agora como placa **repetida**, não como placa de arquivado. O fecho é o
veículo voltar à operação: ele reaparece na lista dos dois papéis e volta a ser editável.
| LACUNA-024 | Conteúdo da base de marcas e modelos: quem compila a lista, de que fonte, e com que direito de uso. Não bloqueia a construção — com a base vazia o módulo funciona igual, e cada oficina cadastra o que usa. Aberta na CAD-1B, ao escrever o DOC-10 | Antes de entregar o produto a uma oficina de verdade | Aberta |
| LACUNA-025 | Reclamação sobre material enviado. Se uma oficina enviar manual de fabricante apesar da regra, apagar não existe no projeto, e não há termo de uso nem procedimento de retirada. Aberta na CAD-1B, ao escrever o DOC-10 | Antes do primeiro envio de arquivo real | Aberta |
| LACUNA-026 | Oficina que chega ao teto de espaço não tem como liberar: o documento arquivado continua contando e apagar não existe. Aberta na CAD-1B, ao escrever o DOC-10 | Quando a primeira oficina chegar perto do teto | Aberta |
| LACUNA-027 | Backup e restauração com arquivo dentro do banco. O ADR-0029 aceitou o custo; o procedimento e a janela não existem. Aberta na CAD-1B, ao escrever o DOC-10 | Antes de hospedar para uma oficina de verdade | Aberta |
| LACUNA-028 | HEIC. O celular da Apple fotografa em HEIC por padrão, e não foi medido se o navegador converte para JPEG ao enviar. Se não converter, **toda foto de iPhone é recusada**. Aberta na CAD-1B, ao escrever o DOC-10 | Sessão de implementação do DOC-10, por medição | Aberta |
| LACUNA-029 | `pg_class.reltuples` mostra à aplicação a contagem somada de **todas** as oficinas. Medido na CAD-2A Task 2: no contexto de uma oficina com 3 linhas, a aplicação lê `reltuples = 73`. Vale desde a CAD-1 para cliente e veículo, não é desta migração, e só morde com injeção de SQL — mas a RN-10-011 diz "nem como contagem" | Revisão de arquitetura, antes de dado real | Aberta |


## LACUNA-024 a 028 — abertas pelo DOC-10

As cinco saíram de escrever a especificação de marcas, modelos e documentos técnicos, em 23/12/2026.
O detalhe de cada uma está no **DOC-10**, nas regras e premissas que as citam; aqui ficam o resumo e o
momento de decidir.

Duas merecem destaque por mudarem o que se pode fazer, não só o que falta decidir:

- A **LACUNA-028 (HEIC)** é medição, não decisão. Se o navegador do iPhone não converter, toda foto
  tirada de iPhone é recusada — e oficina pequena fotografa com o telefone que tem na mão. Tem de ser
  medida **antes** de a tela de documento ser construída, não depois.
- A **LACUNA-025** existe porque **apagar não existe neste projeto**. A regra diz que documento é
  material da própria oficina; se alguém enviar manual de fabricante assim mesmo, hoje não há nem
  termo de uso nem caminho de retirada. Isso precisa existir antes do primeiro arquivo real, não
  depois de uma reclamação.

E uma extensão importante da **LACUNA-001 (APPI)**: ela passa a bloquear também o **primeiro arquivo
real**, não só o cadastro. Foto de oficina carrega placa, rosto e, às vezes, o próprio 車検証 — que é
documento com dado pessoal.


## LACUNA-029 — a contagem do catálogo do sistema atravessa a RLS

Medido na Task 2 da CAD-2A, em 23/12/2026, e **não é defeito daquela migração**: vale para cliente e
veículo desde a CAD-1.

A RLS esconde as **linhas** de outra oficina, e esconde bem — a Task 2 provou isso por onze caminhos.
Mas `pg_class.reltuples`, que é a estimativa de linhas que o próprio PostgreSQL mantém para planejar
consulta, **não é uma linha de tabela**: é metadado, e a política não o alcança. No contexto de uma
oficina que enxerga 3 linhas, a aplicação lê `reltuples = 73`.

**O que isso revela, e o que não revela.** Não revela nome, placa, telefone nem nada de cliente: revela
**quantas linhas existem ao todo**, somando as oficinas. Ou seja, quantos carros o conjunto das oficinas
tem — grandeza de negócio, não dado pessoal.

**Por que não é urgente:** a aplicação não consulta `pg_class`, e para alguém lê-lo seria preciso já
haver injeção de SQL, que é um problema maior e de outra natureza.

**Por que mesmo assim fica escrito:** a `RN-10-011` promete que o catálogo de uma oficina não aparece
para outra "nem como contagem". Com `reltuples`, essa promessa tem uma fresta — e promessa com fresta
não anotada é pior que promessa menor.

Opções, para a revisão de arquitetura:

- **Tirar da aplicação o privilégio de ler `pg_class`**, se o PostgreSQL permitir sem quebrar o
  planejador. É o remédio direto; precisa ser medido, não suposto.
- **Aceitar e estreitar a promessa:** a RN-10-011 passa a falar de contagem **por consulta**, que é o
  que a RLS garante de fato, e a fresta fica declarada.
- **Nada**, por depender de injeção de SQL. Barato, e deixa a promessa maior que a garantia.

Minha inclinação é a segunda, porque promessa que corresponde à garantia vale mais que promessa
grande — mas é decisão do dono, com o arquiteto.
