# DOC-03 — Veículos

Estado: Rascunho para revisão · 22/12/2026

As regras globais do DOC-00 §4 valem sem repetição aqui. Decisões que regem este módulo:
ADR-0004 (veículo é entidade própria), ADR-0019 (placa), ADR-0020 (papéis).

## 1. Objetivo

Guardar o carro, porque em oficina o histórico pertence ao carro e não ao cliente: um veículo troca
de dono e o que já foi feito nele continua valendo (ADR-0004). É daqui que a ordem de serviço e o
aviso de shaken puxam o veículo.

## 2. Fora do escopo

| O quê | Quem faz |
| --- | --- |
| Quem é o dono do carro | DOC-02 |
| Serviço executado, peça trocada e valor | DOC-05 |
| Lista de vencimento por janela de 90, 60 e 30 dias, marcação e registro de aviso | DOC-06. Aqui o vencimento é só um campo do cadastro |
| Cadastro em massa por planilha | DOC-07 |
| Chassi, cor, combustível, motor, 車検証 digitalizado | Ninguém na v1. Candidato de fase posterior: a oficina de três pessoas não consulta semanalmente |

## 3. Dados que o módulo é dono

Entidade `veiculo`, com coluna de inquilino e política RLS que nega por omissão (RG-001).

| Campo | Obrigatório | Observação |
| --- | --- | --- |
| placa | sim | Chave natural dentro da oficina, comparada em forma normalizada (RN-03-002) |
| cliente | sim | Carro sem dono é carro que ninguém consegue avisar |
| modelo | sim | Texto livre: é o que o mecânico lê, como "Toyota Corolla" |
| ano | não | Inteiro |
| quilometragem | não | Inteiro, em quilômetros |
| vencimento_shaken | não | **Data**, nunca timestamp (RG-004) |
| observacao | não | Texto livre do balcão |
| arquivado | sim | Começa falso. Ver RN-03-009 |

**Chave natural: a placa, dentro da oficina.** Duas oficinas podem ter a mesma placa cadastrada —
são clientes diferentes do SaaS, e o isolamento é da RG-001.

## 4. Regras

| ID | Regra | Classificação |
| --- | --- | --- |
| RN-03-001 | Veículo pertence a uma oficina. Consulta sem contexto de oficina **falha**, não devolve zero linhas. | `[INVIOLÁVEL]` |
| RN-03-002 | A placa não se repete dentro da mesma oficina. A comparação é sobre a forma normalizada: sem espaço, sem hífen, letra latina em maiúscula e kana de meia largura convertido. `品川300あ1234` e `品川 300 あ 12-34` são a mesma placa. | `[INVIOLÁVEL]` |
| RN-03-003 | A placa é gravada como foi digitada. A forma normalizada existe para comparar e procurar, nunca para exibir. | comum |
| RN-03-004 | Placa que não se parece com placa japonesa (região em kanji + classificação de até três dígitos + um kana + número de até quatro dígitos) é gravada assim mesmo, com aviso em texto. O aviso **nunca** bloqueia (ADR-0019). | `[INVIOLÁVEL]` |
| RN-03-005 | Ano e quilometragem são inteiros. Ponto flutuante é proibido (RG-002). | `[INVIOLÁVEL]` |
| RN-03-006 | O vencimento do shaken é data em JST, nunca timestamp (RG-004). | `[INVIOLÁVEL]` |
| RN-03-007 | Vencimento no passado é aceito, e a tela mostra o veículo como vencido. O carro chega na oficina justamente com o shaken vencendo ou vencido. | comum |
| RN-03-008 | Quilometragem menor que a última gravada é aceita com aviso em texto, porque pode ser odômetro trocado ou erro de digitação. | comum |
| RN-03-009 | Veículo que tenha ordem de serviço não é apagado: é arquivado. Arquivado sai da busca e continua ligado ao histórico. | `[INVIOLÁVEL]` |
| RN-03-010 | Trocar o cliente do veículo não move o histórico: ele fica no veículo (ADR-0004). A troca fica registrada com data. | `[INVIOLÁVEL]` |
| RN-03-011 | Mecânico cadastra e edita veículo. Não arquiva e não apaga (ADR-0020). | `[INVIOLÁVEL]` |

## 5. Cenários

```gherkin
Cenário: recusar placa repetida escrita de outro jeito
  Dado um veículo com placa "品川 300 あ 12-34"
  Quando o balcão cadastra outro veículo com placa "品川300あ1234"
  Então o cadastro é recusado
  E a mensagem diz que a placa já existe nesta oficina

Cenário: aceitar placa provisória com aviso
  Quando o balcão cadastra um veículo com placa "仮 12345"
  Então o veículo é gravado
  E a tela mostra um aviso em texto de que a placa não parece japonesa

Cenário: exibir a placa como foi digitada
  Dado um veículo cadastrado com placa "品川 300 あ 12-34"
  Quando o balcão abre a ficha do veículo
  Então a placa aparece "品川 300 あ 12-34"

Cenário: aceitar shaken já vencido
  Quando o balcão cadastra um veículo com vencimento de shaken em "2026-01-15"
  Então o veículo é gravado
  E a lista mostra o veículo como vencido

Cenário: avisar quilometragem que andou para trás
  Dado um veículo com quilometragem 82000
  Quando o balcão grava quilometragem 8200
  Então o veículo é gravado
  E a tela mostra um aviso em texto sobre a quilometragem menor

Cenário: recusar quilometragem fracionada
  Quando o balcão grava quilometragem "82000,5"
  Então a gravação é recusada

Cenário: trocar o dono do carro sem perder o histórico
  Dado um veículo do cliente "Gustavo Silva" com histórico de serviço
  Quando o dono passa o veículo para o cliente "山田太郎"
  Então o histórico continua no veículo
  E a troca fica registrada com a data

Cenário: mecânico não arquiva veículo
  Dado um usuário com papel de mecânico
  Quando ele tenta arquivar um veículo
  Então a operação é recusada

Cenário: consulta sem contexto de oficina falha
  Dado que nenhuma oficina foi definida na unidade de trabalho
  Quando se consulta a tabela de veículo
  Então a consulta falha com erro
  E não devolve zero linhas
```

## 6. Telas

| Tela | Mostra | O usuário faz | Não aparece |
| --- | --- | --- | --- |
| Lista de veículos | Placa, modelo, cliente e a data do vencimento do shaken | Procura por placa, modelo ou cliente; abre a ficha; cadastra | Identificador interno (RG-010), veículo arquivado, janela de 90/60/30 dias (é DOC-06) |
| Ficha do veículo | Dados, cliente atual e o histórico de ordens de serviço | Edita, troca o dono, arquiva (só dono) | Valor de serviço enquanto a OS-1A não existir |
| Cadastro e edição | Placa, cliente, modelo, ano, quilometragem, vencimento, observação | Preenche e grava | Chassi, cor, combustível, 車検証 |

O vencimento vencido ou próximo é marcado com texto, nunca só com cor (RG-011).

## 7. Saídas impressas

Nenhuma neste módulo. O PDF A4 aparece na OS-1B (RG-009).

## 8. Lacunas

Nenhuma nova. A normalização de kana da placa (RN-03-002) usa o mesmo mecanismo da leitura do nome
do cliente (RN-02-004): vale escrever uma vez e usar nos dois.
