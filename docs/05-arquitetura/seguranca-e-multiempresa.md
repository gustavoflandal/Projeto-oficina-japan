# Segurança e multiempresa

Estado: Rascunho para revisão · 20/12/2026

## Isolamento

Base única com `tenant_id` em toda tabela de dado de oficina e política RLS que **nega por
omissão** (RG-001). `USING (true)` e `IS NULL OR` são proibidos no DOC-00 §7.

O isolamento é verificado por teste de integração contra PostgreSQL real, não por disciplina de
quem escreve a consulta. A sessão FND-2 só fecha com teste que prove que o inquilino A não
enxerga linha do inquilino B em nenhuma das tabelas.

## Acesso

Autenticação herdada da fundação do portfólio (ADR-0012). Um usuário pertence a um inquilino.
Permissão interna (dono × mecânico) decidida pelo ADR-0020, com o papel na coluna
`plataforma.usuario.papel` e **lido no banco a cada pedido**, dentro da unidade de trabalho, para
que mudança de papel valha na hora.

## De onde vem, de fato, a garantia da RG-001

Apurado e medido na CAD-1 Task 3, em PostgreSQL 16. O projeto repete que "sem contexto de oficina
a consulta **falha**, não devolve conjunto vazio". É verdade, mas por **dois** motivos diferentes,
e quem souber só o primeiro pode tirar a garantia sem perceber:

| Estado da conexão | `current_setting('app.empresa_id')` devolve |
| --- | --- |
| Nova, variável nunca definida nela | **erro**: `unrecognized configuration parameter` |
| Reaproveitada do pool, depois de um `set_config(..., true)` que já foi confirmado | **texto vazio, sem erro** |
| `''::uuid`, o cast da política | **erro**: `invalid input syntax for type uuid: ""` |

Como `set_config(..., true)` é local à transação, a variável **continua existindo com valor vazio**
depois do commit. Então, na conexão reaproveitada — que é o caso comum em produção, não a exceção —
quem faz a consulta falhar **não** é a leitura estrita da variável: é o **cast para `uuid`** dentro
da política.

Consequências práticas:

1. A política RLS tem de manter o `::uuid`. Comparar como texto (`empresa_id::text = current_setting(...)`)
   passaria a devolver conjunto vazio em conexão reaproveitada, em silêncio, que é exatamente a
   falha que a RG-001 existe para impedir.
2. Código que leia a variável fora de uma política, para conferir contexto, **não pode** confiar em
   receber erro: pode receber texto vazio. Tem de comparar, como a guarda de acesso faz.
3. Teste que prove "falha sem contexto" numa conexão nova prova o primeiro motivo, não o segundo. O
   segundo só aparece em conexão que já serviu uma transação com contexto.
4. Trocar `current_setting(x)` por `current_setting(x, true)` numa consulta dessas é quase
   indistinguível pela resposta: a leitura devolve vazio e o cast, ou a comparação, falha do mesmo
   jeito. A diferença aparece só na causa do erro, não no código de resposta.

## Dado pessoal

Os titulares são residentes no Japão: nome, contato, veículo. Hospedagem em Tóquio (ADR-0013) e
operação conduzida do Brasil, o que caracteriza transferência internacional.

`[LACUNA-001]` APPI: exigências concretas e conteúdo da política de privacidade. Não bloqueia
construção; bloqueia divulgação ampla.

## Credenciais

Nenhuma credencial no repositório (RG-015). Chave do Paddle, do banco e do provedor de
hospedagem ficam fora, injetadas no ambiente. Ausência de configuração derruba a subida, em vez
de assumir valor padrão.
