# ADR-0027 — O mecânico vê o cliente arquivado ao abrir o veículo, não na lista

Estado: **Aceita** · 23/12/2026 · Afirmada pelo dono do projeto

## Contexto

Duas regras do DOC-02 se encontram no cadastro de veículo, e nenhuma delas previa este caso:

- **RN-02-013 `[INVIOLÁVEL]`:** "O mecânico não recebe arquivado em busca nem em lista, **nem
  pedindo**."
- **RN-02-014 (comum):** "Cliente alcançado **pelo identificador** abre para qualquer papel, arquivado
  ou não, marcado em texto... quem chega à ficha pelo veículo que está no pátio precisa saber de quem
  é o carro."

O caso real é esse mesmo: a oficina arquiva o cliente, e seis meses depois o carro dele volta ao
pátio. O mecânico vai consertá-lo.

A RN-02-013 é escrita sobre a busca e a lista **de clientes**. Na lista de **veículos**, o cliente
arquivado não é uma linha — é um campo de uma linha. A letra não alcança; o propósito, em parte, sim.

**O que fez a decisão subir ao dono.** A CAD-1B primeiro mostrou o nome na lista e tirou só da busca.
A rerrevisão mediu o efeito e desarmou a divisão: `GET /veiculos` sem busca devolve **todos** os
carros com o nome do dono ao lado, até o teto de 200. Numa oficina com menos de 200 veículos — ou
seja, em todas —, **o mecânico acha o carro do arquivado só olhando a lista**, e a negativa na busca
vira quase formalidade. As duas metades precisavam ser coerentes.

Além disso, manter o nome na lista é **esticar uma regra `[INVIOLÁVEL]` para o lado de permitir**, e o
controlador havia fixado o critério oposto: estender para negar é seguro, para permitir não é. Só o
dono do projeto pode autorizar essa direção (proibição 13).

## Decisão

**Na lista de veículos, o mecânico não recebe o nome do cliente arquivado.** A coluna do dono mostra,
em texto, que o cliente está arquivado — sem o nome. **Ao abrir o veículo, o nome aparece, marcado**,
porque aí o acesso é pelo identificador e vale a RN-02-014.

Para o **dono da oficina** nada muda: ele vê o nome na lista, e continua podendo pedir a busca por
nome de arquivado com `cliente_arquivado=incluir`.

Busca por **placa e por modelo** continua achando o carro para os dois papéis, arquivado o cliente ou
não. É a busca que o balcão mais usa, e ela não passa pelo nome.

## Alternativas consideradas

- **O nome na lista também**, como a CAD-1B entregou primeiro. Mais prático no balcão, e o mecânico
  passaria a receber cliente arquivado numa lista — com a negativa na busca virando formalidade,
  conforme medido acima.
- **O veículo do cliente arquivado não aparecer para o mecânico.** Leitura mais estrita da RN-02-013, e
  recusada por motivo operacional: tira da tela de quem vai consertar o carro que está no pátio.

## Consequências

- A `RN-02-013` fica honrada na letra: nenhuma lista entrega cliente arquivado ao mecânico.
- A `RN-02-014` fica honrada no propósito: quem chega pelo carro descobre de quem ele é.
- A lista de veículos passa a ter **duas formas** conforme o papel de quem pede. A diferença é
  resolvida no servidor, com o papel lido do banco (RG-016 `[INVIOLÁVEL]`) — nunca escondendo na tela
  um dado que a API mandou.
- A Task 9 nasce com isto: a coluna do dono tem **dois estados** para o mecânico, e o texto de
  "cliente arquivado" é string de interface, sujeita à `RG-008`.
