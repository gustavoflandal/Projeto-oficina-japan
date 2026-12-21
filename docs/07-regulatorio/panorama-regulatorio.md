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

**[LACUNA-001]** Exigências concretas da APPI para operador estrangeiro de pequeno porte, e o
que a política de privacidade precisa dizer. Decidido hospedar na região de Tóquio (ADR-0013), o
que reduz, mas não elimina, a questão.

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
