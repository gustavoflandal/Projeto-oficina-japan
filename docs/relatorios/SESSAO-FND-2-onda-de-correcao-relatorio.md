# FND-1 e FND-2 — onda de correção da revisão ampla

**Data:** 22/12/2026 (JST) · **Branch:** `sessao/fnd-1` · **Modelo:** Fable 5.2 (faixa Alta, ADR-0017:
RLS, fuso, credencial e migração são regra `[INVIOLÁVEL]`)

Este documento registra o que a revisão do branch inteiro levantou e como foi fechado, antes de a
`main` virar a base das próximas sessões. O diário de execução não é versionado; o que precisa
sobreviver ao merge está aqui, nas lacunas e nos marcadores `[DEBITO]` do código.

## O que foi corrigido

| # | Achado | Regra | Onde ficou | Teste |
| --- | --- | --- | --- | --- |
| 1 | A API subia com o dono (comum) das tabelas em `BANCO_URL`: trunca, desliga o `FORCE`, lê `usuario_login` | RG-001 | `src/banco/privilegio-do-papel.ts` | `subida-da-api.spec.ts` › Dono de objeto na subida |
| 2 | Sessão do banco no fuso do servidor: `current_date` um dia atrás entre 0h e 9h de Tóquio | RG-004 | `migracoes/0001`, `src/banco/fuso-da-sessao.ts`, `src/infra/infra.module.ts` | `subida-da-api.spec.ts` › Fuso da sessão do banco |
| 3 | O repasse da entrada lia o corpo inteiro antes do teto, em rota sem autenticação | — | `apps/frontend/src/servidor/repassar-entrada.ts` | `repassar-entrada.spec.ts` › teto do corpo |
| 3b | Corpo acima do teto na API saía como 500 com pilha | — | `src/comum/erro.ts` | `erro.spec.ts`, `subida-da-api.spec.ts` |
| 4 | Senha do papel em claro no DDL, gravada no log do servidor quando o comando falhava | RG-015 | `src/banco/verificador-scram.ts`, `src/banco/migrar.ts` | `verificador-scram.spec.ts`, `migracoes.spec.ts` |
| 5 | Nada impedia módulo novo de injetar o pool | RG-001 | `src/infra/contrato-do-pool.spec.ts` | o próprio |
| 6 | Janela do `57P01` na derrubada do banco de teste | — | `test/integracao/apoio/banco-de-teste.ts` | `banco-de-teste.spec.ts` |
| 7 | Detector de RG-008 cego a propriedade de componente, `&&` e constante | RG-008 | `apps/frontend/src/sem-texto-fixo.spec.ts` | o próprio |
| 8 | Concessão padrão em toda tabela nova | RG-001 | `migracoes/0001`, `migracoes/0002` | `migracoes.spec.ts`, `contrato-de-tabelas.spec.ts` |
| 9 | `alterado_em` nunca mudava | — | `migracoes/0002` (gatilho `marcar_alteracao`) | `isolamento-das-tabelas.spec.ts`, `contrato-de-tabelas.spec.ts` |
| 10 | Correlação escolhida pelo cliente ia para a auditoria como veio | — | `src/comum/correlacao.ts` (prefixo `ext-`) | `correlacao.spec.ts` |
| 11 | O código de correlação não chegava à tela | RG-010 | repasse, `entrada/entrar.ts`, `app/entrar/tela-de-entrada.tsx` | `entrar.spec.ts`, `tela-de-entrada.spec.tsx` |
| 12 | Arquivos com modo `100755` | — | índice do git | `test/arquivos-do-repositorio.spec.ts` |

## Decisões tomadas nesta onda, para o dono confirmar

- `[PREMISSA: o fuso também é fixado no banco]` A revisão pediu o fuso na conexão e a conferência
  na subida. A migração 0001 passou a fazer também `ALTER DATABASE ... SET timezone`, para que
  migrador, worker e `psql` caiam em JST sem depender do cliente. São três camadas.
- `[PREMISSA: funções novas sem EXECUTE para PUBLIC]` Ao inverter a concessão padrão das tabelas, a
  0001 passou a retirar também o `EXECUTE` que o PostgreSQL dá a `PUBLIC` em função nova. Efeito
  colateral a conhecer: função de extensão instalada pelo migrador nasce sem acesso para a
  aplicação, e precisa de concessão explícita.
- `[PREMISSA: alterado_em fica, com gatilho]` Em vez de remover a coluna. O gatilho custa uma função
  e três linhas por tabela, e a coluna passa a servir a quem precisar saber se a linha mudou
  (sincronização do celular, conferência de edição simultânea) sem depender de a aplicação lembrar.
- `[PREMISSA: correlação de fora é prefixada, não descartada]` `ext-` + o que veio. O que o servidor
  gera é UUID e nunca começa por `ext-`: quem escolhe o código não consegue igualar o de outro.
- `[PREMISSA: a correlação pode aparecer na tela]` A RG-010 proíbe identificador interno na tela; o
  código de correlação não identifica oficina nem pessoa e existe para ser dito ao suporte. O
  DOC-00 não diz isso com todas as letras.
- `[PREMISSA: senha de papel só em ASCII visível]` Fora disso cada cliente normaliza a senha de um
  jeito antes de autenticar (SASLprep), e o verificador calculado no migrador poderia não servir a
  outro cliente. O `.env.exemplo` já pedia só letras e números.
- A recusa de dono na subida cobre também **dono de função**, que a revisão não listou: quem é dono
  de `plataforma.localizar_login` a reescreve e lista os emails.

## Débitos registrados

| Débito | Onde está marcado | Sessão-alvo |
| --- | --- | --- |
| A verificação de privilégio roda só na subida; `ALTER ROLE`, `GRANT` de papel ou troca de dono feitos depois não são percebidos até reiniciar | `src/banco/privilegio-do-papel.ts` | Sessão de implantação, antes da primeira oficina real |
| `colunasEmPontoFlutuante` não vê `numeric` com escala nem domínio sobre `float` | `src/banco/contrato-de-tabelas.ts` | Antes da CAT-1 |
| ~~Concessão por coluna e em sequência é invisível ao contrato de tabelas~~ **Pago na CAD-1, Task 2, commit `b024b58`.** O contrato passou a ler a lista de acesso (`pg_attribute.attacl` e o `relacl` das sequências) e acusa concessão por coluna e em sequência. A parte que citava `privilegio-do-papel.ts` estava mal escopada e foi retirada de lá: concessão por coluna não dá poder de ignorar a RLS, é violação de contrato | `src/banco/contrato-de-tabelas.ts`, `src/banco/privilegio-do-papel.ts` | ~~Antes da CAD-1~~ Fechado em 22/12/2026 |
| Migração que sumiu da pasta, ou aplicada fora de ordem, passa em silêncio | `src/banco/migrar.ts` | Antes da primeira implantação |
| ID de requisito provisório (`RG-001`) gravado na auditoria, que é só de inclusão | `src/seguranca/cadastro-de-usuario.ts`, LACUNA-015 | Com a LACUNA-015, antes da ASS-1 |
| O cadastro não tem teto de senha; a entrada recusa acima de 200 caracteres | `src/seguranca/cadastro-de-usuario.ts` | A sessão que criar a primeira rota de cadastro de usuário |
| O repasse esconde da API o endereço de quem pediu: o freio por origem não pode ser feito só na API | `apps/frontend/src/servidor/repassar-entrada.ts`, LACUNA-014 | Endurecimento da autenticação, antes da ASS-1 |
| O repasse aceita pedido de qualquer origem e com qualquer tipo de conteúdo | `apps/frontend/src/servidor/repassar-entrada.ts`, LACUNA-018 | A sessão que decidir a LACUNA-018 |
| `next start` contra `output: 'standalone'` | `apps/frontend/next.config.mjs` | Sessão de implantação |
| Chave composta de `auditoria.autor_id` (alvo trocado: dependia da "revisão final da FND-2") | `migracoes/0002_oficina_e_usuario.sql` | A que implementar a decisão da LACUNA-001 |

Limites conhecidos do que foi feito, sem sessão-alvo própria:

- O verificador SCRAM ainda pode aparecer no log do servidor quando o comando falha. Ele não é a
  senha e não abre conexão, mas permite tentar senhas fora do banco: a senha do papel precisa ser
  longa e sorteada.
- O `options` da conexão pode ser descartado por um intermediário de conexões (PgBouncer em modo
  de transação). Aí vale o fuso do banco, fixado pela 0001, e a conferência da subida.
- Quando a falha é do caminho — sem rede, ou a API fora do ar —, a tela não mostra código: não há
  registro para ele apontar.
- O detector de RG-008 não segue nome que vem de outro arquivo, de parâmetro ou de
  desestruturação.
- A contagem só de `client backend` na derrubada do banco de teste não tem teste próprio: não há
  como provocar um autovacuum na hora certa.

## Regra nova

DOC-00 §7, proibição 13, e skill `multiempresa-rls`: consulta de dado de oficina nunca usa
instrução preparada com nome nem função PL/pgSQL sem contexto. Conferido contra o PostgreSQL 16:
numa tabela com RLS estrita e **sem índice na coluna da oficina**, a instrução com nome, planejada
uma vez com contexto e reexecutada sem contexto na mesma conexão, devolveu zero linhas sem erro; o
mesmo texto sem nome falhou. Nas quatro tabelas de hoje a consulta ainda falha, porque a condição
do índice é avaliada antes da primeira linha — escolha do planejador, não garantia.

## O que muda para quem já tem banco

As migrações 0001 e 0002 foram **alteradas**. Banco já migrado com as versões anteriores é recusado
pelo migrador (`MigracaoAlterada`) e precisa ser recriado — no compose, apagando o volume do
PostgreSQL. Não há dado real em lugar nenhum; depois do merge, mudança vira migração nova.

## Verificação

`pnpm build && pnpm lint && pnpm test && pnpm test:integration`, duas execuções seguidas, contra
PostgreSQL 16.15 real, zero pulados nas duas:

| Bateria | Arquivos | Testes |
| --- | --- | --- |
| Backend, unidade | 17 | 142 |
| Backend, integração | 7 | 293 |
| Frontend | 9 | 227 |

Antes da onda: 102, 261 e 136. Nenhum banco nem papel de teste sobrou no cluster.

## Fora desta onda

- A linha de pronto com Docker: não há daemon no ambiente da sessão; quem valida é o dono.
- O `CLAUDE.md`, que ainda descreve o estado anterior do projeto.
- A criação da sessão de endurecimento da autenticação no plano de sessões.
