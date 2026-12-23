# ADR-0025 — Sair da sessão: o que a saída faz e o que ela não faz

Estado: **Aceita** · 22/12/2026 · Afirmada pelo dono do projeto em 23/12/2026

## Contexto

A CAD-1 entregou as telas do balcão sem botão de sair, porque não havia rota de sair na API. O
implementador marcou `[DEBITO]` com honestidade.

O controlador recusou o adiamento, pela **proibição 14** (não rebaixar pendência para encerrar
sessão). O balcão tem máquina compartilhada, a sessão dura 12 horas, e desde a CAD-1 a sessão nova
apaga o rascunho da anterior. Sem sair, trocar de dono para mecânico exige esperar 12 horas ou mexer
no navegador. Isso é uso diário, não semanal — logo não esbarra na **proibição 15**.

**Esta decisão é do controlador, não do dono do projeto.** Está como Proposta pela proibição 13.

## O limite, medido antes de decidir

A sessão **não tem registro no servidor**: não há tabela de sessão em migração nenhuma, e a leitura
da sessão só confere o token e lê o perfil. Disto decorre o que a saída pode e não pode fazer:

| Ameaça | A saída resolve? |
| --- | --- |
| O próximo na mesma máquina | **Sim.** Ele fica sem cookie nenhum |
| Token já copiado para fora | **Não.** Ele vale até vencer, e nenhuma rota de sair muda isso sem registro no servidor |

Criar esse registro é decisão de arquitetura com custo próprio (tabela, escrita a cada pedido,
limpeza). Não foi tomada aqui. **O limite é declarado, não prometido**: está escrito em cinco
arquivos e afirmado em teste, para ninguém ler "sair" e entender mais do que é.

## Decisões propostas

1. **`POST /autenticacao/sair`, autenticada, 204, só `POST`.** O cookie de saída tem o mesmo nome,
   `Path` e `Secure` do cookie da entrada — divergir em qualquer um faz o navegador guardar os dois,
   e a saída não apagaria nada. O `Secure` vem da configuração tipada, nunca de ambiente lido ali.
2. **Sair não pede confirmação.** O custo de sair por engano é entrar de novo; o custo de perguntar
   é um clique a mais, todo dia, numa ação que o balcão faz a cada troca de turno.
3. **Quem sai de propósito perde o formulário pela metade, sem rascunho à vista** — diferente da
   sessão que cai, onde o texto fica visível para copiar. Sair é deliberado; a sessão caindo não é.
4. **A saída é conferida, não suposta.** Depois do 204 a tela lê a sessão e só afirma que saiu se não
   houver mais nenhuma. Saída que falha diz em texto que a sessão continua aberta naquele aparelho,
   e a tela fica onde está. Isto fecha a corrida em que uma renovação no ar grava um cookie válido
   por cima da saída — sem ela, a tela diria "saiu" com a sessão do dono aberta para o próximo.
5. **O botão de sair existe para os dois papéis.** Não é configuração nem privilégio.

## Alternativas consideradas

- **Deixar como débito, sem sair.** Recusada pela proibição 14: é a pendência bloqueando o uso
  diário de uma máquina compartilhada.
- **Rota pública de sair**, que apaga o cookie mesmo quando ele é inválido. Apagaria sempre, mas
  abriria uma rota sem autenticação por um ganho pequeno: cookie inválido já não abre nada, e a tela
  trata o 401 como "já está fora".
- **Registro de sessão no servidor**, para invalidar token copiado. Resolve a ameaça que a saída não
  resolve, e custa tabela, escrita a cada pedido e limpeza. Fica para quando a ameaça justificar.

## `[CONFLITO: telas-e-navegacao.md §24 vs a tela entregue]`

O mapa pede, no celular, **menu inferior reduzido com Início, OS e Veículos**. A tela entregue põe a
barra como **faixa no alto**, com as entradas que existem.

**Resolução:** o mapa está adiantado, a tela não está atrasada. As três entradas que o menu inferior
pede apontam para telas que ainda não existem — Início e OS não foram especificadas, e Veículos é a
CAD-1B. E o **ADR-0023** mandou o celular responsivo **sem otimizar**. O menu inferior volta à mesa
quando houver o que pôr nele.

## Consequências

- O balcão troca de pessoa sem esperar 12 horas e sem mexer no navegador.
- Os dois `[DEBITO]` da ausência saíram do código.
- **Em apuração na mesma sessão:** aba deixada aberta não pode seguir com o estado da sessão
  anterior depois que outra pessoa entrou, nem gravar na oficina nova o rascunho digitado na velha.
  A revisão apontou (I-1) e a correção está em curso. **Este ADR não abençoa o comportamento
  antigo.**

## Afirmada em 23/12/2026

O dono do projeto afirmou a saída como está e **aceitou o limite por ora**: sair resolve a ameaça do
balcão — o próximo na mesma máquina fica sem token nenhum — e não invalida token já copiado. O
registro de sessão no servidor **não entra agora**; quando entrar, vira sessão própria no plano, e a
revogação continua na LACUNA-017, estreitada.

## O que foi perguntado

1. A saída existe e funciona assim.
2. O limite da tabela acima é aceitável por ora, ou o registro de sessão no servidor entra no plano?
