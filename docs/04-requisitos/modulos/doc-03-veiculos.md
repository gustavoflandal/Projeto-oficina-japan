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
| Lista por janela de 90, 60 e 30 dias, marcação e registro de aviso | DOC-06. Aqui o vencimento é só um campo do cadastro, e a lista só diz se está vencido |
| Histórico de quem foi dono do carro | DOC-05. Cada ordem de serviço guarda o cliente da época; a sequência delas é o histórico de donos |
| Cadastro em massa por planilha | DOC-07 |
| Chassi, cor, combustível, motor, 車検証 digitalizado | Ninguém na v1. Candidato de fase posterior: a oficina de três pessoas não consulta semanalmente |

## 3. Dados que o módulo é dono

Entidade `veiculo`, sob a RG-001.

| Campo | Obrigatório | Observação |
| --- | --- | --- |
| placa | sim | Chave natural dentro da oficina, comparada em forma normalizada (RN-03-003) |
| cliente | sim | Carro sem dono é carro que ninguém consegue avisar (RN-03-002) |
| modelo | sim | Texto livre: é o que o mecânico lê, como "Toyota Corolla" (RN-03-002) |
| ano | não | Inteiro |
| quilometragem | não | Inteiro, em quilômetros |
| vencimento_shaken | não | **Data**, nunca timestamp (RG-004) |
| observacao | não | Texto livre do balcão |
| arquivado | sim | Começa falso. Ver RN-03-010 |

**Chave natural: a placa, dentro da oficina.** Duas oficinas podem ter a mesma placa cadastrada —
são clientes diferentes do SaaS, e o isolamento é da RG-001.

## 4. Regras

**Separador, definido por classe e não por lista.** É separador, e sai da forma normalizada de
qualquer texto deste sistema:

1. todo caractere de categoria Unicode `Pd` (traço de pontuação) — isso abrange `-`, `‐`, `‑`,
   `‒`, `–`, `—`, `―`, `－` e qualquer outro que venha a existir;
2. mais este conjunto fechado, que separa igual mas não é `Pd`: `−` (U+2212, sinal de menos
   matemático, categoria `Sm`), `・` (U+30FB, categoria `Po`) e `ー` (U+30FC, prolongador,
   categoria `Lm`).

As formas de meia largura `･` e `ｰ` caem nas anteriores pelo NFKC, que é o primeiro passo da
normalização.

**Invisível também sai, e por classe:** todo caractere de categoria Unicode `Cf` (formato — espaço de
largura zero, juntor e não-juntor, marca de ordem de byte, hífen suave, juntor de palavra) e os
**seletores de variação** (U+FE00–U+FE0F e U+E0100–U+E01EF). O NFKC não remove nenhum deles.

*Por que importa:* nome copiado de página ou de PDF vem com esses caracteres junto, e sem removê-los
`山<U+200B>田` não é achado por `山田` — o balcão jura que cadastrou o cliente e ele não aparece. Um
nome feito só de invisíveis passa a ter forma normalizada vazia, e cai na regra que já existe.

*Por que o seletor de variação vai por faixa e não por classe:* ele é categoria `Mn`, a mesma do
dakuten (`゛`), e o dakuten **carrega significado** em japonês — `か` e `が` são sons diferentes.
Remover `Mn` por classe apagaria essa diferença. A faixa é fechada e não cresce.

*Limite conhecido:* existem caracteres invisíveis classificados como **letra**, como U+3164
(preenchimento hangul). Remover letra por classe é impossível, e enumerá-las traria de volta a lista
que já falhou três vezes nesta especificação. Nome com um deles no meio não é achado pelo texto
visível. Fica registrado como residual, não como defeito.

*Por que classe e não lista:* a lista enumerada falhou três vezes seguidas na mesma semana — U+2010
e U+2212, depois U+2013 e U+2014, depois U+2015 e U+2012, este último o que o Windows japonês
produz ao converter travessão. Enumerar caractere a caractere num sistema que recebe texto de
teclado japonês, de planilha e de corretor automático é escolher descobrir o próximo em produção.

O `・` é separador porque a chapa preenche com ele o número de menos de quatro algarismos:
`品川 300 あ ・・12` e `品川 300 あ 12` são a mesma placa, e deixá-lo passar deixaria o mesmo carro
ser cadastrado duas vezes, furando a RN-03-003 por dentro.

**Forma normalizada da placa:** NFKC, depois sem espaço (de meia e de largura total), sem
separador como definido acima, com letra latina em maiúscula, e com `ヶ` (U+30F6) dobrado em `ケ`
(U+30B1).

*Por que a dobra do `ヶ`:* a cidade se escreve `袖ケ浦` com o `ケ` grande e a chapa traz `袖ヶ浦` com
o pequeno. São dois caracteres diferentes para a mesma região, as duas grafias circulam, e sem a
dobra o mesmo carro entra duas vezes. Na placa o `ケ` só aparece em nome de região — a posição do
uso é hiragana ou letra latina — então dobrar não confunde placa nenhuma.

Ao contrário da leitura do nome do cliente (RN-02-004), **hiragana e katakana não são igualados
aqui**: na placa o kana é parte do identificador, não leitura de um nome. `品川 300 あ 12-34` e
`品川300あ1234` são a mesma placa; `あ` e `ア` não são o mesmo caractere.

**Parece placa japonesa** quando tem, nesta ordem, sobre a forma normalizada:

1. nome de região: um ou mais caracteres que não sejam algarismo nem letra latina. O Ministério
   define o campo como "texto", sem restringir a escrita, e há região com katakana no meio
   (`袖ヶ浦`) e região inteira em hiragana (`なにわ`, `つくば`);
2. número de classificação: de um a três caracteres, o primeiro algarismo e os demais algarismo ou
   letra de `ACFHKLMPXY`;
3. a posição do uso: **um hiragana ou uma letra latina**. O Ministério escreve "平仮名又はローマ字";
   placa de letra existe. Hiragana `お`, `し`, `へ` e `ん` não são usados;
4. número: de um a quatro algarismos.

Fonte: Ministério da Terra, Infraestrutura, Transportes e Turismo, "自動車のナンバープレートの表示
について".

A heurística erra para o lado de aceitar. Avisar à toa em placa válida atrapalha a oficina todo
dia; deixar passar uma placa torta custa um aviso que não apareceu.

| ID | Regra | Classificação |
| --- | --- | --- |
| RN-03-001 | Veículo pertence a uma oficina, sob a RG-001 e a proibição 13 do DOC-00 §7: consulta sem contexto de oficina falha. | `[INVIOLÁVEL]` |
| RN-03-002 | Placa, cliente e modelo são obrigatórios. Placa e modelo não ficam vazios depois de retirados os espaços das pontas, e a placa é recusada também quando a **forma normalizada** fica vazia — valor só de separadores, como `・・` ou `-`, que de outro modo entraria no índice único como texto vazio. | comum |
| RN-03-003 | A placa não se repete dentro da mesma oficina, comparada pela forma normalizada. A placa de veículo arquivado **continua ocupada**: cadastrar o mesmo carro de novo partiria o histórico, e desarquivar é o caminho. | `[INVIOLÁVEL]` |
| RN-03-004 | A placa é gravada e exibida como foi digitada. A forma normalizada existe para comparar e procurar, nunca para exibir. | comum |
| RN-03-005 | Placa que não parece placa japonesa é gravada assim mesmo, com aviso em texto. O aviso **nunca** bloqueia (ADR-0019). | `[INVIOLÁVEL]` |
| RN-03-006 | Ano e quilometragem são inteiros, sob a RG-002. | `[INVIOLÁVEL]` |
| RN-03-007 | O vencimento do shaken é data em JST, sob a RG-004. | `[INVIOLÁVEL]` |
| RN-03-008 | Vencido é o vencimento **anterior** à data de hoje em JST. O que vence hoje não está vencido. Vencimento no passado é aceito no cadastro: o carro chega na oficina justamente com o shaken vencendo ou vencido. | comum |
| RN-03-009 | Quilometragem menor que a última gravada é aceita com aviso em texto, porque pode ser odômetro trocado ou erro de digitação. | comum |
| RN-03-010 | **Apagar veículo não existe na v1, para nenhum papel.** Remover da operação é arquivar, e o arquivado sai da busca e continua ligado ao histórico. **O dono acha o arquivado ligando "incluir arquivados" na lista, e desarquiva dali (ADR-0028)**; o mecânico não o recebe em lista nem em busca, nem pedindo. `[PREMISSA: há um caminho por identificador, e ele não foi afirmado pelo dono do projeto. Quem tenta cadastrar a placa de um veículo arquivado recebe `VEI_PLACA_DE_ARQUIVADO` com o identificador do veículo, e a ficha abre por identificador para os dois papéis. É simétrico à RN-02-014 do cliente — quem chega pelo carro que está no pátio precisa saber dele — e exige já conhecer a placa. Ou a ressalva é afirmada aqui, ou o identificador sai da recusa para o mecânico.]` `[LACUNA-001]` | `[INVIOLÁVEL]` |
| RN-03-011 | Só o dono arquiva e desarquiva veículo (ADR-0020). | `[INVIOLÁVEL]` |
| RN-03-012 | Mecânico cadastra e edita veículo, inclusive trocar o cliente. | comum |
| RN-03-013 | Trocar o cliente do veículo não move o histórico: ele fica no veículo (ADR-0004). | `[INVIOLÁVEL]` |

## 5. Cenários

```gherkin
Cenário: recusar placa repetida escrita de outro jeito
  Dado um veículo com placa "品川 300 あ 12-34"
  Quando o balcão cadastra outro veículo com placa "品川300あ1234"
  Então o cadastro é recusado
  E a mensagem diz que a placa já existe nesta oficina

Cenário: placa de veículo arquivado continua ocupada
  Dado um veículo arquivado com placa "品川 300 あ 12-34"
  Quando o balcão cadastra um veículo com a mesma placa
  Então o cadastro é recusado
  E a mensagem indica que existe veículo arquivado com essa placa

Cenário: aceitar placa de região em hiragana sem avisar
  Quando o balcão cadastra um veículo com placa "なにわ 500 た 12-34"
  Então o veículo é gravado
  E nenhum aviso de placa aparece

Cenário: aceitar classificação com letra sem avisar
  Quando o balcão cadastra um veículo com placa "品川 3A0 さ 1234"
  Então o veículo é gravado
  E nenhum aviso de placa aparece

Cenário: número preenchido com ponto é a mesma placa
  Dado um veículo com placa "品川 300 あ 12"
  Quando o balcão cadastra outro veículo com placa "品川 300 あ ・・12"
  Então o cadastro é recusado
  E a mensagem diz que a placa já existe nesta oficina

Cenário: recusar placa que é só separador
  Quando o balcão cadastra um veículo com placa "・・"
  Então o cadastro é recusado

Cenário: as duas grafias de 袖ケ浦 são a mesma placa
  Dado um veículo com placa "袖ヶ浦 300 さ 12-34"
  Quando o balcão cadastra outro veículo com placa "袖ケ浦 300 さ 12-34"
  Então o cadastro é recusado
  E a mensagem diz que a placa já existe nesta oficina

Cenário: travessão do teclado japonês não cria placa nova
  Dado um veículo com placa "品川 300 あ 12-34"
  Quando o balcão cadastra outro veículo com placa "品川300あ12―34"
  Então o cadastro é recusado

Cenário: aceitar região com katakana no meio sem avisar
  Quando o balcão cadastra um veículo com placa "袖ヶ浦 300 さ 12-34"
  Então o veículo é gravado
  E nenhum aviso de placa aparece

Cenário: aceitar letra latina na posição do uso sem avisar
  Quando o balcão cadastra um veículo com placa "横浜 300 Y 12-34"
  Então o veículo é gravado
  E nenhum aviso de placa aparece

Cenário: aceitar placa provisória com aviso
  Quando o balcão cadastra um veículo com placa "仮 12345"
  Então o veículo é gravado
  E a tela mostra um aviso em texto de que a placa não parece japonesa

Cenário: exibir a placa como foi digitada
  Dado um veículo cadastrado com placa "品川 300 あ 12-34"
  Quando o balcão abre a ficha do veículo
  Então a placa aparece "品川 300 あ 12-34"

Cenário: recusar veículo sem cliente
  Quando o balcão cadastra um veículo sem cliente
  Então o cadastro é recusado

Cenário: shaken que vence hoje não está vencido
  Dado um veículo com vencimento de shaken na data de hoje em JST
  Quando o balcão abre a lista de veículos
  Então o veículo não aparece como vencido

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
  Quando o mecânico passa o veículo para o cliente "山田太郎"
  Então o histórico continua no veículo

Cenário: não existe apagar veículo
  Dado um usuário com papel de dono
  Quando ele procura como apagar um veículo
  Então não há operação de apagar
  E a única remoção oferecida é arquivar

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
| Lista de veículos | Placa, modelo, cliente e a data do vencimento do shaken, com "vencido" em texto quando for o caso. **Para o mecânico, cliente arquivado aparece como arquivado, sem o nome e sem o identificador (ADR-0027)** — o nome vem ao abrir o veículo. **O dono pode ligar "incluir arquivados"**, e eles vêm marcados em texto (ADR-0028) | Procura por placa, modelo ou cliente; abre a ficha; cadastra; **o dono inclui arquivados e desarquiva dali** | Identificador interno (RG-010), **veículo arquivado para o mecânico, nem pedindo**, janela de 90/60/30 dias (é DOC-06) |
| Ficha do veículo | Dados, cliente atual e o histórico de ordens de serviço | Edita, troca o dono, arquiva (só dono) | Valor de serviço enquanto a OS-1A não existir. Botão de apagar, que não existe (RN-03-010) |
| Cadastro e edição | Placa, cliente, modelo, ano, quilometragem, vencimento, observação | Preenche e grava | Chassi, cor, combustível, 車検証 |

O vencido é marcado com texto, nunca só com cor (RG-011).

**A lista tem duas formas, conforme o papel (ADR-0027).** Para o **dono**, o cliente aparece com nome e
identificador, arquivado ou não. Para o **mecânico**, o cliente arquivado aparece **marcado como
arquivado, sem nome e sem identificador** — ele vê que o carro tem dono arquivado, e não quem é. **Ao
abrir o veículo, o nome vem para os dois papéis**, porque aí o acesso é pelo identificador e vale a
RN-02-014: quem chega pelo carro que está no pátio precisa saber de quem ele é.

A diferença é resolvida **na consulta, no servidor** — o nome do cliente arquivado não sai do banco
para o mecânico. **Não é máscara de tela.** Esconder na tela protegeria só quem não sabe olhar a
resposta.

## 7. Saídas impressas

Nenhuma neste módulo. O PDF A4 aparece na OS-1B (RG-009).

## 8. Lacunas

- `[LACUNA-001]` **Bloqueia a gravação do primeiro dado real deste cadastro.** Placa é dado que
  identifica o cliente da oficina, e a retenção e a eliminação sob a APPI ainda não foram
  decididas. Enquanto não vierem, arquivar é o mais longe que se vai (RN-03-010).
