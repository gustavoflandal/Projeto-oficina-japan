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

## Teste que fecha a sessão

Contra PostgreSQL real, nunca simulado: criar dois inquilinos, gravar dado nos dois, e provar que
cada um enxerga só o seu — **em todas as tabelas**, uma a uma, não só nas principais. Tabela nova
sem esse teste é tabela não entregue.

## Cuidado recorrente

Relatório, exportação, importador e geração de PDF são onde o isolamento costuma vazar, porque
rodam fora do caminho normal da requisição.
