# Oficina Japan — instruções permanentes

Sistema de gestão para oficinas mecânicas tocadas por brasileiros no Japão, em iene, com interface
**em português** (a em japonês saiu pelo ADR-0022; o que é do país fica). O diferencial é idioma,
suporte em português e entrada sem implantação — nunca lista de recursos. Responda sempre em
português do Brasil.

## Fonte da verdade

1. `docs/04-requisitos/00-documento-mestre.md` (DOC-00) rege tudo. Em conflito, ele vence.
2. A especificação está em `docs/04-requisitos` e `docs/05-arquitetura`. O mapa está no DOC-00 §2.
3. As decisões estão em `docs/03-decisoes`. Decisão não registrada não vale.
4. As lacunas estão em `docs/02-estrategia/lacunas-em-aberto.md`.
5. O design aprovado está em `docs/00-visao/design-aprovado-v1.md`.

Em uma sessão, carregue só o DOC-00, o documento do módulo e o último relatório.

## Estado do projeto

Especificação em rascunho, stack confirmada em 21/12/2026 (ADR-0015). Fundação (FND-1 e FND-2)
mesclada na `main` pelo PR #2.

**CAD-1A encerrada** em 23/12/2026 na branch `sessao/cad-1`: forma normalizada, papel do usuário,
guarda lendo o papel no banco, sessão em cookie com saída, migrações `0003`–`0006`, backend e telas
de cliente. Relatório em `docs/relatorios/SESSAO-CAD-1A-relatorio.md`. **CAD-1B encerrada** em 23/12/2026 na branch `sessao/cad-1b`, a partir da `main`: backend e telas de
veículo, migração `0007`, filtro de arquivados. Relatório em `docs/relatorios/SESSAO-CAD-1B-relatorio.md`.
**A CAD-1 está completa** — cliente e veículo.

**ADR-0027 e ADR-0028** afirmados pelo dono em 23/12/2026. A **LACUNA-023** foi fechada pelo ADR-0028.

**Próxima sessão, já decidida com o dono:** catálogo de **marcas e modelos**, com **documentos técnicos
da própria oficina** anexados — material que a oficina escreve, nunca manual de fabricante. O catálogo
vem com base entregue por nós e cada oficina acrescenta o que falta, a lista sugere mas **aceita nome
novo**, e o modelo nasce já pensando em peça e serviço, com **ano e motorização** (ADR-0030; o katashiki ficou de fora, e a consequência está escrita lá).
A especificação é o **DOC-10**, **aprovada pelo dono em 23/12/2026** com as 17 premissas. Arquivo é `bytea` sob RLS; objeto grande é
proibido (ADR-0029, com a medição do vazamento).

Os **ADR-0024, 0025 e 0026**, sobre a sessão, foram **afirmados pelo dono em 23/12/2026**. Com isso o
furo entre oficinas da revisão da CAD-1A (aba esquecida gravando na oficina de quem entrou) está
fechado por decisão aceita, e não por código de decisão pendente.

## Stack congelada (ADR-0015)

Next.js com Tailwind · NestJS em monólito modular · PostgreSQL 16 com RLS · PDF gerado no
servidor · hospedagem em região de Tóquio. Redis só se um requisito exigir.

Pedido ou prompt que cite outra tecnologia: pare, avise e espere a decisão. Não implemente.

## Proibições

1. Enfraquecer regra `[INVIOLÁVEL]` para um teste passar.
2. `USING (true)` ou `IS NULL OR` em política RLS. Negar por omissão.
3. Valor padrão ou encadeamento opcional escondendo dependência não injetada. Configuração
   ausente derruba a subida.
4. Teste pulado. Simulação de PostgreSQL em teste de integração.
5. Declarar pronto sem a saída real do comando no relatório.
6. Ponto flutuante em dinheiro, tempo de serviço ou quilometragem.
7. Exibir centavo em iene, ou tratar JPY como moeda de duas casas.
8. Emitir documento legal ou fiscal japonês, ou texto que se pareça com um.
9. Enviar mensagem automática ao cliente final da oficina enquanto a LACUNA-002 estiver aberta.
10. Gravar dado de oficina sem inquilino.
11. Recalcular linha de ordem de serviço já emitida pelo preço atual do catálogo.
12. Remover, mover ou renomear arquivo fora do escopo sem confirmação.
13. Marcar como aceita uma decisão que o dono do projeto não afirmou.
14. Rebaixar pendência a "não crítica" para encerrar uma sessão.
15. Acrescentar tela ou campo que uma oficina de três pessoas não usaria semanalmente.

## Marcadores

- `[LACUNA: descrição]`: falta informação. Pare naquele ponto, siga o resto, reporte.
- `[PREMISSA: descrição]`: suposição adotada para seguir. Precisa de confirmação.
- `[DEBITO: descrição + sessão-alvo]`: dificuldade adiada. O que bloqueia a definição de pronto
  não pode ser adiado.
- `[CONFLITO: doc §n vs doc §m]`: documentos divergem. O DOC-00 vence.

## Definição de pronto

Comandos reais com saída colada no relatório, matriz requisito → arquivo → teste, lacunas e
débitos. Duas execuções seguidas da bateria, zero pulados. Relatório em
`docs/relatorios/SESSAO-<id>-relatorio.md`. Commit em branch própria e pull request para a `main`;
o merge é do dono do projeto. Linha de comandos, fixada na sessão FND-1:

```
docker compose up -d --build --wait
pnpm build && pnpm test && pnpm test:integration
curl -f localhost:3100/health/ready
```

Antes: `.env` preenchido a partir de `.env.exemplo`, `pnpm install --frozen-lockfile` e a variável
de ambiente `TESTE_BANCO_URL_ADMIN` apontando para um superusuário do PostgreSQL 16 (o do compose:
`postgres://USUARIO:SENHA@127.0.0.1:PORTA/postgres`). A bateria roda duas vezes seguidas, sem teste
pulado. No Windows, use PowerShell 7 (ou Git Bash) e `curl.exe`.

## Modelo conforme a complexidade (ADR-0017)

| Complexidade | Modelo | Quando |
| --- | --- | --- |
| Alta | Fable 5.2 (`fable`) | Arquitetura, decisões, regra `[INVIOLÁVEL]` (RLS, aritmética de dinheiro, imposto, janela de shaken, webhook de cobrança, importação), falha que resistiu a duas tentativas |
| Média | Sonnet 5.5 (`sonnet`) | Regras comuns, telas, cadastros, i18n, testes |
| Baixa | Haiku 5.5 (`haiku`) | Texto, varredura de IDs, formatação, relatório a partir de saída pronta |

Na dúvida, a faixa mais alta. Regra `[INVIOLÁVEL]` nunca abaixo de Alta. Subir de faixa é livre e
vai para o relatório; descer no meio de sessão Alta, não. Sem o Fable disponível, tarefa Alta usa
o Opus 5.5. O relatório registra o modelo usado.

## Time de agentes

| Agente | Quando chamar |
| --- | --- |
| `arquiteto-oficina` | Arquitetura, fronteiras, tecnologia nova, revisão de desenho |
| `especialista-oficina` | Rotina da oficina, ordem de serviço, precificação de mão de obra, catálogo |
| `especialista-japao` | Shaken, imposto de consumo, APPI, idioma, hábito de pagamento japonês |
| `especialista-cobranca` | Paddle, assinatura, webhook, câmbio e NFS-e de exportação |
| `engenheiro-backend` | Módulos NestJS, banco, RLS, PDF, importador |
| `engenheiro-frontend` | Telas do balcão e do celular, i18n, PWA |
| `engenheiro-qa` | Testes, isolamento entre inquilinos, definição de pronto |
| `revisor-especificacao` | IDs, referências cruzadas, lacunas e ADRs |

## Skills

`sessao-de-implementacao` · `especificar-modulo` · `registrar-decisao` · `ordem-de-servico-e-preco`
· `aviso-de-shaken` · `assinatura-paddle` · `localizacao-iene-e-idioma` · `multiempresa-rls` ·
`importacao-idempotente` · `testes-gherkin`
