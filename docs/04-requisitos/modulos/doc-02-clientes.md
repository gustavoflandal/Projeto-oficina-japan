# DOC-02 — Clientes

Estado: Rascunho para revisão · 22/12/2026

As regras globais do DOC-00 §4 valem sem repetição aqui. Decisões que regem este módulo:
ADR-0004 (veículo é entidade própria), ADR-0018 (nome e leitura), ADR-0020 (papéis).

## 1. Objetivo

Guardar quem a oficina atende, de modo que o balcão ache o cliente em segundos e que veículo e
ordem de serviço se liguem a ele. Usado pelo dono e pelo mecânico, todo dia, com o carro na
frente e o cliente esperando.

## 2. Fora do escopo

| O quê | Quem faz |
| --- | --- |
| Veículo, placa e histórico do carro | DOC-03. Veículo é cadastro próprio ligado por relação (ADR-0004) |
| Serviço executado, valor e pagamento | DOC-05 |
| Aviso de vencimento e texto da mensagem | DOC-06 |
| Cadastro em massa por planilha | DOC-07 |
| Usuário que entra no sistema | DOC-01. O cliente da oficina não entra no sistema |
| Endereço do cliente | Ninguém na v1. Candidato de fase posterior: a oficina não consulta semanalmente, e o que exigiria endereço é a papelada japonesa do veículo, que este sistema não produz (RG-007) |

## 3. Dados que o módulo é dono

Entidade `cliente`, sob a RG-001.

| Campo | Obrigatório | Observação |
| --- | --- | --- |
| nome | sim | Qualquer escrita: latino, kanji ou kana |
| leitura | não | Só kana. É por ela que se ordena e se procura o cliente japonês (ADR-0018) |
| telefone | não | Guardado como digitado |
| observacao | não | Texto livre do balcão |
| arquivado | sim | Começa falso. Ver RN-02-008 |

**Chave natural: não existe.** Dois clientes podem ter o mesmo nome, e parentes dividem telefone.
Em vez de impor unicidade que a realidade quebra, o cadastro mostra quem já existe e parece ser a
mesma pessoa (RN-02-011).

## 4. Regras

Forma de busca: a **forma normalizada** de um texto é o texto depois do NFKC, sem espaço (de meia
e de largura total), sem separador como o DOC-03 §4 define por classe, com letra latina em
maiúscula, `ヶ` dobrado em `ケ`, hiragana convertido para katakana e **invisível removido**, também
pela definição do DOC-03 §4. Vale para nome, leitura e
telefone, e é usada só para comparar, procurar e ordenar.

| ID | Regra | Classificação |
| --- | --- | --- |
| RN-02-001 | Cliente pertence a uma oficina, sob a RG-001 e a proibição 13 do DOC-00 §7: consulta sem contexto de oficina falha. | `[INVIOLÁVEL]` |
| RN-02-002 | Nome é obrigatório e não fica vazio depois de retirados os espaços das pontas, inclusive espaço de largura total. É recusado também quando a **forma normalizada** fica vazia — valor só de separadores, como `ー` ou `-`, que não nomeia ninguém e não tem como ser ordenado (RN-02-005). Aceita qualquer escrita. | comum |
| RN-02-003 | Leitura é opcional. Preenchida, aceita só kana: hiragana, katakana de meia e de largura total, o prolongador `ー`, o separador `・` e espaço. Kanji e alfabeto latino são recusados, com mensagem que diz o porquê. A conferência da escrita acontece **depois de removido o invisível** (DOC-03 §4): leitura colada de uma página traz largura zero junto, e recusá-la dizendo "aceita só kana" diante de texto que parece só kana não ajuda ninguém a consertar. A leitura é recusada também quando a **forma normalizada** fica vazia — valor só de separadores, como `ー` ou `・・`, que não é leitura de nada. | comum |
| RN-02-004 | A busca por nome casa trecho, não só começo, e procura no nome **e** na leitura, comparando pela forma normalizada. Quem digita `やまだ` acha quem está gravado como `ヤマダタロウ`. | comum |
| RN-02-004a | Termo de busca cuja forma normalizada fica vazia — vazio, só espaço, ou só separadores como `ー` — é tratado como busca ausente: a lista sai sem filtro, e o aviso de duplicata da RN-02-011 não mostra ninguém. Nunca vira `LIKE '%%'` casando a oficina inteira por acidente. | comum |
| RN-02-005 | A lista ordena pela forma normalizada da leitura quando ela **não é vazia**, e pela do nome quando é vazia ou ausente, com ordenação binária do banco sobre essa forma, para dar o mesmo resultado em qualquer máquina. Nunca se ordena por texto vazio. | comum |
| RN-02-006 | A busca por telefone compara pela forma normalizada, descartando também parênteses. Os separadores já saem da forma normalizada de todo texto, por classe, como o DOC-03 §4 define. O `ー` entra porque é o que sai do teclado japonês quando se digita hífen. O telefone é recusado quando a forma normalizada fica vazia — valor só de separadores não disca e não se procura. | comum |
| RN-02-007 | **Apagar cliente não existe na v1, para nenhum papel.** Remover da operação é arquivar. `[LACUNA-001]` | `[INVIOLÁVEL]` |
| RN-02-008 | Cliente arquivado sai da busca e da lista do balcão e continua ligado aos veículos e ao histórico. | `[INVIOLÁVEL]` |
| RN-02-009 | Só o dono arquiva e desarquiva cliente (ADR-0020). | `[INVIOLÁVEL]` |
| RN-02-010 | Mecânico cadastra e edita cliente. | comum |
| RN-02-011 | Ao cadastrar, a tela mostra os clientes existentes cuja forma normalizada de nome, leitura ou telefone seja **igual** à digitada. Igualdade, não trecho: por trecho, meia oficina viraria possível duplicata. É aviso, não bloqueio. | comum |
| RN-02-012 | A lista devolve no máximo 200 clientes e diz quando houve corte. Oficina que importar planilha (DOC-07) passa de 200 no primeiro dia, e lista sem teto trava o balcão. | comum |
| RN-02-013 | **Na busca e na lista**, só o dono pode incluir arquivados, e eles vêm marcados em texto. Sem isso, arquivar não teria volta: desarquivar existe e não haveria como achar quem desarquivar. O mecânico não recebe arquivado em busca nem em lista, nem pedindo. | `[INVIOLÁVEL]` |
| RN-02-014 | **Cliente alcançado pelo identificador abre para qualquer papel, arquivado ou não**, marcado em texto, e o mecânico pode editá-lo (RN-02-010). Arquivar tira da rotina do balcão, não esconde do mecânico: quem chega à ficha pelo veículo que está no pátio precisa saber de quem é o carro. | comum |

## 5. Cenários

```gherkin
Cenário: achar cliente japonês digitando hiragana
  Dado um cliente chamado "山田太郎" com leitura "ヤマダタロウ"
  Quando o balcão procura por "やまだ"
  Então o cliente "山田太郎" aparece no resultado

Cenário: achar cliente brasileiro por trecho do nome
  Dado um cliente chamado "Gustavo Silva" sem leitura
  Quando o balcão procura por "silva"
  Então o cliente "Gustavo Silva" aparece no resultado

Cenário: recusar cadastro sem nome
  Quando o balcão cadastra um cliente com nome "　" (só espaço de largura total)
  Então o cadastro é recusado
  E a mensagem diz que o nome é obrigatório

Cenário: recusar nome que é só separador
  Quando o balcão cadastra um cliente com nome "ー"
  Então o cadastro é recusado

Cenário: recusar leitura escrita em kanji
  Quando o balcão cadastra um cliente com nome "山田太郎" e leitura "山田"
  Então o cadastro é recusado
  E a mensagem diz que a leitura aceita só kana

Cenário: recusar leitura que é só separador
  Quando o balcão cadastra um cliente com nome "山田太郎" e leitura "ー"
  Então o cadastro é recusado

Cenário: aceitar leitura de nome estrangeiro com separador
  Quando o balcão cadastra um cliente com nome "Gustavo Silva" e leitura "グスタボ・シルバ"
  Então o cliente é gravado

Cenário: ordenar pela leitura quando ela existe
  Dado um cliente "山田太郎" com leitura "ヤマダタロウ"
  E um cliente "鈴木一郎" com leitura "スズキイチロウ"
  Quando o balcão abre a lista de clientes
  Então "鈴木一郎" aparece antes de "山田太郎"

Cenário: achar cliente pelo telefone digitado de outro jeito
  Dado um cliente com telefone "090-1234-5678"
  Quando o balcão procura por "09012345678"
  Então o cliente aparece no resultado

Cenário: busca que vira vazia não casa a oficina inteira
  Dado que a oficina tem três clientes
  Quando o balcão procura por "ー"
  Então a lista sai sem filtro, como se nada tivesse sido procurado
  E nenhum aviso de duplicata aparece

Cenário: avisar de possível duplicata sem impedir
  Dado um cliente chamado "Gustavo Silva" com telefone "090-1234-5678"
  Quando o balcão começa a cadastrar outro cliente com o mesmo telefone
  Então a tela mostra o cliente que já existe
  E o cadastro continua possível

Cenário: recusar telefone que é só separador
  Quando o balcão cadastra um cliente com telefone "ー"
  Então o cadastro é recusado

Cenário: a lista corta em 200 e avisa
  Dado que a oficina tem 250 clientes
  Quando o balcão abre a lista
  Então vêm 200 clientes
  E a resposta diz que houve corte

Cenário: o dono acha cliente arquivado para desarquivar
  Dado um cliente arquivado
  Quando o dono procura incluindo arquivados
  Então o cliente aparece marcado como arquivado
  E o dono consegue desarquivá-lo

Cenário: o mecânico não recebe arquivado nem pedindo
  Dado um cliente arquivado
  Quando o mecânico procura incluindo arquivados
  Então o cliente arquivado não aparece

Cenário: o mecânico abre a ficha do cliente arquivado do carro no pátio
  Dado um veículo cujo cliente está arquivado
  Quando o mecânico abre a ficha desse cliente pelo veículo
  Então a ficha abre marcada como arquivada
  E o mecânico consegue corrigir o telefone dela

Cenário: não existe apagar cliente
  Dado um usuário com papel de dono
  Quando ele procura como apagar um cliente
  Então não há operação de apagar
  E a única remoção oferecida é arquivar

Cenário: mecânico cadastra e edita cliente
  Dado um usuário com papel de mecânico
  Quando ele cadastra um cliente e depois corrige o telefone dele
  Então as duas operações são aceitas

Cenário: mecânico não arquiva cliente
  Dado um usuário com papel de mecânico
  Quando ele tenta arquivar um cliente
  Então a operação é recusada
  E o cliente continua ativo

Cenário: arquivar cliente que tem veículo
  Dado um cliente com um veículo cadastrado
  Quando o dono arquiva o cliente
  Então o cliente sai da busca do balcão
  E o veículo continua ligado a ele

Cenário: consulta sem contexto de oficina falha
  Dado que nenhuma oficina foi definida na unidade de trabalho
  Quando se consulta a tabela de cliente
  Então a consulta falha com erro
  E não devolve zero linhas
```

## 6. Telas

| Tela | Mostra | O usuário faz | Não aparece |
| --- | --- | --- | --- |
| Lista de clientes | Nome, leitura, telefone e quantos veículos tem | Procura, abre a ficha, cadastra | Identificador interno (RG-010), cliente arquivado |
| Ficha do cliente | Dados do cliente e os veículos dele | Edita, cadastra veículo, arquiva (só dono) | Valor, faturamento e qualquer dinheiro — isso é DOC-05. Botão de apagar, que não existe (RN-02-007) |
| Cadastro e edição | Nome, leitura, telefone, observação | Preenche e grava | Endereço, situação de crédito, campo de idioma |

O aviso de duplicata (RN-02-011) manda nome, leitura e telefone ao servidor **no corpo do pedido,
nunca na trilha**: dado pessoal em endereço fica em registro de proxy, e a LACUNA-001 está aberta.

A tela **Início** de `telas-e-navegacao.md` mostra shaken vencendo e OS abertas, e depende do
DOC-05 e do DOC-06. Enquanto ela não existir, a entrada leva à lista de clientes.

## 7. Saídas impressas

Nenhuma neste módulo. O PDF A4 aparece na OS-1B (RG-009).

## 8. Lacunas

- `[LACUNA-001]` **Bloqueia a gravação do primeiro dado real deste cadastro.** Nome e telefone de
  cliente são dado pessoal sob a APPI, e a retenção e a eliminação ainda não foram decididas.
  Enquanto não vierem, arquivar é o mais longe que se vai (RN-02-007), e a oficina-piloto não
  recebe dado real de cliente.
- `[LACUNA-019]` Se o telefone basta como contato, ou se o aviso de shaken vai precisar de outro
  canal gravado aqui (LINE, email).
