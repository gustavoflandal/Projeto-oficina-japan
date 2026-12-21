# Escopo — notas de brainstorming (em aberto)

> Sessão iniciada em 2026-12-20. Documento vivo: ainda não é design aprovado.

## Premissas do produto

- SaaS de gestão para oficina mecânica, completo de propósito porém simples e intuitivo.
- Diferencial / recorte: oficinas tocadas por brasileiros no Japão.
- Moeda padrão do sistema: iene.
- Nasce dentro da tese de produto próprio: ticket baixo, autoatendimento, aquisição por
  comunidade e indicação, sem venda consultiva e sem tráfego pago.

## Leitura de mercado (2026-12-20)

**A favor do recorte:**

- 210.014 brasileiros residindo legalmente no Japão.
- Concentração em polos: Oizumi (GU) e Hamamatsu (SZ). Em Oizumi os brasileiros chegam a cerca
  de 20% dos pouco mais de 40 mil habitantes.
- Comunidade densa e falante de português = terreno onde indicação funciona sem anúncio pago.
  Casa com o canal de aquisição pretendido.

**Contra, e é o mesmo número de outro ângulo:**

- A população já foi de 317 mil em 2008 e hoje está em torno de 211 mil. Mercado que encolhe.
- Quantas dessas pessoas tocam oficina? Provavelmente algumas centenas no país inteiro.
- Ticket baixo x algumas centenas de clientes possíveis = conta apertada.

**Saídas para essa conta, a decidir:**

1. Subir o ticket.
2. O mesmo produto servir também revenda de usados, funilaria e lavagem.
3. Tratar o Japão como cabeça de ponte de um produto que depois vai para o Brasil.

## Restrições já herdadas

- Cobrança via Paddle (ver `cobranca-mensalidade.md`): só vira cliente quem paga com cartão.
  Konbini e furikomi ficam de fora no começo.
- O Fiscal-Hub do portfólio não serve aqui: documento fiscal japonês não tem nada a ver com o
  brasileiro. Este produto é genuinamente standalone dentro do portfólio.

## Tensão a resolver

"Completo porém simples" briga consigo mesmo. Definir o que fica de fora é tão importante
quanto definir o que entra.

## Perguntas em aberto

1. **(na mesa agora)** Que oficina é essa no dia a dia? Oficina registrada que faz 車検 (shaken,
   a inspeção obrigatória) e emite documento oficial, ou mecânica de bairro que troca óleo,
   pneu e freio e atende o conterrâneo que não fala japonês?
   - Caso A: o produto é máquina de documento em japonês, com prazo legal e responsabilidade.
   - Caso B: o produto é ordem de serviço, histórico do carro e cobrança.
   - São dois sistemas bem diferentes com o mesmo nome.
2. Há contato real com alguma dessas oficinas hoje? (acesso à comunidade = viabilidade do canal)
3. Idioma de saída dos documentos: português para o operador, japonês para o cliente final?
4. Ticket pretendido em iene.
5. O que entra no "completo": peças, estoque, financeiro, agenda, fotos do serviço?

## Próximos passos do processo

1. Responder a pergunta 1 (tipo de oficina).
2. Levantar as alternativas de construção, escolher uma.
3. Escrever o design doc.
4. Aprovar o design, só então planejar implementação.

---

## Decisões de 2026-12-20 (segunda rodada)

**Ordem de prioridade do estudo de viabilidade:**
1. Cobrança da mensalidade do usuário (resolvido — ver `cobranca-mensalidade.md`).
2. Atender a necessidade da oficina sem complicar a operação.

**Tipo de oficina: mecânica de operação, não emissora de documento oficial.**
Documentos fiscais japoneses estão **fora desta fase**. Resolve a pergunta 1 em aberto.

**Escopo do núcleo (declarado):**
- Controle de serviços
- Cadastro de clientes
- Movimento de estoque
- Cadastro de fornecedores
- Ordem de serviço

**Idioma:** dois idiomas, português e japonês.

## Perguntas em aberto (atualizado)

1. ~~Que oficina é essa?~~ Respondido: mecânica de operação, sem documento oficial.
2. ~~Quem é o cliente da oficina?~~ Respondido: a maioria é brasileira. Consequência: japonês
   fica como interface (barato, entra já); catálogo bilíngue de serviços e peças para impressão
   ao cliente final fica para depois, não no núcleo.
3. Há contato real com alguma dessas oficinas hoje?
4. Ticket pretendido em iene.
5. Como tratar a data de vencimento do 車検 (shaken) sem emitir documento — proposta em
   discussão: guardar a data por veículo e avisar, sem gerar papel oficial.

**Idioma — decisão derivada (2026-12-20):**
- Interface nos dois idiomas desde o início, escolhida por usuário. Custo baixo.
- Dado em dois idiomas (catálogo de serviços e peças cadastrado em PT e JA, para o papel sair
  em japonês) fica fora do núcleo enquanto a clientela for majoritariamente brasileira.
- Texto livre de observação permanece em um idioma só.

**Veículo como cadastro próprio (proposta de Claude, aceita por omissão até objeção):**
em oficina o histórico pertence ao carro, não ao cliente — placa, modelo, ano, quilometragem e
tudo que já foi feito nele. Muda o modelo de dados e é caro consertar depois.

**Rotina da oficina (2026-12-20):** pelas conversas com interessados, a rotina não difere da
oficina brasileira. Seguir por esse pressuposto. Benchmark japonês levantado em
`benchmark-japao.md`.

**Proposta de reordenação do núcleo (a confirmar):** entregar primeiro ordem de serviço +
orçamento + cliente/veículo + aviso de shaken; estoque e fornecedores na sequência. Baseado na
recomendação de fasagem do próprio setor japonês para oficina de 1 a 3 pessoas.
