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
Permissão interna (dono × mecânico) está em aberto na LACUNA-012; enquanto isso, todo usuário do
inquilino vê todas as telas.

## Dado pessoal

Os titulares são residentes no Japão: nome, contato, veículo. Hospedagem em Tóquio (ADR-0013) e
operação conduzida do Brasil, o que caracteriza transferência internacional.

`[LACUNA-001]` APPI: exigências concretas e conteúdo da política de privacidade. Não bloqueia
construção; bloqueia divulgação ampla.

## Credenciais

Nenhuma credencial no repositório (RG-015). Chave do Paddle, do banco e do provedor de
hospedagem ficam fora, injetadas no ambiente. Ausência de configuração derruba a subida, em vez
de assumir valor padrão.
