# ADR-0020 — Dois papéis dentro da oficina: dono e mecânico

Estado: Aceita · 22/12/2026

## Contexto

A tabela `plataforma.usuario`, criada na FND-2, tem email e idioma e nada mais. Hoje quem entra
faz tudo dentro da sua oficina: o isolamento garantido pela RG-001 é entre oficinas, não dentro de
uma.

Numa oficina de três pessoas isso não é detalhe. O dono não quer que o mecânico mude a taxa-hora,
veja o faturamento do mês ou apague um cliente.

Decidir isso agora custa uma coluna e uma checagem. Decidir depois de existirem telas custa
migração de dado e revisão de toda rota já escrita.

## Decisão

Dois papéis. O mecânico vê e trabalha veículo e ordem de serviço; não mexe em preço, catálogo e
assinatura, e não apaga cliente. O dono faz tudo.

## Alternativas consideradas

- **Sem papel na v1.** Mais simples. O mecânico enxerga o faturamento, muda a taxa-hora e apaga
  cliente — e nada disso aparece como defeito até acontecer.
- **Gravar o papel agora e cobrar depois** (coluna na CAD-1, restrição a partir da CAT-1). Evita
  a migração futura e deixa a CAD-1 com todo mundo podendo apagar cliente. Apagar cliente é
  justamente o que o papel existe para conter.

## Consequências

- Fecha a LACUNA-012.
- Entra a migração `0003`, alterando `plataforma.usuario` com a coluna de papel.
- O primeiro usuário de uma oficina é dono por regra; sem isso, uma oficina pode nascer sem
  ninguém que possa administrá-la.
- **A guarda passa a ler o papel no banco, dentro da unidade de trabalho, a cada pedido.** Papel
  dentro do token ficaria velho: mudar o papel de alguém só valeria quando o token expirasse. Numa
  oficina de três pessoas a consulta não pesa, e ler do banco é o mesmo caminho de que a revogação
  de token (LACUNA-017) vai precisar.
- Fica mais difícil: toda rota daqui para a frente precisa declarar qual papel exige, e a bateria
  precisa de um teste de recusa para o mecânico em cada uma. Rota sem papel declarado é defeito,
  não omissão.
