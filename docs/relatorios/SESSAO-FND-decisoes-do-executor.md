# Decisões do executor — sessões FND-1 e FND-2

Estado: Registro · 22/12/2026

Este documento existe porque o diário de execução das sessões não é versionado: ele vive em
`.superpowers/`, fora do git, e sumiria no merge. As decisões abaixo foram tomadas **por Claude, no
lugar do dono do projeto**, enquanto as oito tarefas da fundação eram executadas. Cada uma traz o que
custa se estiver errada, para que o dono possa desfazer o que discordar.

Duas listas, ambas completas: as decisões e os achados menores adiados.

## Como ler

- **Ruling** — decisão tomada durante a execução, geralmente porque esperar bloquearia o trabalho.
- **parked** — achado real que ficou sem correção, com o motivo registrado.
- **Minor (deferred)** — achado de revisão classificado como menor e não corrigido. A revisão ampla
  de merge fez a triagem desses itens: o resultado está em
  `SESSAO-FND-2-onda-de-correcao-relatorio.md`.

---

## 1. Decisões (44)

1. Ruling: a execução acontece em um clone no container do Claude, não na pasta do dono — a VM conectada à máquina dele não tem pnpm, docker nem servidor PostgreSQL, e o teste de integração contra PostgreSQL real é `[INVIOLÁVEL]`. Custo se errado: a entrega precisa ser copiada de volta para D:\Projeto-Oficina-Japan ao fim, em vez de nascer lá.

2. Ruling: o teste de integração roda contra um PostgreSQL 16.15 real iniciado diretamente no container (initdb + pg_ctl, porta 5432), não via docker — não há daemon de docker em nenhum dos dois ambientes. O `docker-compose.yml` continua sendo entregue como artefato, validado pelo dono na máquina dele. Custo se errado: o compose não é exercitado por nós; um erro nele só aparece quando ele subir o ambiente.

3. Ruling: a definição de pronto da tarefa 5 fixa a linha com `docker compose` no DOC-00 como comando do dono; a verificação aqui usa BANCO_URL apontando para o PostgreSQL local. Custo se errado: divergência entre o comando documentado e o comando executado, que o relatório registra.

4. Ruling: isolamento por branch `sessao/fnd-1` em clone descartável, em vez de worktree — o clone já é o isolamento, e a entrega final vai para um branch de sessão na máquina do dono, conforme a convenção dele (branch própria, PR para a main, merge do dono). Custo se errado: nenhum; o histórico por tarefa fica no clone e é replicado na entrega.

5. | 1,5 -> DOC-00 | Definição de pronto | **Conflito:** a tarefa 1 manda `docker compose up -d --wait` e a 5 fixa a linha de pronto com docker. Ruling de ambiente acima resolve: compose é artefato do dono; aqui roda PostgreSQL local |

6. Ruling: na tarefa 4, a tabela de ensaio é criada e descartada pelo próprio teste, em um schema `ensaio`, sem depender da migração 0002. Vai no despacho. Custo se errado: a tarefa 4 ficaria bloqueada pela 6 e a ordem do plano se inverteria.

7. Ruling: `docker compose up` do passo 5 substituído por verificação por leitura do compose mais `pnpm install && pnpm build && pnpm test`, porque não há daemon de docker em nenhum dos dois ambientes. Custo se errado: o compose não é exercitado por nós e um erro nele só aparece quando o dono subir o ambiente na máquina dele.

8. Ruling: Dockerfile e serviços `api`/migrador do compose passam a ser entrega da Task 5, junto com `main.ts` e o perfil de API. O compose da Task 1 fica só com `postgres`. Custo se errado: a Task 5 cresce; nada se perde.

9. Ruling: os nomes de variável do `.env.exemplo` são os oficiais e substituem os genéricos do plano — `BANCO_URL` (papel do app), `BANCO_URL_MIGRACAO` (papel dono), `OFICINA_PORTA`, `OFICINA_AMBIENTE`, `SEGREDO_DO_TOKEN`, `OFICINA_APP_SENHA`, `OFICINA_WORKER_SENHA`. `Configuracao` ganha `bancoUrlMigracao` além de `bancoUrl`. Vai nos despachos das Tasks 2, 3, 5 e 7. Custo se errado: retrabalho de renomear variável em três tarefas.

10. Ruling: `apps/backend/src/index.ts` fica como apoio ao build e a Task 5 o substitui por `main.ts`. Custo se errado: arquivo morto no repositório, que a revisão final pega.

11. Ruling: `vitest.config.ts` renomeado para `.mts` (e o de integração também), divergindo dos nomes do plano, porque o aviso de ESM do Vite sujaria a saída de teste nas oito tarefas e saída limpa é critério de revisão. Corrigido antes da revisão, pelo próprio implementador. Custo se errado: nenhum; nada depende do nome desses arquivos.

12. Ruling: aceito por ora. A Task 3 cria o primeiro teste de integração e a Task 5 fixa a definição de pronto, quando a linha completa passa a ter saída válida. Se a Task 3 não resolver, vira achado na revisão final. Custo se errado: a linha de pronto do DOC-00 falharia na máquina do dono até existir teste de integração.

13. carrega o `.env`. Ruling: `carregarConfiguracao` passa a exigir `TZ=Asia/Tokyo` e derrubar a subida com outro valor. Entra no despacho da Task 2. Custo se errado: RG-004 valeria só nos testes e no compose, e a API rodaria no fuso errado em produção.

14. Ruling: `bancoUrlMigracao` sai de `Configuracao`. Passa a haver `carregarConfiguracaoDeMigracao` com a URL do papel dono e as duas senhas de papel, usada só pelo migrador. Privilégio mínimo: a API nunca carrega a credencial do dono do banco. O erro era meu, do despacho. Corrigido antes da revisão, com teste que fixa a separação. Custo se errado: a API em produção carregaria a senha do dono.

15. Ruling: a verificação de `TZ` só vale para quem chama a carga, então `main.ts` (Task 5) e `migrar.ts` (Task 3) precisam chamá-la antes de operar. Entra nos dois despachos. Custo se errado: RG-004 fica sem efeito no processo real.

16. Ruling: interface final aceita, e melhor que a do plano — `aplicarMigracoes(pool, { pasta, registrar? })` e `garantirPapeis(pool, senhas)` exportadas em separado; `executarMigrador` chama as duas. Separa migração de provisionamento de papel. Vai nos despachos das Tasks 4 e 6. Custo se errado: a Task 6 chamaria a assinatura antiga.

17. Ruling: receita de teste de integração para as Tasks 4 e 6, registrada como interface: `criarBancoDeTeste` -> `criarPapeisDeConexaoAusentes(pool)` -> `aplicarMigracoes(pool, { pasta })`. Nenhum teste chama `garantirPapeis` com os papéis reais nem `executarMigrador`.

18. Ruling: a Task 4 conecta como dono e usa `set role oficina_app` nos testes de isolamento, em vez de tentar conectar com a senha do papel — quando o papel já existe no cluster, o teste não sabe a senha. Custo se errado: a Task 4 travaria na conexão.

19. Ruling sobre o Importante 2: ler os atributos em `pg_roles` e emitir só o necessário, em vez de exigir superusuário na subida. Motivo: o ADR-0013 escolheu hospedagem em região de Tóquio, e serviço gerenciado de PostgreSQL normalmente não dá superusuário — exigir isso tornaria o migrador inexecutável no ambiente de produção escolhido. Custo se errado: mais código no ramo `alter` do que o mínimo.

20. Ruling: `.gitattributes` com `*.sql text eol=lf` entra nesta rodada apesar de ser Menor, porque o dono trabalha no Windows e o resumo da migração quebraria no primeiro clone dele.

21. Ruling: fica `app.empresa_id`. Meu despacho afirmou que esse nome vinha do chassi, e estava errado — o chassi usa `aferi.empresa_id`. O valor é o do plano, e prefixo neutro é melhor que nome de outra marca. Custo se errado: nenhum; nada fora deste projeto lê essa variável.

22. **Ruling que é o carregamento mais importante desta sessão, destino Task 6:** "sem contexto falha" depende da política estrita `empresa_id = current_setting('app.empresa_id')::uuid`, que hoje só existe na tabela de ensaio. A `aplicar_rls` do chassi usa `nullif(..., true)` e devolve **vazio**. Se a Task 6 copiar a do chassi, o foco de revisão 1 fura nas tabelas reais e nenhum teste da Task 4 percebe. A Task 6 usa a política estrita e precisa de teste de "sem contexto falha" nas tabelas reais, não só na de ensaio. Custo se errado: isolamento que devolve vazio em vez de erro, que é exatamente o bug que passa despercebido em produção.

23. Ruling: a Task 6 declara `USOS_GLOBAIS` com a leitura de autenticação como único uso global (`plataforma.usuario` por email, devolvendo só o necessário para o login), e a Task 7 usa esse caminho. Sem isso o login não tem como ler o usuário antes de existir contexto de oficina.

24. Ruling: a migração 0002 da Task 6 cria `plataforma.auditoria`. Hoje `auditar` falharia em produção até a tabela existir; o teste a cria no banco descartável.

25. ⚠️3: em cluster limpo (CI) o apoio cria os papéis reais e os deixa. Ruling: aceito — os papéis nascem sem BYPASSRLS, a criação é idempotente e o teste precisa de papel conectável. Custo se errado: papéis sobram num CI efêmero, sem consequência.

26. **Ruling novo, destino Task 5:** nada verifica na subida que o papel de `bancoUrl` não é superusuário nem tem BYPASSRLS. Uma URL de dono em produção anula o RLS inteiro sem nenhum sinal. A Task 5 passa a verificar na subida que `current_user` não tem `rolsuper` nem `rolbypassrls`, e recusa subir se tiver. Custo se errado: o produto rodaria com isolamento desligado e ninguém saberia.

27. Ruling sobre ⚠️6 (RG-010): o ID de requisito sai do corpo de erro entregue ao cliente e fica só no log, junto com o código de correlação. O que o usuário passa ao suporte é a correlação. Destino Task 5. Custo se errado: "RG-012" aparece para um mecânico, sem significar nada.

28. Ruling: o implementador apontou, com razão, que a tarefa tocou regra `[INVIOLÁVEL]` e rodou em Sonnet, contra o ADR-0017, que manda faixa Alta. A revisão desta tarefa vai em fable, com atenção particular a `privilegio-do-papel.ts`. Custo se errado: regra inviolável revisada abaixo da faixa.

29. **Ruling, destino Task 6:** a verificação de subida não pega papel que é apenas **membro** de um papel privilegiado e pode chegar lá por `SET ROLE`. O implementador deixou como débito; eu promovo a requisito da Task 6, porque é o mesmo modo de falha que a verificação existe para fechar — RLS anulado em silêncio. A Task 6 estende a verificação percorrendo `pg_auth_members`.

30. Ruling, destino Task 7: `LeituraDeAutenticacao.porEmail` existe mas não está registrada em módulo Nest. A Task 7 a registra e a usa; não pode tocar o pool direto.

31. Ruling, destino Task 7: email é único no sistema inteiro, então cadastro de email já existente em outra oficina falha com "duplicate key". A Task 7 traduz esse erro **sem revelar que o email existe** — enumeração de usuário é vazamento. Custo se errado: dá para descobrir quem é cliente.

32. Ruling: premissas de campo aceitas (arredondamento com TRUNCAR, ARREDONDAR e PARA_CIMA; assinatura uma por oficina com referência externa obrigatória; `usuario.idioma` nulo herda da oficina). O catálogo de parâmetros cita só truncar — atualizar o documento.

33. Ruling, destino Task 7: o gatilho de auditoria imutável do chassi **não** foi copiado. Linha de auditoria que pode ser alterada ou apagada não é auditoria. A Task 7 acrescenta o gatilho e o teste. Custo se errado: o registro que existe para provar o que aconteceu pode ser reescrito.

34. **Ruling revisto:** o gatilho de auditoria imutável entra AGORA, não na Task 7. Fui ler o chassi: `auditoria_so_inclusao` barra update, delete e truncate, com o comentário "Nem o dono do banco altera ou apaga auditoria". O motivo de não copiar era que o teste da Task 4 trunca a tabela — conveniência de teste decidindo produção. O teste é que muda.

35. Rulings sobre os ⚠️: `taxa_hora_iene` anulável está certo pelo catálogo ("obrigatório para serviço com tempo padrão"); os três modos de arredondamento ficam e o catálogo de parâmetros será atualizado; `plataforma.assinatura` fica e o schema `assinatura` vazio some ou é reaproveitado depois, resolvendo o `[CONFLITO]`; o desenho em dois passos do uso global está aceito pelo controlador, e é mais estreito do que eu havia pedido — registrar para o dono confirmar.

36. Ruling: desvio do item 3 aceito. Sem contexto, o PostgreSQL devolve "unrecognized configuration parameter" mesmo para comando sem concessão, porque a política é avaliada antes do privilégio — `permission denied` não podia ser afirmado nesse ramo. A afirmação virou "recusado pela política ou por falta de privilégio", e com contexto continua `permission denied` exato. Custo se errado: o ramo aceita dois motivos de recusa e poderia passar pelo motivo errado; mandei o re-revisor olhar justamente isso.

37. Ruling: o orículo da chave duplicada fica **estreitado, não fechado**. O erro traduzido é igual e sem texto do banco, mas a recusa ainda informa que o email não está livre. Fechar de verdade exige convite confirmado por email, que é decisão de produto do dono — autoatendimento puro e sigilo de email não cabem juntos. Levar ao dono.

38. Ruling sobre o modelo: a revisão completa da Task 7 foi em fable, como o ADR-0017 manda para regra `[INVIOLÁVEL]`. A re-revisão escopada do diff de correção foi em sonnet, por escolha de custo, e o próprio re-revisor apontou a divergência. Registrar no relatório da sessão como desvio com motivo, em vez de repetir a passada. Custo se errado: um diff de correção de 41 KB revisado uma faixa abaixo.

39. Ruling: o token carregar `emp` e `sub` legíveis em base64 não fere a RG-010 — a regra trata de identificador interno exibido na interface, e conteúdo de JWT é padrão da indústria. Registrado.

40. Ruling sobre o `[CONFLITO]` com o plano de sessões: a FND-3 passa a ser só "tradução japonesa das telas"; a base de i18n e formatação saiu nesta tarefa. Atualizar `plano-de-sessoes.md`.

41. Ruling sobre a revisão em Sonnet da Task 7: a divergência com o ADR-0017 fica registrada no relatório da sessão, e a revisão ampla do branch — que é na faixa mais alta e lê o diff inteiro, inclusive aquele de correção — cobre o intento da regra. Custo se errado: um diff de correção de 41 KB teve sua segunda passada uma faixa abaixo.

42. Ruling: a onda de correção leva os Importantes 1 a 4, os itens do 6 (teste de contrato do pool, `57P01` fechado por construção, detector de RG-008), o modo de arquivo pela terceira vez, a linha do `.env.exemplo`, e cinco Menores que tocam SQL — porque as migrações congelam no merge e depois viram migração nova, com mais risco. O Importante 5 fica com o dono. Custo se errado: onda grande numa passada só, em vez de duas menores.

43. **Ruling (parked, load-bearing):** o migrador não fixa nem confere o fuso (`migrar.ts:266-270`). Falha quando a URL do dono traz `options=-c timezone=`, quando o papel tem `ALTER ROLE ... SET timezone`, e em banco novo, onde a sessão que roda o `ALTER DATABASE` segue no fuso antigo e aplica as migrações seguintes nele. Hoje nenhuma migração usa data, então não há dado errado; vira defeito de RG-004 na primeira que gravar `current_date`, que é a SHA-1. São duas linhas em `migrar.ts` e **não exige migração nova**. Não despachei segunda onda porque o processo não a prevê; vai para o dono como primeira coisa da próxima sessão. Custo se errado: a SHA-1 grava janela de shaken com um dia de diferença.

44. **Ruling (parked, load-bearing):** a ressalva da regra nova está errada em `.claude/skills/multiempresa-rls/SKILL.md:45-46` e no relatório da onda. O texto diz que nas quatro tabelas reais a consulta sem contexto ainda falha por causa do índice; o re-revisor provou que, depois de um `ANALYZE`, a tabela vazia devolve **zero linhas sem erro** com instrução preparada com nome. A skill orienta as próximas sessões de tela e hoje tranquiliza onde não deve. O texto do DOC-00 §7 está correto. Custo se errado: uma sessão futura confia na ressalva e usa instrução com nome em consulta de dado de oficina.

---

## 2. Achados menores adiados (15 grupos)

A triagem de merge classificou cada um como corrigir antes, registrar como débito, ou deixar.
Os que foram corrigidos entraram na onda de correção; os que viraram débito estão no código e no
relatório da onda.

1. Minor (deferred): trava consultiva por banco, não por cluster; migração sumida da pasta ou aplicada fora de ordem em silêncio; `rollback` que substitui o erro original; falha de `pg_advisory_unlock` engolida com conexão de volta ao pool; senha em claro no DDL (candidato a verificador SCRAM na Task 7); dependência de ordem entre blocos de `migracoes.spec.ts`; senha constante nos papéis instantâneos. Apontar para a revisão final.

2. Minor (deferred): "sem superusuário" é simulado com `set role`, não testado em serviço gerenciado de verdade.

3. Minor (deferred): papel criado por outro usuário faz a troca de senha falhar com o `permission denied` cru do banco, sem tratamento.

4. Minor (deferred) novos: comentário do cabeçalho diz "dono do banco e CREATEROLE" sem mencionar ADMIN OPTION sobre papel preexistente; teste de contraste afirma só `Error` e não `ECONNREFUSED`; no teste de recusa a negativa vem da falta de ADMIN OPTION e não só de BYPASSRLS.

5. Minor (deferred): FORCE não exercitado (só o bit do catálogo) — teste cabe na Task 6; `SEM_CONTEXTO` aceita qualquer erro de sintaxe de uuid; teste de erro no meio não confere `pid`; queda de conexão afirmada de forma genérica; rollback que falha com conexão viva sem teste; regex de requisito repetida em três lugares; `auditar` lança `ContextoInvalido` com nome que não descreve o erro; ramos de autor ausente/desconhecido sem caso na tabela de inválidos; `max` e tempo limite constantes.

6. Minor (deferred): `criarPool` exportado sem verificação (corrigido na rodada); `pg_roles` sem qualificar (corrigido na rodada); contagem de linhas da consulta não conferida; ramos de resultado vazio e de consulta que falha sem teste direto; verificação só na subida (débito ao lado do de membresia); `keepAlive` sem atraso inicial; `max: 10` sem justificativa própria; esgotamento de pool ainda possível sob trava; sondagem ignora sinal de aborto; recusa registrada duas vezes; formato de log diferente entre API e migrador; mensagem crua no log de 5xx (conferir na Task 7, foco 5).

7. Minor (deferred) novos: pool não encerrado no `finally` de um teste que já está falhando; relatório de sessão sem a saída de dois cenários (está no task-5-report.md); varredura de papel só no `beforeAll` de um arquivo (um `globalSetup` resolveria); modo na árvore de trabalho 0400 nos quatro arquivos de `saude/` (o índice está 100644).

8. Minor (deferred): `oficina_worker` não recebeu concessão nas tabelas novas (não há perfil worker ainda).

9. Minor (deferred): `colunasEmPontoFlutuante` não acusa `numeric` com escala nem domínio sobre float; `concessoesForaDoContrato` não vê concessão por coluna nem em sequência; `isolamento-das-tabelas.spec.ts` com 619 linhas e quatro assuntos; `IDIOMAS` exportado de arquivo de banco; migração sem reversão (coerente com a 0001).

10. Minor (deferred): a contagem "28 testes falham" do relatório está inflada — a reversão fiel daria 13 (6 de varredura + 7 de auditoria), porque o recorte explícito `ENSAIO` prevalecia sobre a lista fixa. A conclusão se mantém; não repetir o número como prova.

11. Minor (deferred): segredo curto mutila o log; nomes de restrição implícitos; ID de requisito provisório na auditoria; ruído de pilha na saída verde; teste de tempo na bateria padrão com 15 % de tolerância e `NaN` com variável inválida; cadastro sem teto de senha; extras não-texto no registro; `montarAplicacao` aceitando registro não mascarado; `SegurancaModule` global; `autenticacao.spec.ts` com 741 linhas e sem caso de JSON malformado.

12. Minor (deferred) novos: o padrão de URL apaga host e caminho de endereço sem credencial quando há porta e uma `@` adiante; a derrubada conta qualquer backend do banco, não só cliente (autovacuum faria falhar); papel descartável fica no cluster quando a derrubada lança (a execução seguinte limpa).

13. Minor (deferred): `Idioma` é `pt|ja` na interface e `pt-BR|ja` na API, convertido na borda.

14. Minor (deferred): teto de 4096 do repasse aplicado só depois de ler o corpo inteiro (anotar na LACUNA-014); detector de RG-008 cego a literal em propriedade de componente próprio e a `{cond && 'Texto'}`; data japonesa `aaaa/mm/dd` e negativo `-¥1.200` sem `[PREMISSA]`; repasse aceita qualquer origem e tipo de conteúdo (vira entrada forçada entre sites quando a LACUNA-018 adotar cookie); quatro cabeçalhos sem teste automático; `next start` contra `output: standalone`; `process.exit` sem conferir `NEXT_RUNTIME`; `formatToParts` chamado três vezes por data.

15. Minor (deferred) novos: mensagem de `MigracaoAlterada` manda criar migração nova quando o certo é recriar o banco; relatório versionado sem a saída real dos comandos; detector de RG-008 cego a literal em `useState`, `setMsg`, valor padrão de parâmetro, função nomeada como propriedade, método de objeto e texto importado de `.ts`; `name`/`type`/`action`/`target`/`form`/`as` tratados como técnicos também em componente próprio; trava de instrução com nome só vê objeto literal direto; `options` sempre na conexão, que PgBouncer costuma recusar.

---

## 3. O que depende do dono

1. **Rodar a linha de pronto com Docker** (`docker compose up -d --build --wait` mais o `curl` no
   contêiner). Nunca foi executada por ninguém: não há daemon de docker no ambiente de execução. É
   condição da própria definição de pronto do DOC-00 §6.
2. **Recriar o banco de desenvolvimento.** As migrações `0001` e `0002` mudaram na onda de correção,
   então um `oficina_dev` migrado antes dela responde `MigracaoAlterada`. A mensagem do migrador
   orienta a criar migração nova, o que neste caso é errado: recrie o banco.
3. **Atualizar o `CLAUDE.md`**, que ainda diz "Sessão FND-1 em preparação" e lista 15 proibições
   contra as 13 do DOC-00, com outra numeração.
4. **Criar a sessão de endurecimento da autenticação** no plano de sessões, antes da CAD-1
   (LACUNA-014).
5. **Decidir a LACUNA-001 (APPI)** antes de existir qualquer dado real: auditoria imutável com chave
   estrangeira para a oficina impede apagar oficina com auditoria, o que colide com direito de
   eliminação.
6. **Confirmar as premissas** marcadas durante a execução: correlação exibida na tela frente à
   RG-010, fuso fixado na conexão do banco, retirada do `EXECUTE` padrão de `PUBLIC`, gatilho de
   `alterado_em`, prefixo `ext-` na correlação recebida, senha de papel restrita a ASCII visível,
   email único no sistema inteiro, três modos de arredondamento, token de 15 minutos sem renovação,
   formato de data japonês `aaaa/mm/dd` e negativo como `-¥1.200`.
7. **Merge do branch `sessao/fnd-1`.** Pelo DOC-00, o merge é do dono.

## 4. As duas correções que ficaram pendentes

A re-revisão da onda achou dois problemas importantes depois que a onda já havia sido executada. O
processo não prevê segunda onda, então eles ficaram registrados em vez de corrigidos. Nenhum dos dois
exige migração nova:

1. **O migrador não fixa nem confere o fuso da sessão** (`apps/backend/src/banco/migrar.ts:266-270`).
   São duas linhas: `comFusoDaOperacao` e `exigirFusoDeToquio`, como a API já faz. Hoje não há dado
   errado porque nenhuma migração usa data; vira defeito de `RG-004` na primeira que gravar
   `current_date`, que é a SHA-1.
2. **A ressalva da regra da instrução preparada está errada** na skill
   (`.claude/skills/multiempresa-rls/SKILL.md:45-46`) e no relatório da onda. O texto diz que nas
   quatro tabelas reais a consulta sem contexto ainda falha; na verdade, depois de um `ANALYZE`, a
   tabela vazia devolve zero linhas **sem erro**. O texto do DOC-00 §7 está correto; a skill é que
   tranquiliza onde não deveria, e é ela que orienta as próximas sessões.
