# Design — Oficina Japan v1

> Escrito em 2026-12-20, a partir da sessão de brainstorming. Formato de produto aprovado
> (alternativa A). Complementa `cobranca-mensalidade.md`, `benchmark-japao.md` e
> `escopo-notas.md`.

## 1. Intenção e porquê

Sistema de gestão para oficinas mecânicas tocadas por brasileiros no Japão, vendido como SaaS
em iene.

O porquê: é produto próprio, tocado por fundador solo, dentro de uma tese de ticket recorrente,
autoatendimento e aquisição por indicação em comunidade — sem venda consultiva e sem tráfego
pago. O recorte do público existe porque a comunidade brasileira no Japão é densa, concentrada
em polos (Hamamatsu, Oizumi) e falante de português, o que é exatamente o terreno onde
indicação funciona sem anúncio.

**O diferencial não é função — é idioma, suporte em português e entrada sem implantação.**
Em função pura o incumbente japonês ganha: a Broadleaf tem mais de 30.000 oficinas instaladas,
integração com fornecedor de peças e suporte por telefone em japonês. O que ele não tem é um
sistema que o dono brasileiro entende sem tradutor e começa a usar sozinho no mesmo dia.

## 2. Objetivos

**v1 — o que precisa existir para a primeira oficina pagar:**
- Ordem de serviço: cliente, veículo, serviços executados, peças consumidas, valor, status,
  situação de pagamento (pago / pendente) e forma de pagamento
- Orçamento, com saída em PDF A4 para imprimir e entregar
- Cadastro de clientes
- Cadastro de veículos (entidade própria, ver 5.2)
- Cadastro de serviços e peças (catálogo de itens para montar a OS)
- Aviso de shaken: lista de veículos vencendo em 90, 60 e 30 dias, com texto pronto para envio
- Interface em português e japonês, escolhida por usuário
- Moeda iene em todo o sistema
- Assinatura cobrada em iene via Paddle

**v2 — sequência imediata, fora da primeira entrega:**
- Movimento de estoque (entrada por compra, saída por consumo na OS, saldo e custo)
- Cadastro de fornecedores

## 3. Não-objetivos

Explicitamente fora da v1, sem juízo de valor — são decisões de fasagem:
- Qualquer documento fiscal ou legal japonês: 分解整備記録簿, 指定整備記録簿, OSS, nota fiscal
- Estoque e fornecedores (ficam para a v2)
- Envio automático do aviso de shaken (LINE/SMS) — ver 6.3
- Aplicativo de loja (App Store / Play Store)
- Operação offline e sincronismo
- Catálogo bilíngue de serviços e peças para impressão ao cliente final
- Agendamento de entrada (入庫予約), carro reserva, funilaria, revenda de usados

## 4. Anti-objetivos

O que faria este projeto fracassar mesmo funcionando:

1. **Competir por função com o incumbente japonês.** Se a conversa de venda virar comparação
   de lista de recursos, perdemos. O produto tem que ser escolhido por idioma e entrada, não
   por ter mais telas.
2. **Exigir implantação, treinamento ou migração de dados assistida.** Mata o autoatendimento
   e torna o fundador solo o gargalo.
3. **Exigir suporte em japonês.** Qualquer caminho que leve o usuário a precisar falar japonês
   com a gente (ou nós com um órgão japonês) está fora.
4. **Tornar o cadastro bilíngue obrigatório.** Pedir nome em japonês de cada serviço no cadastro
   trava o uso no primeiro dia.
5. **Complicar a operação.** O pedido original foi "completo porém simples". Toda tela que o
   dono de oficina de três pessoas não usaria semanalmente é candidata a sair.

## 5. Restrições

### 5.1 Cobrança (decidida, ver `cobranca-mensalidade.md`)
- Merchant of Record: Paddle. Preço em JPY, saldo em USD, repasse mensal.
- **Só vira cliente quem paga com cartão.** Konbini e furikomi ficam fora — é filtro de mercado
  anterior a qualquer tela.
- JPY é moeda de zero casas decimais; cobrança mínima ¥100.
- Custo: 5% + US$ 0,50 por venda; repasse mensal até o dia 15, mínimo US$ 100 acumulado.
- JCT: serviço digital B2B usa reverse charge; não há registro na NTA. A fatura da assinatura
  sai no nome do Paddle.
- Brasil: NFS-e de exportação a cada recebimento, com câmbio vinculado ao CNPJ. Fato gerador na
  disponibilização do recurso na conta internacional.

### 5.2 Mercado
- Piso de preço do setor: ¥6.000/mês. Faixa típica de nuvem especializada: ¥8.000–30.000/mês.
  Não há pressão por ticket muito baixo.
- Universo alcançável: provavelmente algumas centenas de oficinas no Japão inteiro, numa
  população brasileira de ~210 mil que vem encolhendo desde 2008.
- Rotina da oficina: pelas conversas com interessados, não difere da oficina brasileira.

### 5.3 Operação do fundador solo
- Sem instalação em máquina de cliente.
- Sem instância por cliente: base multi-inquilino única.
- Suporte assíncrono, em português.

## 6. Alternativas consideradas

**A — Aplicação web multi-inquilino. ESCOLHIDA.**
Um código, navegador no balcão e no celular. Zero instalação, que é o trunfo contra ¥500.000 de
implantação do incumbente. PDF A4 para o papel que a oficina entrega. Troca aceita: não ganha
vitrine de loja de aplicativo — o canal é indicação e comunidade, que já era a tese.

**B — Aplicativo de loja primeiro.** Descartada. A vitrine japonesa não é onde oficina procura
sistema de gestão; ferramenta B2B não é descoberta por busca em loja. Soma revisão de loja a
cada versão, cobrança da Apple (15–30%) atropelando o Paddle, e um balcão que ainda precisa
imprimir A4.

**C — Desktop instalado, igual ao incumbente.** Descartada. Fundador solo não sustenta
instalação, atualização e suporte remoto em máquina de cliente do outro lado do mundo, e joga
fora o único trunfo real: entrar sem implantação.

## 7. Decisões de construção

Escolhas de ferramenta são conveniência do projeto e foram tomadas por Claude, revisáveis:

- **Formato:** aplicação web responsiva, PWA instalável (vira ícone no celular sem passar por
  loja). Online-first, sem sincronismo offline na v1.
- **Multi-inquilino:** base única com `tenant_id` em todas as tabelas e isolamento no banco
  (row-level security no PostgreSQL), não instância por cliente.
- **Stack proposta:** PostgreSQL; backend em TypeScript (Node) com API REST; frontend React com
  Vite. Motivo: é o terreno mais batido para SaaS multi-inquilino pequeno, o que importa quando
  o desenvolvimento é conduzido por IA e o suporte é de uma pessoa só.
- **Saídas impressas:** PDF A4 gerado no servidor (orçamento, ordem de serviço).
- **Fuso e datas:** toda data operacional em JST. Vencimento de shaken é data, não timestamp.
- **Moeda:** iene com zero casas decimais em todo o sistema, inclusive em cálculo de total.
- **消費税 (imposto de consumo) no orçamento:** o orçamento e a fatura que a oficina entrega ao
  cliente dela precisam exibir o imposto de consumo. Isso é aritmética e apresentação, não
  documento fiscal, e entra na v1: alíquota configurável por inquilino, com escolha entre preço
  com imposto embutido (内税) e imposto destacado (外税).

### 7.1 Veículo como entidade própria
Em oficina o histórico pertence ao carro, não ao cliente: placa, modelo, ano, quilometragem e
tudo que já foi feito nele. Um veículo pode trocar de dono; o histórico fica. Decidido assim
porque é caro consertar depois.

### 7.2 Idioma
- Interface nos dois idiomas desde o início, escolhida por usuário.
- Cadastro de serviço e de peça já nasce com **campo para um segundo nome**, não usado na v1 —
  custa nada agora e custa uma migração depois.
- Texto livre (observação da OS) permanece em um idioma só, sem tradução.
- Saídas impressas da v1 saem em português, porque a clientela da oficina é majoritariamente
  brasileira.

### 7.3 Aviso de shaken
É o recurso de retenção do produto, e não é documento legal — é uma data.

Justificativa: no setor japonês, controlar vencimento e preparar os avisos consome 15 a 20 horas
por mês; os sistemas atribuem +15% na taxa de entrada de veículo a esse controle; a prática
padrão é contato em três ondas, 90/60/30 dias antes.

v1: tela com veículos por dias restantes, marcando os ainda não avisados, mais registro de que
houve aviso (data e canal) para não avisar duas vezes. O texto da mensagem sai pronto para o
dono copiar e enviar.

**A verificar antes de automatizar o envio:** no Japão o canal padrão migrou para LINE, e a
comunidade brasileira também vive no LINE — mas não está verificado que exigências a conta
oficial do LINE faz a uma empresa estrangeira. Enquanto isso não estiver respondido, o envio
automático fica fora.

## 8. Deixado para quem constrói

- Modelagem de nome de cliente: japonês usa kanji + kana, e brasileiro usa alfabeto latino.
  Decidir se há campo de leitura (furigana) ou campo único. **Decidido pelo ADR-0018:** campo
  de nome em qualquer escrita mais campo de leitura em kana, opcional.
- Formato da placa japonesa (região + classificação + kana + número) — validar ou aceitar livre.
  **Decidido pelo ADR-0019:** aceita livre, com aviso que não bloqueia.
- Estrutura de permissão dentro da oficina (dono x mecânico), se houver na v1. **Decidido pelo
  ADR-0020:** dois papéis, cobrados desde a CAD-1.
- Organização de repositório, documentação e pasta `.claude`, seguindo o padrão já usado nos
  outros projetos (referência: Aferi).
- Nome do produto e identidade visual dentro do portfólio.

## 9. Decisões tomadas por Claude após a revisão

O documento passou por um engenheiro que não acompanhou a conversa. Os pontos abaixo ele
levantaria como dúvida; foram resolvidos aqui, e são escolhas minhas, revisáveis.

### 9.1 Mão de obra: os dois modelos, desde o início
O catálogo de serviços aceita **preço fixo** ou **tempo padrão**. O inquilino configura uma
taxa-hora (レバーレート); quando o item tem tempo padrão e não preço, a linha da OS calcula
tempo × taxa. Motivo: o mercado japonês trabalha por taxa-hora e a oficina brasileira mistura os
dois — suportar só um dos modelos é o mesmo erro que o veículo virar campo do cliente, caro de
consertar depois. A linha da OS guarda o valor apurado, não recalcula pelo catálogo atual.

### 9.2 Mecânico responsável na OS
Campo opcional na OS desde a v1, sem controle de permissão associado. Custa um campo e é a base
de qualquer relatório de produtividade depois.

### 9.3 Importação de planilha, autoatendida
A tela de shaken só tem valor depois que os veículos estiverem cadastrados, e nenhum dono vai
digitar centenas de carros antes de ver utilidade. Entra na v1 um **importador de CSV/planilha
operado pelo próprio dono** (cliente, veículo, data de vencimento). Isso não contraria o
anti-objetivo 2: o que está proibido é migração assistida por nós, não um importador
autoatendido.

### 9.4 O japonês não bloqueia o lançamento
A infraestrutura de i18n entra completa na v1, com português 100% traduzido. O japonês das
telas entra na sequência, sem mudança de arquitetura. Motivo: a clientela da oficina é
majoritariamente brasileira, as saídas impressas da v1 saem em português, e colocar revisão
nativa de japonês no caminho crítico atrasaria o lançamento por um ganho que não é o da primeira
venda. Quem usa a interface em japonês é funcionário japonês ou nikkei da oficina — não o
cliente final.

### 9.5 Hospedagem em região de Tóquio
Os dados são de pessoas no Japão e o balcão sente latência. Hospedar na região de Tóquio.

### 9.6 Documentos legais
Termos de uso e política de privacidade em português na v1; versão japonesa junto com a
interface japonesa. A compra da assinatura em si é coberta pelos termos do Paddle, que é o
vendedor de registro. **Risco conhecido, não resolvido:** a APPI (lei japonesa de dados
pessoais) e a transferência internacional de dados. Não é bloqueio de construção, mas precisa
de leitura antes de divulgação ampla.

## 10. Decisões de Gustavo após a revisão

### 10.1 A OS controla recebimento, de forma simples
A ordem de serviço guarda o valor, se foi pago e em que forma. **Não** entra pagamento parcial,
relatório de pendências nem fechamento de caixa — isso seria módulo financeiro, e viola
"completo porém simples". Consequência para o modelo: situação de pagamento e forma de pagamento
são campos da OS, não entidades de um razão.

### 10.2 As oficinas-alvo executam o shaken
Confirmado: são oficinas que fazem o shaken, não apenas manutenção com encaminhamento. A
premissa da seção 7.3 se sustenta — o aviso de vencimento gera trabalho direto para a própria
oficina, e por isso continua sendo o recurso de retenção do produto.

### 10.3 Assinatura: plano único, sem teste grátis
Um plano só, cobrado desde o primeiro dia, sem período de teste. Consequência: não há estado de
teste nem expiração, não há limite de recurso por plano e não há contador de uso no modelo de
dados. A máquina de estados da assinatura se resume a ativa / inadimplente / cancelada.

Falta definir o preço em iene. A faixa do mercado é ¥6.000 de piso e ¥8.000–30.000 típico
(`benchmark-japao.md`); não bloqueia a construção.

### 10.4 Fundação: copia o chassi do portfólio e diverge
Login, multi-inquilino, geração de PDF, i18n e Docker saem do que já existe nos outros sistemas,
copiados para dentro deste projeto. **Não** se cria pacote compartilhado versionado entre
projetos — um fundador solo não deve manter biblioteca interna. Cada projeto diverge livremente
depois da cópia.
