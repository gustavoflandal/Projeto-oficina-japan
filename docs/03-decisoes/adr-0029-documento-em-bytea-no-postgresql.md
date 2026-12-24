# ADR-0029 — Documento técnico guardado em `bytea` no PostgreSQL, nunca em objeto grande

Estado: **Aceita** · 23/12/2026 · Afirmada pelo dono do projeto

## Contexto

O dono do projeto pediu que o sistema guarde **documentos técnicos da própria oficina** ligados a marca
e modelo — fotos, anotações, roteiros e listas de conferência que a oficina escreve. **Nunca manual de
fabricante:** material protegido hospedado por nós é exposição que o produto não precisa ter.

Guardar arquivo é tecnologia que o **ADR-0015** não previu, então a decisão de onde ele mora foi ao
dono, como o `CLAUDE.md` manda. Ele escolheu **o próprio PostgreSQL**, em vez de armazenamento de
objeto, para que a RLS proteja o arquivo com o mesmo isolamento já provado para as outras tabelas.

## A medição que decide o formato

Dentro do PostgreSQL há duas formas de guardar binário, e **elas não se comportam igual**. Medido em
23/12/2026, em PostgreSQL 16.15, com um papel de aplicação e duas oficinas:

| Tentativa, no contexto da oficina 1 | Objeto grande (`lo_get`) | `bytea` na tabela |
| --- | --- | --- |
| Ler o arquivo gravado sob a oficina 2 | **Vazou: devolveu o conteúdo** | **0 linhas, nada** |

**A RLS não alcança `pg_largeobject`.** O objeto grande é protegido pela permissão do próprio objeto,
não pela política da tabela que guarda o `oid`. Na produção, **um único papel de aplicação cria os
arquivos de todas as oficinas** — logo ele tem permissão sobre todos, e ler o arquivo de outra oficina
passa a ser uma chamada com o `oid` certo.

Pior: numa oficina só, o objeto grande **parece funcionar**. O vazamento só aparece com duas, e é
silencioso — não há erro, só o conteúdo errado voltando.

## Decisão

**Documento técnico é coluna `bytea` numa tabela com `ENABLE` e `FORCE ROW LEVEL SECURITY` e política
estrita**, igual a toda tabela de dado de oficina (`RG-001` `[INVIOLÁVEL]`).

**Objeto grande (`pg_largeobject`, `lo_*`) é proibido neste projeto**, para qualquer dado de oficina.
A proibição vale como as outras: não é preferência de desenho, é a única forma em que a garantia que o
dono comprou existe de fato.

## Consequências

- O isolamento entre oficinas vale para arquivo **pelo mesmo mecanismo** já provado para cliente e
  veículo, sem camada de autorização nova.
- **Backup e restauração incham**, e isto é o custo aceito. Precisa de teto de tamanho por arquivo e
  por oficina, definidos na especificação do módulo, e de atenção quando o volume crescer.
- `bytea` passa inteiro pela memória do servidor a cada leitura e escrita, então o teto por arquivo não
  é só sobre disco: é sobre a memória de cada pedido.
- Se um dia o volume exigir armazenamento de objeto, a troca é uma decisão nova, **e ela traz de volta
  a camada de autorização que esta decisão evita** — porque lá a RLS também não alcança.

## Para a implementação

Quem implementar **repete esta medição** com o teste de integração, contra PostgreSQL real e duas
oficinas, afirmando que o conteúdo da outra oficina não volta. É o mesmo padrão das garantias da
`RG-001`: a regra vale porque foi medida, não porque está escrita.
