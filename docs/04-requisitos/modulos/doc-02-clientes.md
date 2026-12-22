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
| Endereço do cliente | Ninguém na v1. Candidato de fase posterior: a oficina não usa semanalmente, e a RG-007 impede o uso que o justificaria |

## 3. Dados que o módulo é dono

Entidade `cliente`, com coluna de inquilino e política RLS que nega por omissão (RG-001).

| Campo | Obrigatório | Observação |
| --- | --- | --- |
| nome | sim | Qualquer escrita: latino, kanji ou kana |
| leitura | não | Só kana. É por ela que se ordena e se procura o cliente japonês (ADR-0018) |
| telefone | não | Guardado como digitado |
| observacao | não | Texto livre do balcão |
| arquivado | sim | Começa falso. Ver RN-02-007 |

**Chave natural: não existe.** Dois clientes podem ter o mesmo nome, e parentes dividem telefone.
Em vez de impor unicidade que a realidade quebra, o cadastro mostra quem já existe e parece ser a
mesma pessoa (RN-02-009).

## 4. Regras

| ID | Regra | Classificação |
| --- | --- | --- |
| RN-02-001 | Cliente pertence a uma oficina. Consulta sem contexto de oficina **falha**, não devolve zero linhas. | `[INVIOLÁVEL]` |
| RN-02-002 | Nome é obrigatório e não pode ficar vazio depois de retirados os espaços das pontas. Aceita qualquer escrita. | comum |
| RN-02-003 | Leitura é opcional. Preenchida, aceita só kana: hiragana, katakana, o prolongador `ー` e espaço. Kanji e alfabeto latino são recusados, com mensagem que diz o porquê. | comum |
| RN-02-004 | A busca por nome encontra o cliente pelo nome **e** pela leitura, tratando hiragana, katakana e kana de meia largura como a mesma coisa. | comum |
| RN-02-005 | A lista ordena pela leitura quando ela existe e pelo nome quando não existe. | comum |
| RN-02-006 | A busca por telefone ignora hífen, espaço e parênteses dos dois lados da comparação. | comum |
| RN-02-007 | Cliente que tenha veículo ou ordem de serviço não é apagado: é arquivado. Arquivado sai da busca do balcão e continua ligado ao histórico. | `[INVIOLÁVEL]` |
| RN-02-008 | Mecânico cadastra e edita cliente. Não arquiva e não apaga (ADR-0020). | `[INVIOLÁVEL]` |
| RN-02-009 | Ao cadastrar, a tela mostra os clientes existentes que casam com o nome, a leitura ou o telefone digitados. É aviso, não bloqueio. | comum |
| RN-02-010 | Eliminação definitiva de cliente não existe na v1. `[LACUNA-001]` | comum |

## 5. Cenários

```gherkin
Cenário: achar cliente japonês digitando hiragana
  Dado um cliente chamado "山田太郎" com leitura "ヤマダタロウ"
  Quando o balcão procura por "やまだ"
  Então o cliente "山田太郎" aparece no resultado

Cenário: achar cliente brasileiro pelo nome
  Dado um cliente chamado "Gustavo Silva" sem leitura
  Quando o balcão procura por "silva"
  Então o cliente "Gustavo Silva" aparece no resultado

Cenário: recusar leitura escrita em kanji
  Quando o balcão cadastra um cliente com nome "山田太郎" e leitura "山田"
  Então o cadastro é recusado
  E a mensagem diz que a leitura aceita só kana

Cenário: ordenar pela leitura quando ela existe
  Dado um cliente "山田太郎" com leitura "ヤマダタロウ"
  E um cliente "鈴木一郎" com leitura "スズキイチロウ"
  Quando o balcão abre a lista de clientes
  Então "鈴木一郎" aparece antes de "山田太郎"

Cenário: achar cliente pelo telefone digitado de outro jeito
  Dado um cliente com telefone "090-1234-5678"
  Quando o balcão procura por "09012345678"
  Então o cliente aparece no resultado

Cenário: avisar de possível duplicata sem impedir
  Dado um cliente chamado "Gustavo Silva" com telefone "090-1234-5678"
  Quando o balcão começa a cadastrar outro cliente com o mesmo telefone
  Então a tela mostra o cliente que já existe
  E o cadastro continua possível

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
| Ficha do cliente | Dados do cliente e os veículos dele | Edita, cadastra veículo, arquiva (só dono) | Valor, faturamento e qualquer dinheiro — isso é DOC-05 |
| Cadastro e edição | Nome, leitura, telefone, observação | Preenche e grava | Endereço, situação de crédito, campo de idioma |

A lista de clientes é a primeira tela depois da entrada.

## 7. Saídas impressas

Nenhuma neste módulo. O PDF A4 aparece na OS-1B (RG-009).

## 8. Lacunas

- `[LACUNA-001]` Eliminação definitiva depende da decisão de retenção sob a APPI. Enquanto não
  vier, arquivar é o mais longe que se vai (RN-02-010).
- `[LACUNA-003]` Confirmar com oficina real se o telefone basta como contato, ou se o aviso de
  shaken vai precisar de outro canal gravado aqui.
