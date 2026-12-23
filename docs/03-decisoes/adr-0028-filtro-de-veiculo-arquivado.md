# ADR-0028 — Filtro de veículo arquivado na lista, só para o dono

Estado: **Aceita** · 23/12/2026 · Afirmada pelo dono do projeto

## Contexto

A CAD-1B entregou arquivar e desarquivar veículo, e as revisões juntaram três fatos que, separados,
pareciam pequenos:

1. O dono **arquiva com um clique, sem confirmação**.
2. Saindo da ficha, **não há como achar o veículo** — ele sai da lista, da busca e da contagem do
   cliente, de propósito (RN-03-010).
3. **A placa continua ocupada.** Recadastrar o carro é recusado com `VEI_PLACA_DE_ARQUIVADO`.

Juntos: um clique sem aviso torna um veículo inalcançável e deixa a placa inutilizável. Desarquivar
existe no servidor e **não tinha porta na interface**, a não ser a ficha que continua aberta logo
depois de arquivar — perdida assim que o balcão navega.

Isso contraria a razão de o arquivar existir. A **RN-02-013** diz, para cliente, que desarquivar existe
e que **por isso** o dono precisa achar quem desarquivar. Veículo não tinha o equivalente.

Era a **LACUNA-023**, aberta na Task 8 e agravada em duas apurações seguintes.

## Decisão

**A lista de veículos ganha o filtro de arquivados, só para o dono**, igual ao que a lista de clientes
já tem: o dono liga "incluir arquivados", os arquivados vêm **marcados em texto** (`RG-011`), e dali
ele desarquiva.

O parâmetro `arquivados` em `/veiculos` foi deixado livre de propósito para isto na Task 8 — hoje ele
responde 400. **O mecânico não recebe arquivado, nem pedindo**, como já vale para cliente.

Isto **fecha a LACUNA-023**.

## Alternativas consideradas

- **Filtro mais confirmação ao arquivar.** Mais seguro, e custa um clique a cada arquivamento no
  balcão. O filtro sozinho já torna o arquivar reversível, que é o problema de fato.
- **Só confirmação.** Reduz o arquivamento por engano e **não resolve**: quem arquiva de propósito e
  se arrepende continua sem caminho de volta.
- **Fechar a CAD-1B assim.** Recusada: deixaria arquivar praticamente irreversível pela interface, e
  encerrar a sessão com isso aberto seria rebaixar pendência para fechar (proibição 14).

## Consequências

- Arquivar veículo passa a ter o outro lado, e a placa deixa de ficar presa sem saída.
- A lista de veículos passa a ter **três formas** conforme o papel e o filtro. A diferença continua
  resolvida no servidor, com o papel lido do banco (`RG-016` `[INVIOLÁVEL]`) — nunca escondendo na tela
  dado que a API mandou.
- Não entra tela nova: é um controle numa lista que já existe, simétrico ao de cliente. Não esbarra na
  proibição 15.
- **Não entra confirmação ao arquivar.** Fica como candidato a uma sessão futura, se o uso real mostrar
  arquivamento por engano.
