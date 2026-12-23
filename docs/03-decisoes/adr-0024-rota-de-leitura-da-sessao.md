# ADR-0024 — Rota de leitura da sessão atual

Estado: **Aceita** · 22/12/2026 · Afirmada pelo dono do projeto em 23/12/2026

## Contexto

A Task 4 criou `GET /autenticacao/sessao` e a Task 7 construiu as telas sobre ela, **sem decisão
registrada**. O `CLAUDE.md` diz que decisão não registrada não vale, e a proibição 13 impede marcar
como aceita o que o dono do projeto não afirmou. Este ADR é a dívida sendo paga: ele descreve o que
já existe no código, para que seja afirmado ou mudado.

A rota nasceu de uma necessidade real. Com a sessão em cookie `HttpOnly` (ADR-0021), **a tela não
consegue ler o próprio token**: esse é o ponto do `HttpOnly`. Sem uma rota que diga quem está
logado, a tela não sabe o nome de quem atende, não sabe o papel para esconder o que o mecânico não
vê (ADR-0020), e não sabe quanto falta para o teto de 12 horas para avisar antes de a sessão cair.
A alternativa seria o frontend decodificar o token, que é exatamente o que a RG-016 `[INVIOLÁVEL]`
proíbe.

## Decisão proposta

Existe `GET /autenticacao/sessao`, autenticada sem exigir papel — cada um lê a própria sessão.
Ela devolve quem está logado, o papel **lido do banco** e quanto falta para o teto absoluto.

É **só leitura**: não troca cookie, não lê corpo nem consulta, e responde `Cache-Control: no-store`.
O papel que ela devolve **não autoriza nada** — serve para a tela não oferecer o que a guarda vai
recusar. A autorização continua rota a rota, no servidor.

## Alternativas consideradas

- **A tela decodifica o token.** Impossível por desenho: o cookie é `HttpOnly`. E leria o papel do
  token, contra a RG-016.
- **A entrada devolve os dados no corpo e a tela guarda.** Recarregar a página perderia o nome e o
  papel, e o teto da sessão ficaria invisível — volta o problema que o ADR-0021 resolveu.
- **Cada tela descobre o papel pelo que a guarda recusa.** A tela ofereceria o botão e tomaria 403;
  o usuário aprenderia o próprio papel por tentativa e erro.

## Consequências

- A tela sabe o papel sem nunca ver o token. A guarda segue sendo a única autoridade.
- A rota devolve hoje também o campo `idioma`, que **não muda nada na interface** desde o ADR-0022.
  Ele fica por ora, porque as colunas de idioma ficam no banco (ADR-0022 §47) e tirá-lo do contrato
  seria decidir pela volta do bilíngue. **É a parte deste ADR que mais merece o olhar do dono.**
- Mais uma chamada a cada carga de tela. É barata e não toca o banco além do papel.

## Afirmada em 23/12/2026

O dono do projeto afirmou a rota e decidiu a pergunta do campo `idioma`: **ele fica no contrato**, e
com ele fica a linha do frontend que lê `ja` como português. Os dois saem juntos no dia em que o
japonês for descartado de vez — nunca um sozinho, porque tirar a linha tranca para fora quem tem `ja`
gravado.

## O que foi perguntado

1. A rota existe e as telas dependem dela. Afirmar isto fecha a dívida.
2. O campo `idioma` fica no contrato, ou sai junto com a interface em japonês?

### Medido na CAD-1, e muda o custo da pergunta 2

Tirar o japonês da lista de idiomas do frontend **tranca para fora** quem tem `ja` gravado: a
restrição do banco ainda aceita `ja`, a API devolve o que está gravado, e a tela trata idioma
desconhecido como resposta malformada. O usuário veria "Não foi possível entrar agora", sem causa
visível, para sempre.

Por isso o frontend guarda hoje **uma linha** que lê `ja` como português, com o motivo escrito.

Isso amarra as duas coisas: **o campo `idioma` e essa linha saem juntos ou não saem.** Tirar o campo
sozinho deixa a linha órfã; tirar a linha sozinha tranca gente do lado de fora.

Há um terceiro efeito que nenhuma das duas resolve: **quem tem `ja` gravado lê português sem
aviso**, e o dado no banco diz outra coisa. Isso já era assim antes do ADR-0022; agora é definitivo.
Corrigir o dado apagaria justamente quem queria japonês, que é o que o ADR-0022 §47 quis preservar
para o dia da volta. Fica declarado, não corrigido.
