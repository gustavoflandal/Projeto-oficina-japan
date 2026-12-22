# Modelo de dados

Estado: Rascunho para revisão · 20/12/2026

Esqueleto conceitual. Campos e tipos exatos ficam para a sessão FND-2 e seguintes.

## Entidades da v1

| Entidade | Dono | Observação |
| --- | --- | --- |
| inquilino | Sistema | A oficina. Guarda os parâmetros do catálogo de parâmetros |
| usuario | Sistema | Pertence a um inquilino; idioma próprio |
| assinatura | Sistema | Situação (ativa, inadimplente, cancelada) e referência externa do Paddle |
| cliente | Inquilino | Pessoa ou empresa atendida pela oficina |
| veiculo | Inquilino | **Entidade própria** (ADR-0004). Placa, modelo, ano, quilometragem, vencimento do shaken |
| item_catalogo | Inquilino | Serviço ou peça. Preço fixo **ou** tempo padrão (ADR-0009); peça já tem campo de custo |
| ordem_servico | Inquilino | Cliente, veículo, situação, mecânico responsável, pagamento, forma |
| linha_os | Inquilino | Item, quantidade, valor apurado na emissão (RG-005) |
| aviso_shaken | Inquilino | Veículo, janela, data e canal do aviso |
| importacao | Inquilino | Arquivo, pré-visualização, resultado por linha |

## Regras que o modelo precisa sustentar

- Toda tabela de dado de oficina tem inquilino e RLS (RG-001).
- Valor em inteiro de iene (RG-002, RG-003).
- Vencimento de shaken é `date`, não `timestamp` (RG-004).
- `linha_os` não referencia preço vivo do catálogo: copia o valor (RG-005).
- `item_catalogo` tem campo para segundo nome, não usado na v1 (ADR-0007).

## Em aberto

- ~~`[LACUNA-011]`~~ Nome de cliente: campo de nome em qualquer escrita e campo de leitura em
  kana, opcional, com busca nos dois (ADR-0018). Detalhe no DOC-02.
- ~~`[LACUNA-012]`~~ Permissão dentro do inquilino: papel de dono e de mecânico na coluna
  `plataforma.usuario.papel`, lido no banco a cada pedido (ADR-0020). Migração `0003`.
- Orçamento: entidade separada ou estado da OS. Decisão do construtor na sessão OS-1A.
