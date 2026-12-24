# DOC-10 — Marcas, modelos e documentos técnicos

Estado: **Aprovado pelo dono do projeto em 23/12/2026** · escrito em 23/12/2026

As **17 premissas** do §8 foram aprovadas junto com o documento. Três delas foram postas na frente do
dono, nomeadas, antes da aprovação: o ano fica só no veículo e o catálogo não guarda faixa de anos
(P3); documento é título mais texto opcional mais arquivo opcional, então dá para anotar sem anexar
(P6); e o teto de 500 MB por oficina, com o arquivado contando (P13). As demais foram aprovadas como
escritas.

As regras globais do DOC-00 §4 valem sem repetição aqui. Decisões que regem este módulo:
ADR-0029 (documento em `bytea`, objeto grande proibido), ADR-0030 (a chave do catálogo), ADR-0031 (corpo do envio de arquivo) e ADR-0032 (a base como uso global, lida por função), ADR-0020
(papéis), ADR-0028 (filtro de arquivados, só do dono), ADR-0021 e ADR-0026 (sessão e marca de
sessão no pedido que grava).

Onde este documento cita "proibição 13", é a do **DOC-00 §7** (consulta como texto, nunca instrução
com nome). Onde cita "proibição 15", é a do `CLAUDE.md` (tela ou campo que a oficina de três pessoas
não usaria toda semana). As duas listas não têm a mesma numeração.

Este documento traz dezessete `[PREMISSA]`, numeradas de P1 a P17 e reunidas no §8. São escolhas
feitas para a especificação andar, e **foram aprovadas pelo dono do projeto em 23/12/2026**, junto com
o documento — ver o cabeçalho, que nomeia as três postas na frente dele antes da aprovação.

> **Corrigido em 23/12/2026.** Este parágrafo dizia que nenhuma premissa fora afirmada, e continuou
> dizendo isso depois de o cabeçalho ser atualizado para "Aprovado". A contradição foi criada ao
> atualizar só o cabeçalho; o implementador da Task 2 a apontou. Quem aprova um documento aprova o que
> está escrito nele.

## 1. Objetivo

Dar ao carro uma identidade que o sistema entende — **marca, modelo, ano e motorização** (ADR-0030)
— no lugar do texto livre de hoje, e deixar a oficina guardar, ao lado de cada marca e de cada
modelo, **o material que ela mesma escreve**: foto, anotação, roteiro, lista de conferência. Quem usa
é o balcão ao cadastrar o carro e o mecânico ao abrir a ficha de um carro que está no pátio.

O catálogo nasce pensando em peça e serviço, que virão amarrados a modelo na CAT-1. **A consequência
da chave escolhida, dita por inteiro, como o ADR-0030 manda:** marca, modelo, ano e motorização
**não distinguem** o que o catálogo japonês de peças distingue. Em alguns modelos não separam nem a
tração — no N-BOX da Honda, `JF1` é tração dianteira e `JF2` é 4x4, e para esta chave os dois são o
mesmo "Honda N-BOX". Por isso, quando a peça chegar, ela vai **organizar e sugerir** ("esta peça
costuma servir neste modelo"), e **não vai decidir** se serve: o sistema não dirá "serve" nem "não
serve" sem que alguém confira. O katashiki (型式), que tornaria a amarração confiável, **não entra**.
Foi escolha do dono do projeto, com o custo na mesa, e não esquecimento.

## 2. Fora do escopo

| O quê | Quem faz |
| --- | --- |
| Serviço, peça, preço, tempo padrão | DOC-04. Este é o catálogo de **veículos**; o de serviços e peças é outro, e nada daqui tem preço |
| Amarrar peça ou serviço a modelo, e a faixa de anos em que uma peça costuma servir | DOC-04, na CAT-1. Este módulo só entrega a chave que ela vai consultar |
| Dizer que uma peça **serve** num carro | **Ninguém, por decisão** (ADR-0030). Ver RN-10-015 |
| Katashiki (型式), código de chassi, grade, carroceria, tração | Ninguém nesta versão (ADR-0030). O caminho de volta está no ADR: uma coluna no veículo e uma no modelo. Nenhum campo entra agora "por garantia" |
| Placa, cliente, quilometragem, shaken | DOC-03. Daqui o veículo recebe só marca, modelo e motorização |
| Manual de fabricante, tabela de torque de terceiros, catálogo de peças copiado | **Ninguém, nunca.** Ver RN-10-021 |
| Documento ligado a **um veículo** ou a **uma ordem de serviço** (foto do carro do cliente, do dano, do 車検証) | Ninguém nesta versão. É outro dado — é do cliente, não da oficina — e cai inteiro na LACUNA-001. Candidato de fase posterior |
| Nome de marca e de modelo em japonês | Ninguém (ADR-0022). A base vem em alfabeto latino, como o brasileiro escreve |
| Fundir duas marcas ou dois modelos duplicados | Ninguém na v1. Candidato de fase posterior; ver RN-10-018 |
| Miniatura, redimensionamento, leitura de texto em imagem, busca dentro do documento | Ninguém na v1. O arquivo é guardado e devolvido como chegou |
| Compartilhar documento entre oficinas, ou "biblioteca" comum | Ninguém. Ver RN-10-011 |
| Cadastro em massa por planilha | DOC-07, que herda uma pergunta daqui (§8) |
| Impressão | Ninguém. Ver §7 |

## 3. Dados que o módulo é dono

### 3.1 Como a base de todos convive com a RG-001

O dono do projeto decidiu que o catálogo tem **uma base entregue por nós** e **os acréscimos de cada
oficina**. O desenho que primeiro ocorre — uma tabela só, com a coluna da oficina **nula** nas linhas
da base e uma política "é da minha oficina **ou** não é de ninguém" — **é proibido**: a política
seria `empresa_id IS NULL OR empresa_id = ...`, que a proibição 2 do `CLAUDE.md` e a RG-001
`[INVIOLÁVEL]` vetam, e a coluna de inquilino deixaria de ser não nula. Uma política com exceção é
uma política que alguém alarga depois.

A solução são **dois conjuntos de tabelas, que nunca se misturam**:

1. **A base é de plataforma.** `plataforma.marca_base` e `plataforma.modelo_base` não têm coluna de
   oficina, **não guardam dado de oficina nenhum** e por isso não têm RLS — nem política permissiva
   (`USING (true)` também é proibido): simplesmente não há política, e o contrato de tabelas as
   declara sem RLS, com o motivo. **A aplicação não recebe privilégio nenhum sobre elas, nem `select`**:
   ela só executa a função de leitura (ADR-0032; corrigido em 23/12/2026, na Task 2 — a RN-10-002 já
   dizia o certo e este item ficou para trás). Quem escreve nelas é migração
   nossa, e mais ninguém.
2. **O que a oficina usa é da oficina.** `oficina.marca`, `oficina.modelo` e `oficina.motorizacao`
   têm `empresa_id` não nulo e a política estrita de sempre, por `plataforma.aplicar_rls`.
3. **A ponte é a adoção, e não uma referência.** O veículo, o documento e, amanhã, a peça apontam
   **sempre e só** para linha da oficina. Quando o balcão escolhe uma sugestão que veio da base, o
   sistema **cria a linha na oficina**, com o nome como a base o escreve, e é a essa linha que o
   veículo se liga. Uma marca que a oficina digitou do zero e uma que ela adotou da base são, daí em
   diante, a mesma coisa: linhas dela.

*Por que adoção e não duas chaves estrangeiras:* a alternativa é o veículo ter duas colunas, "modelo
da base" e "modelo da oficina", com exatamente uma preenchida. Isso espalha a pergunta "de qual das
duas?" por toda tabela que um dia apontar para modelo — veículo, documento, peça, serviço — e por
toda consulta. Com a adoção há **um caminho só**, todo dentro da oficina, com a chave estrangeira
carregando o inquilino como nas demais tabelas.

*O que a adoção custa:* a oficina guarda uma cópia do nome de cada marca e modelo que usa — dezenas
de linhas curtas. E correção nossa no nome de uma linha da base **não chega** a quem já a adotou.
É aceitável: quem adotou pode renomear.

`[PREMISSA P1: a linha adotada não guarda vínculo com a linha da base de onde veio. A ponte entre as
duas é o nome em forma normalizada, e ele basta para tudo o que este módulo faz. Um vínculo gravado
só serviria a uso futuro — propagar correção da base, cruzar peça entre oficinas — e campo
especulativo não entra (ADR-0030, último parágrafo). Se o dono previr esse uso, a coluna entra agora,
enquanto não há linha para preencher depois.]`

`[CONFLITO: apps/backend/src/banco/contrato-de-tabelas.ts vs este documento §3.1]` — o contrato de
tabelas diz hoje que tabela sem RLS é "só o controle do migrador e o que estiver em USOS_GLOBAIS", e
que acrescentar item ali "é decisão de arquitetura". A base de marcas e modelos é uma terceira
espécie: **tabela de referência, sem dado de oficina, só de leitura**. O dono decidiu que a base é de
plataforma; a categoria nova no contrato precisa ficar registrada como decisão antes do código.

`[PREMISSA P17: a base fica sem RLS e sem política, declarada no contrato de tabelas como tabela de
referência só de leitura, com o motivo escrito. A alternativa — pôr RLS na base com uma política que
deixe todos lerem — é o `USING (true)` que a proibição 2 veta.]`

### 3.2 A base (plataforma)

| Tabela | Campos | Chave natural |
| --- | --- | --- |
| `plataforma.marca_base` | nome, nome_normalizado | nome_normalizado |
| `plataforma.modelo_base` | marca_base, nome, nome_normalizado | marca_base + nome_normalizado |

A base **não tem motorização, não tem ano e não tem documento**.

`[PREMISSA P2: a base entrega marca e modelo, e não motorização. Motorização a oficina ensina ao
sistema no primeiro carro que cadastrar com ela. Compilar motorização por modelo para o mercado
japonês multiplica o trabalho da base por várias vezes, e a lista aceita nome novo de qualquer
jeito.]`

### 3.3 O catálogo da oficina

Três entidades, em hierarquia, todas sob a RG-001.

**`marca`**

| Campo | Obrigatório | Observação |
| --- | --- | --- |
| nome | sim | Gravado e exibido como foi digitado, ou como a base o escreve quando adotado |
| nome_normalizado | sim | Só para comparar, procurar e garantir unicidade (RN-10-006) |
| arquivado | sim | Começa falso (RN-10-019) |

Chave natural: **nome normalizado, dentro da oficina.**

**`modelo`**

| Campo | Obrigatório | Observação |
| --- | --- | --- |
| marca | sim | Da mesma oficina (RN-10-004) |
| nome | sim | Só o modelo: "Corolla", não "Toyota Corolla" |
| nome_normalizado | sim | |
| arquivado | sim | Começa falso |

Chave natural: **marca + nome normalizado, dentro da oficina.** "Fit" da Honda e um "Fit" de outra
marca não colidem.

**`motorizacao`**

| Campo | Obrigatório | Observação |
| --- | --- | --- |
| modelo | sim | Da mesma oficina |
| nome | sim | Texto curto como a oficina fala: "1.5", "1.8 híbrido", "660 turbo", "2.0 diesel" |
| nome_normalizado | sim | Com a vírgula decimal igualada ao ponto (RN-10-006) |
| arquivado | sim | Começa falso |

Chave natural: **modelo + nome normalizado, dentro da oficina.**

**Ano não é do catálogo.** É o inteiro que o veículo já tem (DOC-03 §3, RN-03-006).

`[PREMISSA P3: os quatro elementos da chave do ADR-0030 se distribuem assim — marca, modelo e
motorização são cadastro, em hierarquia; o ano é um inteiro no veículo, e o catálogo não guarda faixa
de anos. A identidade de um carro é (marca, modelo, motorização, ano), lida do veículo. A faixa de
anos passa a existir só quando uma peça disser "costuma servir de 2012 a 2018", e ela mora na
amarração da CAT-1, não aqui. A alternativa — cada modelo do catálogo trazer ano inicial e final, ou
uma linha por ano — obrigaria a oficina a manter faixa de ano de modelo, que ela não sabe de cabeça e
não usaria toda semana (proibição 15). Se o dono quer documento ou peça presos a um ano específico
do modelo já nesta versão, esta premissa cai e a hierarquia ganha um nível.]`

### 3.4 O que muda no veículo

O DOC-03 é o dono do veículo; este módulo muda três coisas nele, e o DOC-03 precisa ser atualizado
junto (§8).

| Campo do veículo | Hoje | Passa a ser |
| --- | --- | --- |
| `modelo` (texto livre, "Toyota Corolla") | obrigatório | **sai** |
| `modelo_normalizado` (migração `0007`) | obrigatório | **sai** |
| modelo (referência) | não existe | **obrigatório**, da mesma oficina. A marca vem pelo modelo; o veículo não guarda a marca à parte, para as duas nunca divergirem |
| motorizacao (referência) | não existe | opcional, e **do modelo que o veículo aponta** (RN-10-004) |
| `ano` | opcional, inteiro | fica como está |

`[PREMISSA P4: motorização é opcional no veículo, como o ano já é. O balcão cadastra o carro com o
cliente na frente e nem sempre sabe o motor; exigir travaria o cadastro, e a regra da casa é o
balcão nunca travar. Custo: veículo sem motorização vai receber sugestão de peça mais larga na
CAT-1.]`

**Sobre o que já está gravado.** Hoje **não há dado real**: a LACUNA-001 bloqueia a gravação do
primeiro veículo de verdade, e o que existe é banco de desenvolvimento e de teste. Por isso a troca é
barata **agora** — tira-se uma coluna, põe-se outra, sem ninguém para converter. Depois do primeiro
dado real ela fica cara, e pelo mesmo motivo que o ADR-0030 dá para o katashiki: o custo cresce com o
número de veículos cadastrados. Cada "Toyota Corolla" digitado junto teria de ser partido em marca e
modelo por regra que erra ("Land Rover Defender", "Mercedes-Benz Classe A", "ホンダ フィット") ou à
mão, um por um.

`[PREMISSA P5: as colunas de texto livre saem, em vez de ficarem ao lado das novas "por segurança".
A migração não tenta partir texto antigo em marca e modelo: ela exige a tabela de veículo vazia e
falha alto se não estiver (RN-10-020). Banco de desenvolvimento se recria.]`

### 3.5 O documento técnico

**`documento_tecnico`** — o que a lista mostra. Sob a RG-001.

| Campo | Obrigatório | Observação |
| --- | --- | --- |
| alvo | sim | **Uma marca ou um modelo, exatamente um dos dois**, da mesma oficina (RN-10-024) |
| titulo | sim | Até 120 caracteres. É por ele que o mecânico acha o documento |
| texto | não | Anotação digitada na tela, até 10.000 caracteres. Texto puro (RN-10-026) |
| arquivado | sim | Começa falso (RN-10-034) |

**`documento_tecnico_conteudo`** — o arquivo, quando há. Sob a RG-001. No máximo uma linha por
documento.

| Campo | Obrigatório | Observação |
| --- | --- | --- |
| documento | sim | Da mesma oficina. Único: um arquivo por documento |
| tipo | sim | Um de `JPEG`, `PNG`, `WEBP`, `PDF`, apurado pelo conteúdo (RN-10-027) |
| tamanho_bytes | sim | Inteiro. Igual ao tamanho real do conteúdo, conferido pelo banco |
| conteudo | sim | **`bytea`** (ADR-0029). Nunca `oid`, nunca objeto grande |

*Por que duas tabelas e não uma coluna a mais:* `bytea` passa **inteiro pela memória** a cada leitura.
Com o conteúdo na mesma tabela do título, basta um `select *` numa listagem para o servidor carregar
todos os arquivos da oficina de uma vez. Separado, a listagem **não tem como** trazer bytes por
descuido, e a aplicação recebe na tabela de conteúdo só `select` e `insert` — arquivo gravado não é
trocado. É regra garantida pelo desenho, e não por disciplina.

O nome original do arquivo ("IMG_4821.jpg") **não é guardado**: não informa nada, e é texto vindo de
fora que alguém acabaria usando em cabeçalho ou caminho. O arquivo sai com o título do documento.

`[PREMISSA P6: um documento é um título, mais uma anotação digitada, mais um arquivo — os dois
últimos opcionais e independentes. Anotação curta ("roda: 108 N·m, conferido em 3 carros") não
deveria exigir arquivo, e é o uso mais frequente e o que não pesa no banco. Um arquivo por documento:
três fotos são três documentos, cada um com seu título.]`

`[PREMISSA P7: o documento se liga a marca ou a modelo, sem recorte por motorização nem por ano. O
pedido do dono foi "documentos técnicos de cada um", marca e modelo. Quando o roteiro só vale para o
1.5, isso vai no título. Recorte por motorização é candidato de fase posterior.]`

## 4. Regras

### 4.1 Forma normalizada

Nome de marca, de modelo e de motorização tem forma normalizada para que "Corolla", "COROLLA",
"corolla" e "Ｃｏｒｏｌｌａ" sejam o mesmo modelo. **A função já existe e é reusada, não reescrita:**
`normalizarTexto`, em `apps/backend/src/comum/forma-normalizada.ts`. Ela já resolve largura total,
caractere invisível, espaço, separador por classe (DOC-03 §4), maiúscula e a igualdade entre hiragana
e katakana. Disso sai, sem regra nova, que "N-BOX", "N BOX", "NBOX" e "Ｎ－ＢＯＸ" são um modelo só, e
"CR-V" e "CRV" também.

**A motorização tem um passo a mais, e só ela:** **depois** de `normalizarTexto`, a vírgula vira
ponto. Brasileiro escreve "1,5" e "1.5" para o mesmo motor, e sem isso o mesmo motor entra duas vezes
no mesmo modelo. O passo mora no mesmo arquivo, ao lado das outras formas, e compõe `normalizarTexto`
— não a copia.

> **Corrigido em 23/12/2026, na Task 1 da CAD-2A.** Este parágrafo dizia **antes** de `normalizarTexto`,
> e mandava trocar `,` e a de largura total `，`. Medido na implementação: o `NFKC` que `normalizarTexto`
> aplica **dobra em `,` as formas de compatibilidade** `︐` (U+FE10, *presentation form for vertical
> comma*) e `﹐` (U+FE50, *small comma*). **Correção de 23/12/2026:** esta nota dizia antes que teclado
> japonês produz essas formas, e a revisão marcou a afirmação como não verificável. Conferido: são
> **formas de compatibilidade**, uma de escrita vertical e outra de largura pequena — aparecem em texto
> colado de documento convertido, **não** como saída de teclado. O conserto continua certo pelo motivo
> que resta: venham de onde vierem, o `NFKC` as dobra em `,`, e trocar antes dele as deixava escapar. Trocando **antes**, essas formas escapam da troca e viram `,` depois — `1︐5` ficaria `1,5` em
> vez de `1.5`, que é o duplicado que a regra existe para evitar. Trocando **depois**, o `NFKC` as dobra
> primeiro e a troca as pega. A ordem nova cobre tudo o que a antiga cobria **e mais**, e o padrão passa
> a precisar só da vírgula ASCII, porque `，` já virou `,` no caminho. A intenção da regra não mudou;
> mudou a ordem, que a especificação não deveria ter fixado.

**O piso do banco é segunda trava, e é parcial — de propósito.** Ele recusa nome vazio, nome só de
separador, forma crua de largura total (U+FF01–FF5E) e kana de meia largura (U+FF61–FF9F), que são as
formas que o teclado japonês de fato produz. **Não** recusa minúscula fora de `a–z`, invisível,
seletor de variação, ligadura nem caractere circulado. Fechar a fresta exigiria reimplementar
`normalizarTexto` em SQL, e **duas implementações divergem** — a divergência é pior que a fresta. O que
o piso pega e o que não pega está escrito na própria migração, e **quatro exemplos do que não pega
estão travados em teste** — acento minúsculo, espaço de largura zero, ligadura e algarismo circulado;
seletor de variação não tem caso. Se algum desses quatro
casos passar a ser recusado, o teste cai e o comentário tem de mudar junto.

Como nas demais tabelas, quem calcula a forma é a **aplicação**; o banco guarda, com ordenação `"C"`,
indexa e garante a unicidade. As linhas da base chegam por migração com a forma já calculada pela
mesma função, e um teste de integração recalcula todas e compara: se a base trouxer forma calculada
de outro jeito, a sugestão da base e o nome digitado deixam de se encontrar, em silêncio.

*Limites conhecidos, registrados como residual e não como defeito:*

- **Acento não é dobrado.** "Citroën" e "Citroen" são duas marcas para o sistema. A forma normalizada
  do projeto não tira acento, e mudar isso aqui mudaria a busca de cliente junto. A base traz uma
  grafia só, e a sugestão aparece antes de o balcão terminar de digitar.
- **Escritas diferentes não se encontram.** "Fit" e "フィット" são dois modelos. A base vem em
  alfabeto latino.
- **Motorização é texto livre.** "1.5", "1.5L", "1500cc" e "1NZ" são quatro entradas. A sugestão
  reduz o problema e não o elimina. É mais um motivo pelo qual a peça só sugere (RN-10-015).
- **Erro de digitação vira linha.** "Corola" é aceito, porque a lista aceita nome novo. O dono
  renomeia (RN-10-017).

### 4.2 A medição do ADR-0029, que a implementação repete

O ADR-0029 mediu, em 23/12/2026, em PostgreSQL 16.15, com um papel de aplicação e duas oficinas:
lido no contexto da oficina 1, o arquivo gravado sob a oficina 2 **vazou** quando estava em objeto
grande (`lo_get` devolveu o conteúdo) e **não voltou** quando estava em `bytea` (zero linhas). A RLS
não alcança `pg_largeobject`, e numa oficina só o objeto grande parece funcionar.

**A sessão de implementação repete a medição, as duas metades**, em teste de integração contra
PostgreSQL real (RN-10-023). A metade do objeto grande não é curiosidade: é ela que prova que o teste
**sabe enxergar um vazamento**. Um teste que só afirma "`bytea` não vaza" passa também se o ambiente
de teste estiver montado errado — com um papel que ignora RLS, com uma oficina só, com o contexto
trocado.

### 4.3 Onde os testes moram

**Teste de integração mora em `apps/backend/test/integracao/`.** Arquivo de teste posto em `src/` cai
na bateria de unidade e passa **sem nunca tocar o PostgreSQL** — a CAD-1 aprendeu isso. Toda regra
abaixo marcada `[INVIOLÁVEL]`, e toda regra de unicidade ou de teto, tem teste **de integração**.
Unicidade e teto por oficina têm, além do teste sequencial, um teste com **gravações simultâneas**:
a CAD-1B mediu que conferência em aplicação passa nos testes em sequência e cai na gravação
concorrente.

Toda tabela nova entra em `isolamento-das-tabelas.spec.ts` e em `contrato-de-tabelas.spec.ts`, uma a
uma. Tabela nova sem esse teste é tabela não entregue.

### 4.4 Tabela de regras

| ID | Regra | Classificação |
| --- | --- | --- |
| RN-10-001 | Marca, modelo, motorização, documento técnico e conteúdo de documento são dado de oficina: coluna `empresa_id` **não nula**, `ENABLE` e `FORCE ROW LEVEL SECURITY`, política estrita aplicada por `plataforma.aplicar_rls`, sob a RG-001 e a proibição 13 do DOC-00 §7. Consulta sem contexto de oficina **falha**; não devolve zero linhas. | `[INVIOLÁVEL]` |
| RN-10-002 | A base é de plataforma e **não guarda dado de oficina**: `plataforma.marca_base` e `plataforma.modelo_base` não têm coluna de oficina nem coluna que aponte para tabela de oficina. Não têm política nenhuma — nem `USING (true)`. **A aplicação não recebe privilégio nenhum sobre elas** e não as lê direto: ela executa uma função de leitura, no desenho que o contrato já usa para a leitura de autenticação (ADR-0032). `insert`, `update` e `delete` pelo papel da aplicação falham por falta de concessão, e `select` também. Só migração escreve nelas. **Uma tabela única com oficina anulável, e política com `IS NULL OR`, é proibida.** | `[INVIOLÁVEL]` |
| RN-10-003 | Veículo, documento e qualquer referência futura apontam **só para linha da oficina**, nunca para a base. Escolher uma sugestão que veio da base **cria a linha na oficina** (adoção), com o nome como a base o escreve. **A adoção também acontece sem escolha**, quando a forma digitada casa com linha já existente: a grafia cadastrada vence, em silêncio e para sempre (**ADR-0033**). a marca da base é adotada junto quando o modelo adotado é dela. | `[INVIOLÁVEL]` |
| RN-10-004 | Toda chave estrangeira entre tabelas deste módulo, e do veículo para elas, **carrega a oficina**: modelo → marca, motorização → modelo, veículo → modelo, documento → marca ou modelo, conteúdo → documento. A do veículo para a motorização carrega **também o modelo**, de modo que o banco recuse veículo de um modelo com motorização de outro. A conferência de chave estrangeira não passa pela RLS; sem a oficina na chave, uma linha de uma oficina se ligaria a linha de outra sem política nenhuma ser violada. | `[INVIOLÁVEL]` |
| RN-10-005 | Não se repete, comparado pela forma normalizada: marca dentro da oficina; modelo dentro da marca; motorização dentro do modelo. Na base, marca; e modelo dentro da marca. **Quem garante é índice único no banco**, inteiro e não parcial — o nome de linha arquivada continua ocupado. Conferência em aplicação antes de gravar não é a garantia e não a substitui. | `[INVIOLÁVEL]` |
| RN-10-006 | A forma normalizada é a de `normalizarTexto`, reusada; a da motorização troca a vírgula por ponto **depois** dela (§4.1, com o motivo medido). O nome é gravado e exibido como foi digitado **na sua primeira gravação** — depois disso vale a grafia já cadastrada, porque a adoção é silenciosa (**ADR-0033**). A forma normalizada serve para comparar e procurar, nunca para exibir. | comum |
| RN-10-007 | Nome é obrigatório e não fica vazio depois de retirados os espaços das pontas, inclusive o de largura total. É recusado também quando a **forma normalizada** fica vazia — "-" ou "・・" não nomeiam modelo nenhum e entrariam no índice único como texto vazio. Teto de 60 caracteres para marca e modelo e de 40 para motorização. O banco tem o piso das duas recusas. | comum |
| RN-10-008 | **A lista sugere e nunca bloqueia.** Marca, modelo ou motorização que não exista é criada na hora, na própria gravação do veículo, por qualquer papel, sem tela à parte e sem pedir confirmação. Não existe resposta "modelo não cadastrado". | `[INVIOLÁVEL]` |
| RN-10-009 | Gravar um nome que **já existe** na oficina, escrito de outro jeito, não cria linha nem é recusado: o veículo se liga à linha que existe, e a tela passa a mostrar o nome como estava gravado. | comum |
| RN-10-010 | Duas gravações simultâneas do mesmo nome novo terminam **as duas bem**, com **uma linha só** no catálogo. O índice único decide quem cria; quem perde a corrida usa a linha de quem ganhou. O balcão não vê erro de duplicidade por causa disso. | comum |
| RN-10-011 | **O acréscimo de uma oficina nunca é visto por outra** — nem como sugestão, nem como contagem, nem como "esse nome já existe em algum lugar", nem na resposta de erro. A sugestão de uma oficina é feita das linhas dela e das linhas da base, e de mais nada. `[PREMISSA P8]` | `[INVIOLÁVEL]` |
| RN-10-012 | A sugestão casa **trecho** da forma normalizada, não só o começo, e traz: as linhas da oficina **não arquivadas**, primeiro; depois as da base cujo nome normalizado a oficina **ainda não tem** — arquivada ou não, para a marca que a oficina arquivou não voltar pela base. No máximo 20, e a tela diz quando houve corte. A sugestão de modelo é sempre dentro da marca escolhida; a de motorização, dentro do modelo. | comum |
| RN-10-013 | Termo de sugestão cuja forma normalizada fica vazia traz as primeiras 20 em ordem de nome normalizado, da oficina antes da base. Nunca vira `LIKE '%%'` sem teto. | comum |
| RN-10-014 | No veículo, marca e modelo são obrigatórios; motorização e ano são opcionais. **Ano é inteiro**, sob a RG-002 e a RN-03-006, e mora no veículo; o catálogo não guarda ano. `[PREMISSA P3]` `[PREMISSA P4]` | comum |
| RN-10-015 | **Nada neste módulo afirma que peça ou serviço serve num carro.** Nenhuma tela, mensagem, nome de campo ou resposta da API usa "compatível", "serve" ou "não serve" a partir de marca, modelo, ano e motorização; o vocabulário, quando a CAT-1 chegar, é "costuma servir". O katashiki não entra, nem como campo opcional. É a consequência do ADR-0030, e não está aqui para ser amaciada na CAT-1. | comum |
| RN-10-016 | Mecânico e dono criam marca, modelo e motorização, ao cadastrar ou editar veículo. | comum |
| RN-10-017 | **Só o dono** renomeia, arquiva e desarquiva marca, modelo e motorização (ADR-0020). Renomear muda o que **todos** os veículos daquele modelo mostram, e por isso não é do mecânico. `[PREMISSA P9]` | `[INVIOLÁVEL]` |
| RN-10-018 | Renomear para um nome que já existe no mesmo nível é recusado pelo índice único, com mensagem que diz que o nome já existe. **Fundir duas linhas não existe na v1**: quem criou "Corola" e "Corolla" corrige passando os veículos de uma para a outra, um a um, e arquiva a errada. | comum |
| RN-10-019 | **Apagar marca, modelo ou motorização não existe, para nenhum papel**; a aplicação não recebe `delete` em nenhuma tabela deste módulo. Remover é arquivar: o arquivado sai da sugestão, e os veículos e documentos ligados a ele continuam ligados e continuam mostrando o nome. O dono acha o arquivado ligando "incluir arquivados" na tela de marcas e modelos, e desarquiva dali (como o ADR-0028 faz para veículo); o mecânico não o recebe em lista nem em sugestão. **Quem digita o nome exato de uma linha arquivada liga o veículo a ela, e ela continua arquivada** — o balcão não trava, o nome não duplica e ninguém desarquiva sem ser o dono. `[PREMISSA P10]` | `[INVIOLÁVEL]` |
| RN-10-020 | A migração que troca o texto livre pela referência **não converte texto em silêncio**: ela exige `oficina.veiculo` vazia e falha, com erro, se houver linha. Não há valor padrão que deixe veículo antigo sem modelo ou ligado a um modelo "desconhecido". `[PREMISSA P5]` | comum |
| RN-10-021 | **Documento técnico é material da própria oficina**: o que ela fotografou, anotou ou escreveu. **Manual de fabricante, e qualquer material de terceiro, não entra — nunca.** O motivo é do ADR-0029: material protegido hospedado por nós é exposição que o produto não precisa ter, e seríamos nós, e não a oficina, quem o estaria guardando e servindo. O sistema não tem como reconhecer um manual pelo conteúdo, então a regra se cumpre de três jeitos verificáveis: a tela de envio **diz isso em texto**, antes do botão; a base **não traz documento nenhum**; e não existe documento compartilhado entre oficinas (RN-10-011), de modo que nada do que uma oficina envia é distribuído por nós a outra. | `[INVIOLÁVEL]` |
| RN-10-022 | O conteúdo do arquivo é **`bytea`**, em tabela própria, sob a RN-10-001. **Objeto grande é proibido** (ADR-0029): nenhuma migração e nenhum código da aplicação usa `lo_import`, `lo_export`, `lo_create`, `lo_creat`, `lo_open`, `lo_get`, `lo_put`, `lo_from_bytea`, `lo_unlink`, `pg_largeobject`, nem coluna de tipo `oid` ou `lo` para dado de oficina. Um teste varre as migrações e o código por esses nomes e o catálogo do banco por coluna desses tipos, e falha se achar. | `[INVIOLÁVEL]` |
| RN-10-023 | **A medição do ADR-0029 é repetida em teste de integração**, em `apps/backend/test/integracao/`, contra PostgreSQL real, com **duas oficinas** e o papel da aplicação: (a) arquivo gravado em `bytea` sob a oficina 2, lido no contexto da oficina 1, devolve **zero linhas** — por identificador, por varredura da tabela e pela rota de leitura; (b) o mesmo conteúdo posto em objeto grande pelo papel de teste, só dentro do teste, **é devolvido** à oficina 1. Se (b) deixar de vazar, o teste falha do mesmo jeito: o ambiente mudou e a prova de (a) deixou de valer. A saída das duas metades vai colada no relatório da sessão. | `[INVIOLÁVEL]` |
| RN-10-024 | Documento pertence a **uma marca ou um modelo, exatamente um**, da mesma oficina, com a oficina na chave (RN-10-004). O banco recusa documento sem alvo e documento com os dois. `[PREMISSA P7]` | `[INVIOLÁVEL]` |
| RN-10-025 | Título é obrigatório, não vazio sem os espaços das pontas, até 120 caracteres. Texto e arquivo são opcionais e independentes. **No máximo um arquivo por documento, e arquivo gravado não é trocado**: a aplicação não recebe `update` na tabela de conteúdo. Corrigir a foto é enviar um documento novo e arquivar o antigo. `[PREMISSA P6]` | comum |
| RN-10-026 | O texto do documento, até 10.000 caracteres, e o título são **texto puro**: exibidos como texto, com as quebras de linha, e nunca interpretados como HTML ou como marcação. | comum |
| RN-10-027 | Entram quatro tipos: **JPEG, PNG, WebP e PDF**. O tipo é apurado pela **assinatura do conteúdo** (os primeiros bytes), nunca pela extensão nem pelo tipo que o navegador declarou; o que não bate é recusado, com mensagem que diz quais tipos entram. **Não entram**: SVG e HTML (carregam script), planilha e documento de escritório (carregam macro e não abrem no celular), vídeo e áudio (tamanho), arquivo compactado, executável, e HEIC (não abre no navegador do balcão). `[PREMISSA P11]` | comum |
| RN-10-028 | **Teto por arquivo: 10.485.760 bytes (10 MB)**, inteiro. O pedido maior é recusado pelo tamanho declarado, **sem ler o corpo**; a leitura conta os bytes e desiste no pedaço que passa do teto, para o tamanho declarado que falta ou mente. Vale nos **dois** servidores por onde o arquivo passa — o do frontend, que repassa, e a API. Arquivo vazio é recusado. O banco tem o piso: `tamanho_bytes` entre 1 e o teto, e igual ao tamanho real do conteúdo. `[PREMISSA P12]` | `[INVIOLÁVEL]` |
| RN-10-029 | **Teto por oficina: 524.288.000 bytes (500 MB)**, somando `tamanho_bytes` de todos os arquivos da oficina, **arquivados inclusive** — os bytes continuam no banco e no backup. Envio que faria a soma passar do teto é recusado, com mensagem que diz quanto a oficina usa e quanto pode. A conferência e a gravação acontecem **sob uma trava por oficina, na mesma transação**: dois envios simultâneos não passam juntos do teto. `[PREMISSA P13]` | `[INVIOLÁVEL]` |
| RN-10-030 | **Listagem nunca traz conteúdo.** A coluna `conteudo` é lida por **uma consulta só** em toda a aplicação — a que devolve o arquivo de **um** documento —, e um teste afirma que não há outra. A soma da RN-10-029 lê `tamanho_bytes`, não o conteúdo. | comum |
| RN-10-031 | A rota que devolve o arquivo é autenticada, declara os papéis (RG-016) e lê sob a RLS. Documento de outra oficina e documento que não existe dão **a mesma resposta de não encontrado**, sem diferença de código, de corpo ou de mensagem. A resposta leva o tipo **gravado** (nunca um vindo do pedido), `X-Content-Type-Options: nosniff` e `Cache-Control: no-store`; o nome do arquivo na resposta é derivado do título com os caracteres de controle e de caminho retirados, e nunca é usado como caminho em disco. O conteúdo não é gravado em disco nem em cache do servidor, em nenhum dos dois servidores. | `[INVIOLÁVEL]` |
| RN-10-032 | O envio do arquivo vai como **corpo bruto**, com o tipo do próprio arquivo no cabeçalho, e leva a marca de sessão como todo pedido que grava (ADR-0026). **`multipart/form-data` é recusado**: é um dos três tipos que um formulário de outra página consegue enviar, e é contra isso que o ADR-0021 fechou a API em `application/json`. `[PREMISSA P14]` | comum |
| RN-10-033 | Mecânico e dono criam documento, enviam arquivo e editam título e texto. É o mecânico quem está debaixo do carro com o celular. `[PREMISSA P15]` | comum |
| RN-10-034 | **Apagar documento não existe, para nenhum papel**, nem o arquivo dele. Remover é arquivar, e **só o dono** arquiva e desarquiva (ADR-0020), coerente com a RN-03-010 e a RN-03-011. O arquivado sai da ficha do veículo e das listas; o dono o acha com "incluir arquivados". Para o mecânico, documento arquivado **não é encontrado nem pelo identificador**, e o arquivo dele também não. `[PREMISSA P16]` `[LACUNA-001]` | `[INVIOLÁVEL]` |
| RN-10-035 | A auditoria registra criação, envio, renomeação, arquivamento e desarquivamento, com o ID da regra e **quais campos mudaram, nunca o conteúdo**: sem título, sem texto, sem bytes do arquivo, sem nome de marca ou modelo digitado. A auditoria é só de inclusão; o que entrar nela não sai (LACUNA-001). | `[INVIOLÁVEL]` |
| RN-10-036 | A ficha do veículo mostra os documentos não arquivados **do modelo** dele e **da marca** dele, nessa ordem, pelo título. A lista de veículos procura por marca e modelo juntos: o termo digitado é comparado, por trecho, com a forma normalizada da marca seguida da do modelo, de modo que "toyota corolla", "corolla" e "toyota" continuam achando o carro como achavam no texto livre. | comum |
| RN-10-037 | Nenhuma string deste módulo é fixa no código (RG-008), inclusive a mensagem de recusa de tipo, de teto e o aviso da RN-10-021. Identificador interno de marca, modelo, motorização e documento não aparece na tela (RG-010). Arquivado, tipo de arquivo e "sem arquivo" são ditos **em texto**, nunca só por ícone ou cor (RG-011). | comum |
| RN-10-038 | A sessão de implementação **mede e cola no relatório** o pico de memória do processo da API e do servidor do frontend ao enviar e ao ler um arquivo do tamanho do teto, e com quatro leituras simultâneas. `bytea` passa inteiro pela memória, e na leitura o conteúdo existe mais de uma vez ao mesmo tempo (a forma em que o banco o entrega e o buffer). Se a medição mostrar que o teto da RN-10-028 não cabe com folga na memória contratada, **o teto desce**; a medição não é ajustada para o teto passar. | comum |

Nenhuma credencial entra por este módulo (RG-015): não há serviço externo de arquivo, chave de
armazenamento nem endereço assinado. É uma das consequências boas do ADR-0029.

### 4.5 Por que os tetos são estes

`[PREMISSA P12: 10 MB por arquivo.]` Foto de celular atual sai entre 2 e 6 MB, e passa de 8 MB só nos
modos de resolução máxima; lista de conferência escaneada em PDF fica em 1 a 3 MB. Dez megabytes
deixam a foto comum passar sem a oficina precisar aprender a reduzir imagem, e seguram o vídeo e o
manual de 300 páginas — que, de resto, não deveria estar ali. **O teto não é sobre disco:** cada
envio e cada leitura põe o arquivo inteiro na memória de dois processos, o que repassa e a API, e
alguns pedidos simultâneos se somam. A RN-10-038 existe para este número ser conferido contra a
máquina real, e não defendido.

`[PREMISSA P13: 500 MB por oficina, com o arquivado contando.]` São de cem a duzentas fotos, ou alguns
milhares de anotações com PDF leve — bem além do que três pessoas escrevem em anos. O teto existe
porque **backup e restauração incham** (ADR-0029), e incham por oficina vezes o número de oficinas:
cem oficinas no teto são 50 GB dentro do PostgreSQL. O arquivado conta porque os bytes continuam lá;
fazer o contrário daria à oficina um jeito de crescer sem limite arquivando. O custo honesto disso é
que **uma oficina que chegar ao teto não tem como liberar espaço**, já que apagar não existe — e isso
é uma lacuna, não um detalhe (§8).

### 4.6 Por que o acréscimo de uma oficina não aparece para outra

`[PREMISSA P8: não aparece, de forma nenhuma.]` O projeto nega por omissão, e aqui há motivo além do
princípio:

- **É dado de oficina.** O que uma oficina cadastra diz que carros ela atende. Uma oficina que só
  aparece com modelos de importado de luxo, ou só com kei de entrega, contou algo sobre a clientela.
- **Para mostrar, seria preciso uma leitura que atravessa oficinas** — exatamente o que a RLS estrita
  torna impossível, e o que a RG-001 existe para impedir. Não há jeito de fazer isso "só para
  nomes de modelo" sem criar o caminho por onde o resto vaza depois.
- **Erro de digitação se espalharia.** O "Corola" de uma oficina viraria sugestão em todas.

A base cresce por **curadoria nossa, a partir de fonte pública**, e chega por migração. Aproveitar o
que as oficinas digitam para enriquecer a base é possível em tese, mas é uso do dado de um cliente em
benefício dos outros: precisa de decisão do dono e de cláusula no termo de uso, e não está
especificado.

### 4.7 A migração do veículo e a LACUNA-021

A troca do §3.4 acrescenta ao veículo uma coluna obrigatória e duas chaves estrangeiras compostas.
A coluna obrigatória sem valor padrão **já falha sozinha** em tabela com linha, que é o
comportamento que a RN-10-020 pede. As chaves são outro assunto: a **LACUNA-021** registra que
acrescentar chave estrangeira composta a tabela com `FORCE ROW LEVEL SECURITY` falhou para o dono
comum na CAD-1, com a tabela povoada. Com a tabela **vazia** o resultado não foi medido.

`[LACUNA: a migração do veículo depende da LACUNA-021. A sessão de implementação mede, antes de
escrever a migração definitiva, se a chave composta entra em tabela vazia sob FORCE com dono comum,
e leva o resultado ao relatório. Não se contorna criando a restrição sem validação e dando-a por
boa: a CAD-1 já viu restrição falsamente dada por validada.]`

## 5. Cenários

```gherkin
Cenário: o mesmo modelo escrito de três jeitos é um só
  Dado a marca "Toyota" com o modelo "Corolla" nesta oficina
  Quando o balcão cadastra um veículo com marca "TOYOTA" e modelo "ｃｏｒｏｌｌａ"
  Então o veículo é gravado
  E continua existindo um único modelo "Corolla" na marca "Toyota"
  E a ficha do veículo mostra "Toyota Corolla"

Cenário: hífen e espaço não criam modelo novo
  Dado a marca "Honda" com o modelo "N-BOX" nesta oficina
  Quando o balcão cadastra um veículo com marca "Honda" e modelo "N BOX"
  Então o veículo é gravado
  E continua existindo um único modelo na marca "Honda"

Cenário: o balcão não trava por modelo que não está no catálogo
  Dado que não existe o modelo "Hijet Jumbo" na base nem nesta oficina
  Quando o mecânico cadastra um veículo com marca "Daihatsu" e modelo "Hijet Jumbo"
  Então o veículo é gravado
  E o modelo "Hijet Jumbo" passa a ser sugerido nesta oficina

Cenário: escolher sugestão da base cria a linha na oficina
  Dado que a base tem a marca "Suzuki" com o modelo "Jimny"
  E que esta oficina ainda não tem a marca "Suzuki"
  Quando o balcão cadastra um veículo escolhendo a sugestão "Suzuki" e "Jimny"
  Então a oficina passa a ter a marca "Suzuki" e o modelo "Jimny"
  E o veículo fica ligado ao modelo da oficina
  E nenhuma linha da base é alterada

Cenário: dois balcões cadastram o mesmo modelo novo ao mesmo tempo
  Dado que esta oficina não tem o modelo "Every" na marca "Suzuki"
  Quando dois cadastros de veículo com modelo "Every" são gravados simultaneamente
  Então os dois veículos são gravados
  E existe um único modelo "Every" na marca "Suzuki"

Cenário: recusar modelo que é só separador
  Quando o balcão cadastra um veículo com marca "Toyota" e modelo "・・"
  Então o cadastro é recusado

Cenário: recusar veículo sem modelo
  Quando o balcão cadastra um veículo com marca "Toyota" e sem modelo
  Então o cadastro é recusado

Cenário: motorização com vírgula e com ponto é a mesma
  Dado o modelo "Fit" com a motorização "1.5"
  Quando o balcão cadastra um veículo "Honda Fit" com motorização "1,5"
  Então o veículo é gravado
  E continua existindo uma única motorização no modelo "Fit"

Cenário: motorização de outro modelo é recusada pelo banco
  Dado a motorização "660 turbo" do modelo "N-BOX"
  Quando se grava um veículo do modelo "Fit" apontando para essa motorização
  Então a gravação é recusada

Cenário: cadastrar veículo sem motorização e sem ano
  Quando o balcão cadastra um veículo com marca "Nissan" e modelo "Note", sem motorização e sem ano
  Então o veículo é gravado

Cenário: recusar ano fracionado
  Quando o balcão grava o ano "2015,5" num veículo
  Então a gravação é recusada

Cenário: o acréscimo de uma oficina não aparece para outra
  Dado que a oficina A criou o modelo "Hijet Jumbo" na marca "Daihatsu"
  E que a base não tem esse modelo
  Quando o balcão da oficina B pede sugestão de modelo para "hijet" na marca "Daihatsu"
  Então "Hijet Jumbo" não aparece

Cenário: as duas oficinas podem ter o mesmo nome sem se enxergarem
  Dado que a oficina A criou o modelo "Hijet Jumbo" na marca "Daihatsu"
  Quando o balcão da oficina B cadastra um veículo com o modelo "Hijet Jumbo"
  Então o veículo é gravado
  E a resposta não diz que o nome já existia

Cenário: a aplicação não escreve na base
  Dado o papel da aplicação, com contexto de oficina
  Quando ele tenta inserir uma marca na base
  Então a operação falha por falta de permissão

Cenário: consulta sem contexto de oficina falha
  Dado que nenhuma oficina foi definida na unidade de trabalho
  Quando se consulta a tabela de modelo da oficina
  Então a consulta falha com erro
  E não devolve zero linhas

Cenário: mecânico não renomeia modelo
  Dado um usuário com papel de mecânico
  Quando ele tenta renomear o modelo "Corola" para "Corolla"
  Então a operação é recusada

Cenário: renomear para nome que já existe é recusado
  Dado os modelos "Corola" e "Corolla" na marca "Toyota"
  Quando o dono renomeia "Corola" para "COROLLA"
  Então a operação é recusada
  E a mensagem diz que o nome já existe nesta marca

Cenário: nome de modelo arquivado não trava o balcão nem duplica
  Dado o modelo "Probox" arquivado na marca "Toyota"
  Quando o mecânico cadastra um veículo com marca "Toyota" e modelo "probox"
  Então o veículo é gravado, ligado ao modelo que já existia
  E o modelo "Probox" continua arquivado
  E ele continua fora da sugestão

Cenário: marca arquivada não volta pela base
  Dado que a oficina adotou a marca "Mitsuoka" da base e o dono a arquivou
  Quando o balcão pede sugestão de marca para "mitsu"
  Então "Mitsuoka" não aparece, nem como linha da oficina nem como linha da base

Cenário: não existe apagar modelo
  Dado um usuário com papel de dono
  Quando ele procura como apagar um modelo
  Então não há operação de apagar
  E a única remoção oferecida é arquivar

Cenário: a busca de veículo acha por marca e modelo juntos
  Dado um veículo "Toyota Corolla"
  Quando o balcão procura por "toyota corolla" na lista de veículos
  Então o veículo aparece

Cenário: arquivo de outra oficina não volta
  Dado um documento com arquivo gravado sob a oficina 2
  Quando, no contexto da oficina 1, se lê a tabela de conteúdo pelo identificador desse documento
  Então voltam zero linhas
  E a rota de leitura responde não encontrado, igual à de um documento que não existe

Cenário: a medição do objeto grande continua acusando o vazamento
  Dado o mesmo conteúdo posto em objeto grande sob a oficina 2, só dentro do teste
  Quando, no contexto da oficina 1, se lê esse objeto grande pelo identificador dele
  Então o conteúdo da oficina 2 é devolvido
  E é por isso que objeto grande é proibido

Cenário: nenhuma migração usa objeto grande
  Quando se varrem as migrações, o código da aplicação e os tipos das colunas do banco
  Então não há função "lo_", nem "pg_largeobject", nem coluna de tipo "oid" ou "lo" em dado de oficina

Cenário: mecânico anexa foto a um modelo
  Dado um usuário com papel de mecânico
  Quando ele cria o documento "Reset da luz de óleo" no modelo "Honda Fit" e envia uma foto JPEG de 3 MB
  Então o documento é gravado com o arquivo
  E ele aparece na ficha de todo veículo "Honda Fit" desta oficina

Cenário: anotação sem arquivo
  Quando o mecânico cria o documento "Torque da roda" na marca "Toyota" só com texto
  Então o documento é gravado
  E a tela diz, em texto, que ele não tem arquivo

Cenário: recusar arquivo acima do teto sem ler
  Quando o mecânico envia um arquivo de 10.485.761 bytes
  Então o envio é recusado
  E a mensagem diz o tamanho máximo
  E nenhum byte do arquivo foi gravado

Cenário: recusar tipo disfarçado
  Quando o mecânico envia um arquivo HTML com o nome "foto.jpg" e declarado como imagem JPEG
  Então o envio é recusado
  E a mensagem diz quais tipos entram

Cenário: recusar envio como formulário
  Quando chega um envio de arquivo com tipo "multipart/form-data"
  Então o envio é recusado

Cenário: dois envios simultâneos não passam do teto da oficina
  Dado uma oficina a 8 MB do teto
  Quando dois arquivos de 5 MB são enviados simultaneamente
  Então exatamente um é gravado
  E o outro é recusado com a mensagem de espaço esgotado

Cenário: documento arquivado continua contando no teto
  Dado uma oficina no teto
  Quando o dono arquiva um documento com arquivo de 5 MB
  E o mecânico envia um arquivo de 1 MB
  Então o envio é recusado

Cenário: arquivo gravado não é trocado
  Dado um documento que já tem arquivo
  Quando se envia outro arquivo para o mesmo documento
  Então o envio é recusado
  E o arquivo original continua o mesmo

Cenário: mecânico não arquiva documento
  Dado um usuário com papel de mecânico
  Quando ele tenta arquivar um documento
  Então a operação é recusada

Cenário: mecânico não abre arquivo de documento arquivado
  Dado um documento arquivado pelo dono
  Quando o mecânico pede o arquivo dele pelo endereço que tinha guardado
  Então a resposta é não encontrado

Cenário: a tela de envio diz o que não pode ser enviado
  Quando o mecânico abre o envio de documento
  Então a tela diz, em texto, que só entra material feito pela própria oficina
  E que manual de fabricante não pode ser enviado

Cenário: a listagem não carrega arquivo
  Dado um modelo com vinte documentos com arquivo
  Quando o balcão abre a página do modelo
  Então a consulta da listagem não lê a coluna de conteúdo

Cenário: o texto do documento não vira página
  Dado um documento cujo texto é "<script>alert(1)</script>"
  Quando o mecânico abre o documento
  Então o texto aparece como foi digitado, e nada é executado
```

## 6. Telas

Balcão primeiro, celular responsivo (ADR-0023). Este módulo cria **uma** tela nova e muda três que
já existem.

| Tela | Mostra | O usuário faz | Não aparece |
| --- | --- | --- | --- |
| Cadastro e edição do veículo (DOC-03, muda) | No lugar do campo "modelo", três campos em sequência: **marca**, **modelo**, **motorização**, cada um com sugestão enquanto se digita. O ano continua onde está | Digita ou escolhe. Nome que não está na lista é aceito sem pergunta | "Cadastrar novo modelo" como passo à parte. Distinção entre sugestão da base e da oficina. Katashiki, chassi, tração, combustível. Qualquer aviso de "modelo não encontrado" |
| Ficha do veículo (DOC-03, muda) | Marca, modelo, motorização e ano numa linha só, como "Toyota Corolla 1.5 · 2015". Um bloco **"Anotações da oficina para este modelo"**, com os documentos do modelo e depois os da marca: título, e em texto se tem arquivo e de que tipo | Abre um documento; acrescenta um, já ligado ao modelo do carro | Documento arquivado. Tamanho em bytes. Miniatura. Qualquer frase sobre peça que serve (RN-10-015) |
| Lista de veículos (DOC-03, muda) | Marca e modelo juntos na coluna que hoje é "modelo" | Procura como antes (RN-10-036) | Coluna separada de motorização |
| **Marcas e modelos** (nova) | As marcas **da oficina**, e em cada uma os modelos, com a quantidade de veículos e de documentos de cada. Ao abrir marca ou modelo: os documentos dele e, no modelo, as motorizações. Para o dono, quanto do espaço de documentos a oficina já usou, em texto ("312 de 500 MB") | Abre e acrescenta documento. **O dono** renomeia, arquiva, liga "incluir arquivados" e desarquiva — marca, modelo, motorização e documento | A base inteira para navegar: só aparece o que a oficina usa. Botão de apagar, que não existe. Botão de fundir. Arquivado, para o mecânico. Identificador interno (RG-010) |
| Documento (dentro das duas anteriores) | Título, texto, e o arquivo: imagem mostrada na tela, PDF aberto pelo navegador. Arquivado dito em texto (RG-011) | Edita título e texto; envia o arquivo se ainda não há; o dono arquiva | Trocar o arquivo. Quem enviou e quando — está na auditoria, não na tela. Compartilhar, link público, enviar ao cliente (proibição 9 do `CLAUDE.md`) |

**A tela de envio diz, antes do botão, em texto:** só entra material feito pela própria oficina, e
manual de fabricante não pode ser enviado (RN-10-021). Diz também os tipos aceitos e o tamanho
máximo — antes, e não só na recusa.

**A diferença entre dono e mecânico é resolvida na consulta, no servidor**, como o DOC-03 §6 já fixa
para o cliente arquivado: marca, modelo, motorização e documento arquivados **não saem do banco**
para o mecânico. Não é máscara de tela.

*Teste de escopo.* Os três campos do cadastro são usados em todo carro novo. O bloco na ficha é onde
o documento se paga: o mecânico abre o carro que está no pátio e a anotação está lá, sem ele
procurar. A tela "Marcas e modelos" é a única que não é de toda semana para o mecânico; ela existe
porque renomear e arquivar precisam morar em algum lugar, e é por ela que o dono confere o espaço.
Não há tela de administração da base, tela de motorização à parte, nem relatório.

## 7. Saídas impressas

Nenhuma. O documento técnico é lido na tela, e quem quiser papel imprime o próprio arquivo, fora do
sistema. O PDF A4 do projeto (RG-009) é da ordem de serviço. Nada deste módulo é documento legal ou
fiscal (RG-007).

## 8. Lacunas, conflitos e premissas

### Lacunas

Nenhuma destas tem número: este documento foi escrito sem tocar em
`docs/02-estrategia/lacunas-em-aberto.md`, e cada uma precisa de uma linha lá.

- `[LACUNA-001]` **Bloqueia a gravação do primeiro arquivo real.** Foto tirada na oficina pode trazer
  placa, rosto, o 車検証 em cima da bancada — dado pessoal do cliente da oficina dentro de um `bytea`
  que **não se apaga** (RN-10-034) e que entra no backup. A retenção e a eliminação sob a APPI não
  foram decididas. Enquanto não vierem, arquivar é o mais longe que se vai.
- `[LACUNA: o conteúdo da base. Quem compila a lista de marcas e modelos, de que fonte, com que
  direito de uso, em que grafia, e com que recorte — só o que roda no Japão, kei incluído? E como ela
  é mantida quando sai modelo novo? Só o dono responde.]` **Não bloqueia a construção:** com a base
  vazia o módulo funciona igual, porque a lista aceita nome novo. Bloqueia a promessa de "já vem
  preenchido".
- `[LACUNA: reclamação sobre material enviado. Se uma oficina enviar manual de fabricante apesar da
  RN-10-021 e o titular reclamar, o que fazemos? Apagar não existe, o arquivado continua no banco e
  no backup, e não há termo de uso que diga de quem é a responsabilidade nem procedimento de
  retirada.]` Anda junto com a LACUNA-001: as duas pedem um caminho de eliminação privilegiado e
  registrado.
- `[LACUNA: oficina que chega ao teto de espaço não tem como liberar, porque o arquivado conta
  (RN-10-029) e apagar não existe.]` Depende da mesma decisão de eliminação.
- `[LACUNA: backup e restauração com arquivo dentro do banco.]` A LACUNA-013 está aberta e passa a
  incluir isto: o ADR-0029 aceitou que o backup incha, e não há ainda procedimento que diga quanto
  tempo leva restaurar com o volume no teto.
- `[LACUNA: a migração do veículo depende da LACUNA-021]` (§4.7).
- `[LACUNA: importação de planilha. A planilha de uma oficina traz "Toyota Corolla" numa coluna só.
  Como o DOC-07 separa marca de modelo — duas colunas exigidas, ou escolha na pré-visualização — é
  pergunta dele, aberta por este módulo.]` É a mesma conversão que a RN-10-020 recusa fazer em
  silêncio.
- `[LACUNA: HEIC. O celular da Apple fotografa em HEIC por padrão. Não foi medido se o navegador do
  celular converte para JPEG ao enviar por um campo que só aceita os quatro tipos. Se não converter,
  o mecânico com iPhone recebe recusa em toda foto.]` A sessão de implementação mede num aparelho real
  antes de fechar a RN-10-027.

### Conflitos

- `[CONFLITO: DOC-03 §2 e §3 vs ADR-0030]` O DOC-03 diz que `modelo` é texto livre e põe "motor"
  entre o que ninguém faz na v1. O ADR-0030, aceito depois, faz de marca, modelo e motorização um
  cadastro. O DOC-00 não fala do assunto; vale a decisão registrada. **O DOC-03 precisa ser
  atualizado** — §2, §3, RN-03-002, RN-03-012 e §6 — e não foi tocado aqui.
- `[CONFLITO: CLAUDE.md "Estado do projeto" vs ADR-0030]` O `CLAUDE.md` diz que o modelo exige "ano,
  **versão** e motorização". O ADR-0030 diz marca, modelo, ano e motorização, sem versão. Esta
  especificação segue o ADR. Se "versão" (grade, como "XEi", "Custom") era intenção do dono, é campo
  a mais e decisão nova.
- `[CONFLITO: DOC-00 §2 vs este documento]` O mapa da especificação vai até o DOC-09 e não lista o
  DOC-10, nem a sessão que o implementa no plano de sessões.
- `[CONFLITO: ADR-0021 vs RN-10-032]` O ADR-0021 fixa que rota que lê corpo só aceita
  `application/json`. Arquivo não cabe nisso sem ser codificado em texto, o que o incha em um terço
  e o põe mais uma vez na memória. A RN-10-032 propõe corpo bruto com o tipo do arquivo, que preserva
  o motivo do ADR (nenhum dos quatro tipos é enviável por formulário de outra página). **É exceção a
  uma decisão aceita e precisa ser afirmada pelo dono e registrada**; enquanto não for, é premissa.
- `[CONFLITO: contrato-de-tabelas.ts vs §3.1]` Tabela de referência sem RLS é categoria que o contrato
  não prevê (§3.1).

### Premissas, para o dono confirmar

| Nº | Premissa | Onde |
| --- | --- | --- |
| P1 | A linha adotada não guarda vínculo com a linha da base; a ponte é o nome normalizado | §3.1 |
| P2 | A base entrega marca e modelo, não motorização | §3.2 |
| P3 | Ano mora no veículo; o catálogo não guarda faixa de anos | §3.3 |
| P4 | Motorização é opcional no veículo | §3.4 |
| P5 | O texto livre `modelo` sai do veículo; a migração exige a tabela vazia e não converte | §3.4 |
| P6 | Documento é título, mais texto opcional, mais um arquivo opcional | §3.5 |
| P7 | Documento se liga a marca ou a modelo, sem recorte por motorização ou ano | §3.5 |
| P8 | O acréscimo de uma oficina não é visto por outra, de forma nenhuma | §4.6 |
| P9 | Mecânico cria marca, modelo e motorização; só o dono renomeia e arquiva | RN-10-017 |
| P10 | Digitar o nome de uma linha arquivada liga o veículo a ela, sem desarquivar | RN-10-019 |
| P11 | Entram JPEG, PNG, WebP e PDF; o resto não entra | RN-10-027 |
| P12 | Teto de 10 MB por arquivo | §4.5 |
| P13 | Teto de 500 MB por oficina, com o arquivado contando | §4.5 |
| P14 | O arquivo é enviado como corpo bruto, e não como JSON nem como formulário | RN-10-032 |
| P15 | Mecânico e dono criam documento e enviam arquivo | RN-10-033 |
| P16 | Só o dono arquiva documento; o mecânico não abre documento arquivado, nem pelo identificador | RN-10-034 |
| P17 | A base fica sem RLS e sem política, declarada no contrato de tabelas como tabela de referência só de leitura | §3.1 |
