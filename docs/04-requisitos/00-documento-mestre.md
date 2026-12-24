# DOC-00 — Documento mestre

Estado: Rascunho para revisão · 20/12/2026

Este documento rege a especificação. Em conflito com qualquer outro documento, ele vence.

## 1. O produto

Sistema de gestão para oficinas mecânicas tocadas por brasileiros no Japão, em iene, com
interface **em português**. Visão em `docs/00-visao/visao-do-produto.md`. Design aprovado em
`docs/00-visao/design-aprovado-v1.md`.

A interface em japonês **saiu** pelo **ADR-0022**, de 22/12/2026: o dono do projeto apurou com
possíveis clientes que as oficinas atendem 99% de brasileiros. Fica tudo o que é **do país** e não
do cliente — placa com kana, normalização de largura total, data em JST, iene sem centavo —, e as
colunas de idioma ficam no banco para o dia em que o japonês voltar.

## 2. Mapa da especificação

| Doc | Módulo | Fase | Estado |
| --- | --- | --- | --- |
| DOC-01 | Fundação, inquilino, usuário e idioma | 1 | Rascunho |
| DOC-02 | Clientes | 1 | Rascunho para revisão |
| DOC-03 | Veículos | 1 | Rascunho para revisão |
| DOC-04 | Catálogo de serviços e peças | 1 | Rascunho |
| DOC-05 | Ordem de serviço e orçamento | 1 | Rascunho |
| DOC-06 | Aviso de shaken | 1 | Rascunho |
| DOC-07 | Importação de planilha | 1 | Rascunho |
| DOC-08 | Assinatura e cobrança | 1 | Rascunho |
| DOC-09 | Estoque e fornecedores | 2 | Não iniciado |
| DOC-10 | Marcas, modelos e documentos técnicos | 1 | **Aprovado** em 23/12/2026 |

Arquitetura em `docs/05-arquitetura`. Decisões em `docs/03-decisoes`. Lacunas em
`docs/02-estrategia/lacunas-em-aberto.md`.

Em uma sessão, carregue só este documento, o documento do módulo e o último relatório.

## 3. Stack

Congelada pelo ADR-0015, herdada do portfólio por consequência do ADR-0012: Next.js com Tailwind
· NestJS em monólito modular · PostgreSQL 16 com RLS · PDF gerado no servidor. Redis somente se um
requisito exigir.

Pedido ou prompt que cite outra tecnologia: pare, avise e espere a decisão. Não implemente.

## 4. Regras globais

| ID | Regra | Classificação |
| --- | --- | --- |
| RG-001 | Toda tabela de dado de oficina tem coluna de inquilino e política RLS que nega por omissão. | `[INVIOLÁVEL]` |
| RG-002 | Valor monetário é inteiro de iene. Ponto flutuante em dinheiro, tempo ou medida é proibido. | `[INVIOLÁVEL]` |
| RG-003 | Iene é moeda de zero casas decimais. Nenhuma tela, PDF ou cálculo exibe centavo. | `[INVIOLÁVEL]` |
| RG-004 | Data operacional em JST. Vencimento de shaken é data, nunca timestamp. | `[INVIOLÁVEL]` |
| RG-005 | A linha da ordem de serviço guarda o valor apurado no momento da emissão e não recalcula pelo catálogo atual. | `[INVIOLÁVEL]` |
| RG-006 | Imposto de consumo exibido com alíquota por inquilino e modo 内税 ou 外税, com regra de arredondamento explícita. | comum |
| RG-007 | O sistema não emite documento legal ou fiscal japonês, nem texto que se pareça com um. | `[INVIOLÁVEL]` |
| RG-008 | Nenhuma string de interface fixa no código. Tudo passa pelo i18n, inclusive mensagem de erro. | comum |
| RG-009 | Saída impressa é PDF A4 gerado no servidor, nunca impressão do navegador. | comum |
| RG-010 | Identificador interno não aparece para o usuário. | comum |
| RG-011 | Estado nunca é comunicado só por cor. | comum |
| RG-012 | Importação é idempotente, com pré-visualização antes de gravar e erro reportado por linha. | `[INVIOLÁVEL]` |
| RG-013 | A assinatura tem três estados: ativa, inadimplente, cancelada. Não existe estado de teste. | comum |
| RG-014 | Webhook de cobrança é verificado por assinatura e tratado de forma idempotente. | `[INVIOLÁVEL]` |
| RG-015 | Nenhuma credencial, chave ou token no repositório. | `[INVIOLÁVEL]` |
| RG-016 | Toda rota declara se é pública ou autenticada e, quando exige papel dentro da oficina, qual. Rota sem declaração é negada. O papel vem do banco a cada pedido, dentro do contexto de oficina, nunca do token. Consulta que falha é falha, nunca recusa disfarçada. | `[INVIOLÁVEL]` |

## 5. Marcadores

- `[LACUNA: descrição]`: falta informação. Pare naquele ponto, siga o resto, reporte.
- `[PREMISSA: descrição]`: suposição adotada para seguir. Precisa de confirmação.
- `[DEBITO: descrição + sessão-alvo]`: dificuldade adiada. O que bloqueia a definição de pronto
  não pode ser adiado.
- `[CONFLITO: doc §n vs doc §m]`: documentos divergem. Este documento vence.

## 6. Definição de pronto

Comandos reais, com saída anexada ao relatório, e relatório em
`docs/relatorios/SESSAO-<id>-relatorio.md` com a matriz requisito → arquivo → teste, lacunas e
débitos. Commit em branch própria e pull request; o merge é do dono do projeto.

Linha de comandos, fixada na sessão FND-1:

```
docker compose up -d --build --wait
pnpm build && pnpm test && pnpm test:integration
curl -f localhost:3100/health/ready
```

Antes: `.env` preenchido a partir de `.env.exemplo`, `pnpm install --frozen-lockfile` e a variável
de ambiente `TESTE_BANCO_URL_ADMIN` apontando para um superusuário do PostgreSQL 16 (o do compose:
`postgres://USUARIO:SENHA@127.0.0.1:PORTA/postgres`). A bateria roda duas vezes seguidas, sem teste
pulado. No Windows, use PowerShell 7 (ou Git Bash) e `curl.exe`.

## 7. Proibições

1. Enfraquecer regra `[INVIOLÁVEL]` para um teste passar.
2. `USING (true)` ou `IS NULL OR` em política RLS. Negar por omissão.
3. Valor padrão ou encadeamento opcional escondendo dependência não injetada.
4. Teste pulado. Simulação de PostgreSQL em teste de integração.
5. Declarar pronto sem a saída real do comando no relatório.
6. Ponto flutuante em dinheiro, tempo de serviço ou quilometragem.
7. Emitir documento legal japonês.
8. Enviar mensagem automática ao cliente final da oficina enquanto a LACUNA-002 estiver aberta.
9. Gravar dado de oficina sem inquilino.
10. Remover, mover ou renomear arquivo fora do escopo sem confirmação.
11. Marcar como aceita uma decisão que o dono do projeto não afirmou.
12. Rebaixar pendência a "não crítica" para encerrar uma sessão.
13. Consulta de dado de oficina por instrução preparada com nome, ou por função PL/pgSQL chamada
    sem contexto de oficina. Nos dois casos o PostgreSQL guarda o plano na conexão; reexecutado
    sem contexto, o plano guardado pode devolver **zero linhas sem erro**, em vez de falhar —
    justamente o erro que a RG-001 quer ver. Consulta de dado de oficina vai sempre como texto,
    sem nome, dentro da unidade de trabalho.
