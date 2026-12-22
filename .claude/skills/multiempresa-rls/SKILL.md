---
name: multiempresa-rls
description: Isolamento entre oficinas na base única. Use ao criar tabela, migração, consulta ou política de segurança, e ao testar vazamento entre inquilinos.
---

# Multiempresa e RLS

Base única para todas as oficinas (ADR-0003). O isolamento é a regra mais cara de errar: vazar
dado de uma oficina para outra encerra o produto.

## Regras

1. Toda tabela de dado de oficina tem coluna de inquilino, **não nula**, e política RLS (RG-001).
2. A política **nega por omissão**. `USING (true)` e `IS NULL OR` são proibidos pelo DOC-00 §7.
3. O inquilino vem do contexto da sessão de banco, nunca de parâmetro vindo da requisição.
4. Nenhuma consulta de negócio roda com papel que ignore RLS. Migração é a única exceção, e é
   explícita.
5. Chave estrangeira entre tabelas de oficina carrega o inquilino na restrição, para impedir
   referência cruzada entre inquilinos.
6. Consulta de dado de oficina **nunca** usa instrução preparada com nome, nem função PL/pgSQL
   chamada sem contexto de oficina (DOC-00 §7, proibição 13). Vai sempre como texto, sem nome,
   dentro da unidade de trabalho.
7. O papel da aplicação não é dono de nada. A API recusa subir com papel que seja dono do banco,
   de tabela ou de função, ou que possa criar objeto em schema da aplicação — mesmo sem
   superusuário e sem `BYPASSRLS`. `BANCO_URL` e `BANCO_URL_MIGRACAO` nunca levam o mesmo usuário.
8. Concessão também nega por omissão. A migração 0001 não deixa concessão padrão: tabela,
   sequência e função novas nascem sem acesso para a aplicação, e cada migração declara a
   concessão de cada tabela. O contrato de tabelas confere, a mais e a menos.

## Por que a regra 6 existe

A política estrita lê `current_setting('app.empresa_id')` com um argumento só, para a consulta
sem contexto **falhar**. Isso vale enquanto o PostgreSQL planeja a consulta a cada execução. Uma
instrução preparada com nome (no driver `pg`, `query({ name, text })`) e toda consulta dentro de
função PL/pgSQL guardam o plano na conexão. Conferido contra o PostgreSQL 16 na revisão ampla da
fundação (21/12/2026):

- o plano é montado numa execução **com** contexto e fica guardado;
- a mesma conexão volta ao pool e reexecuta a instrução **sem** contexto;
- se o plano guardado varre a tabela linha a linha e não há linha para testar — tabela vazia —, a
  política não chega a ser avaliada: a consulta devolve **zero linhas, sem erro**;
- o mesmo texto, sem nome, na mesma conexão, falha como deve.

Não vaza dado de outra oficina. Mas devolve vazio onde deveria haver erro, que é a falha que
passa despercebida e vira defeito em produção. Nas quatro tabelas de hoje a consulta ainda falha,
porque a coluna da oficina tem índice e a condição do índice é avaliada antes da primeira linha —
isso é escolha do planejador, não garantia. O teste `contrato-do-pool.spec.ts` acusa
`query({ name: ... })` no código da API; função PL/pgSQL que leia tabela de oficina não tem
detector, e é barrada na revisão da migração.

## Teste que fecha a sessão

Contra PostgreSQL real, nunca simulado: criar dois inquilinos, gravar dado nos dois, e provar que
cada um enxerga só o seu — **em todas as tabelas**, uma a uma, não só nas principais. Tabela nova
sem esse teste é tabela não entregue.

## Cuidado recorrente

Relatório, exportação, importador e geração de PDF são onde o isolamento costuma vazar, porque
rodam fora do caminho normal da requisição.
