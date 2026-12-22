# ADR-0021 — Sessão em cookie HttpOnly emitido pela API

Estado: Aceita · 22/12/2026 · Leitura a confirmar

## Contexto

Até a CAD-1 o token de acesso vinha no corpo da resposta de entrada e vivia só na memória da aba:
recarregar a página deslogava. A tela de clientes é a primeira tela depois da entrada, e construí-la
sobre isso seria construí-la duas vezes.

A LACUNA-018 registrava a pergunta e dizia que guardar o token fora do alcance de script pede cookie
`HttpOnly` emitido pelo servidor.

## Decisão

A sessão vive em cookie `HttpOnly`, `Secure` e `SameSite=Strict`, **emitido pela API** e repassado
pelo servidor do frontend. O corpo da resposta de entrada deixa de trazer o token. Existe rota de
renovação, que exige o cookie.

## Alternativas consideradas

- **Token no corpo, guardado pela aba** (o que havia): qualquer script injetado na página o lê, e a
  sessão não sobrevive a recarregar.
- **Cookie emitido pelo servidor do frontend**, com a API continuando a devolver o token no corpo: o
  token passaria por mais um processo sem necessidade, e o frontend viraria dono de uma credencial
  que ele não emite.

## Consequências

- Fecha a **LACUNA-018**.
- Fecha a parte de **renovação** da LACUNA-017. **Não fecha a revogação.**
- **Falsificação de pedido entre sítios passa a importar.** O navegador manda cookie sozinho, e
  antes não mandava nada. Por isso entram a conferência de origem (`Origin` e `Sec-Fetch-Site`) e a
  exigência de `application/json` na entrada — forjar uma entrada não precisa do cookie da vítima.
- **A janela de um token roubado cresceu, e a superfície para roubá-lo encolheu.** Antes: no máximo
  15 minutos, mas o token ficava na memória da aba, ao alcance de qualquer script injetado. Depois:
  limitado pelo teto absoluto da sessão, e o cookie `HttpOnly` não é legível por script. A troca é
  deliberada; o teto é o que a torna aceitável, e sem ele a renovação seria ilimitada.
- `OFICINA_ORIGEM_PUBLICA` passa a ser variável obrigatória na API e no frontend, com o **mesmo**
  valor nos dois. Valor diferente entre os processos aparece como 403 em toda entrada.
- Fica mais difícil: toda rota do frontend que leve o cookie à API precisa conferir a origem e
  repassar o cabeçalho. Sem o repasse, a conferência da API fica cega para aquela rota.

## Leitura a confirmar

A LACUNA-018 dizia que quem emite o cookie "precisa de decisão do dono do projeto". O dono aprovou o
plano da CAD-1, cuja Task 4 descreve o cookie emitido pela API e repassado pelo frontend, e esta
decisão é a execução daquele plano. Não houve afirmação separada sobre o ponto.
