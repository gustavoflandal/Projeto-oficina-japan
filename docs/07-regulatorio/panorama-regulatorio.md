# Panorama regulatório

Estado: Rascunho inicial · 20/12/2026

Não é parecer jurídico nem contábil. É o mapa do que precisa de confirmação profissional.

## 1. Imposto de consumo japonês sobre a assinatura (JCT)

- Serviço digital **B2B** prestado do exterior a empresa japonesa usa **reverse charge**: o
  cliente japonês apura e recolhe. O prestador estrangeiro não se registra na NTA para B2B.
- O limite de ¥10 milhões de base conta apenas vendas **B2C** de serviço eletrônico.
- Sistema de nota qualificada (インボイス制度), desde out/2023: comprar de fornecedor não
  registrado dá crédito de 80% até set/2026, 50% até set/2029, zero a partir de out/2029.
- **Efeito prático:** com o Paddle como vendedor de registro, a fatura da assinatura sai no nome
  dele e o tratamento fiscal é dele. Ver ADR-0001.

## 2. Imposto de consumo no orçamento da oficina

Diferente do item 1. A oficina cobra 消費税 do cliente dela, e o orçamento precisa exibir. Isso é
apresentação e aritmética, não documento fiscal: entra na v1 com alíquota por inquilino e escolha
entre 内税 e 外税. Ver ADR-0016.

## 3. Documentos legais japoneses da oficina

分解整備記録簿, 指定整備記録簿, OSS e afins estão **fora do escopo**. Essa é a fronteira que
mantém o produto longe de responsabilidade regulatória japonesa. Ver ADR-0006.

## 4. Dados pessoais (APPI)

Os dados são de pessoas residentes no Japão: nome, contato, veículo. Atrai a APPI e envolve
transferência internacional, já que a operação é conduzida do Brasil.

### O que ficou apurado em 24/12/2026

Três coisas, checadas em fonte pública e **não** em parecer de advogado:

1. **Não há piso de tamanho.** O limite de 5.000 registros que existia antes da emenda de 2015 foi
   removido. Uma oficina com trinta clientes está dentro.
2. **A nacionalidade do titular não entra na conta.** A lei alcança quem trata dado pessoal de
   **pessoas no Japão**, qualquer que seja o país do titular e o país onde o negócio está constituído.
   Um brasileiro morando em Gunma é uma pessoa no Japão.
3. **Ser processador a mando da oficina não isenta, porque o processador está no exterior.** A
   restrição de transferência internacional (Artigo 28) **alcança também o 委託**, que é justamente a
   exceção à restrição local. Como o Brasil não está na lista curta de países reconhecidos (UE e Reino
   Unido), a rota é consentimento informado **ou** destinatário com sistema conforme os padrões da PPC,
   verificado continuamente — na prática, cláusula contratual.

**O que traz o regulador não é cliente insatisfeito, é vazamento.** A notificação é obrigatória para
dado sensível, para dado cujo uso indevido possa causar dano financeiro, para vazamento de origem não
autorizada, e para vazamento que atinja **mais de mil titulares** — número que chega rápido com algumas
dezenas de oficinas.

**[PREMISSA — informada pelo dono do projeto em 24/12/2026, a partir de conversa com um cliente
interessado]** O sistema atenderá só clientes brasileiros, com o mínimo de informações cadastradas, e
isso não é tido como problema dentro da comunidade nikkei. **Vale como premissa de operação, não como
avaliação jurídica**: os itens 1 a 3 acima mostram que ela não afasta a lei. O que ela traz de concreto
e aproveitável é o **mínimo de informações**, adotado como princípio de projeto no ADR-0036.

**[LACUNA-001 — estreitada em 24/12/2026, ver ADR-0036]** Deixou de ser "exigências concretas da APPI"
em aberto e passou a ser **quatro entregas nomeadas**:

| # | Entrega | O que trava enquanto não existir |
| --- | --- | --- |
| 001-a | Texto de finalidade de uso, mostrado antes de cadastrar | O primeiro dado real de cliente e de veículo |
| 001-b | Cláusula de medidas equivalentes no contrato entre o fornecedor e cada oficina | O primeiro dado real de cliente e de veículo |
| 001-c | Resposta a pedido de acesso e de exclusão pelo titular | O primeiro dado real de cliente e de veículo |
| 001-d | Caminho de notificação de vazamento, escrito antes de ser preciso | Qualquer piloto com oficina de verdade |

**Deixou de travar:** o primeiro arquivo técnico real do catálogo. Material da própria oficina — manual,
tabela de torque, procedimento — **não é dado pessoal de ninguém**, e estava preso aqui por arrasto.

Hospedar na região de Tóquio (ADR-0013) reduz o que atravessa fronteira, e não elimina o Artigo 28,
porque a operação segue conduzida do Brasil.

**Antes de haver dinheiro de cliente envolvido**, uma hora de advogado japonês ou de 行政書士 substitui
tudo que está escrito aqui. Não antes.

## 5. Conta oficial do LINE

O canal padrão de aviso no Japão migrou para o LINE.

**[LACUNA-002]** Exigências da conta oficial do LINE para empresa estrangeira. Enquanto não
respondido, o envio automático fica fora e o aviso sai como texto pronto para o dono enviar.
Ver ADR-0008.

## 6. Lado Brasil

Exportação de serviços: sem ISS, sem PIS/Cofins, IOF-câmbio zero. Exige ingresso por canal
oficial de câmbio vinculado ao CNPJ e NFS-e de exportação a cada recebimento, com fato gerador
na disponibilização do recurso na conta internacional. Detalhe em
`docs/02-estrategia/cobranca-da-assinatura.md`.

**[LACUNA-004]** Confirmar com o contador o enquadramento no Simples e o entendimento da
prefeitura sobre resultado do serviço verificado fora do Brasil.
