# Decisões (ADR)

Um arquivo por decisão, no modelo de `docs/_modelos/adr-modelo.md`. Decisão não registrada não
vale. ADR não se apaga: substitui-se.

Último número usado: **0036**.

| ADR | Decisão | Estado |
| --- | --- | --- |
| 0001 | Paddle como vendedor de registro da assinatura | Aceita |
| 0002 | Público: oficinas de brasileiros no Japão | Aceita |
| 0003 | Aplicação web multi-inquilino, sem loja de aplicativo | Aceita |
| 0004 | Veículo como entidade própria | Aceita |
| 0005 | Núcleo da v1 e estoque na v2 | Aceita |
| 0006 | Documento legal japonês fora do escopo | Aceita |
| ~~0007~~ | Interface bilíngue, com o japonês fora do caminho crítico | Substituída pelo ADR-0022 |
| 0008 | Aviso de shaken como recurso de retenção, sem envio automático | Aceita |
| 0009 | Mão de obra por preço fixo e por taxa-hora | Aceita |
| 0010 | Recebimento simples na ordem de serviço, sem módulo financeiro | Aceita |
| 0011 | Plano único, sem teste grátis | Aceita |
| 0012 | Fundação copiada do portfólio, sem pacote compartilhado | Aceita |
| 0013 | Hospedagem na região de Tóquio | Aceita |
| 0014 | Importador de planilha autoatendido | Aceita |
| 0015 | Stack herdada do portfólio | Aceita (leitura a confirmar) |
| 0016 | Imposto de consumo exibido no orçamento | Aceita |
| 0017 | Modelo de IA conforme a complexidade | Aceita |
| ~~0018~~ | Nome do cliente com campo de leitura opcional | Substituída pelo ADR-0022 |
| 0019 | Placa aceita livre, com aviso quando não parece japonesa | Aceita |
| 0020 | Dois papéis dentro da oficina: dono e mecânico | Aceita |
| 0021 | Sessão em cookie HttpOnly emitido pela API | Aceita (leitura a confirmar) |
| 0022 | O japonês sai do cadastro e da interface; o que é do país fica | Aceita |
| 0023 | O balcão primeiro, o celular responsivo | Aceita |
| 0024 | Rota de leitura da sessão atual | Aceita |
| 0025 | Sair da sessão: o que faz e o que não faz | Aceita |
| 0026 | A marca da sessão viaja no pedido | Aceita |
| 0027 | Arquivado: o mecânico vê ao abrir o veículo, não na lista | Aceita |
| 0028 | Filtro de veículo arquivado na lista, só para o dono | Aceita |
| 0029 | Documento técnico em `bytea`, nunca em objeto grande | Aceita |
| 0030 | O catálogo identifica o modelo por marca, modelo, ano e motorização | Aceita |
| 0031 | Envio de arquivo em corpo bruto; `multipart/form-data` recusado | Aceita |
| 0032 | A base de marcas e modelos entra como uso global, lida por função | Aceita |
| 0033 | A primeira grafia cadastrada é a que vale; adoção silenciosa | Aceita |
| 0034 | Chave estrangeira nova desliga o `FORCE` na transação e religa | Aceita |
| 0035 | Renomear é livre e avisa quando o nome existe na base | Aceita |
| 0036 | LACUNA-001 estreitada a quatro entregas; mínimo de informações como princípio | Aceita |

## Leitura a confirmar

O ADR-0015 foi aceito a partir de um "sim" a uma pergunta de duas opções, e substitui a redação
do design aprovado quanto ao frontend. Registrado no próprio ADR.
