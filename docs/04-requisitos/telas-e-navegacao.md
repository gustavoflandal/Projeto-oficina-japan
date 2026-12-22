# Telas e navegação

Estado: Rascunho inicial · 20/12/2026

A v1 cabe em poucas telas. O critério: tela que o dono de uma oficina de três pessoas não usaria
semanalmente é candidata a sair.

| Tela | O que mostra | O que o usuário faz |
| --- | --- | --- |
| Início | Veículos com shaken vencendo e OS abertas | Entra direto no que gera trabalho |
| Ordem de serviço | Cliente, veículo, linhas de serviço e peça, total com imposto, situação de pagamento | Abre, edita, conclui, imprime |
| Orçamento | Mesma estrutura da OS, sem efeito operacional | Gera PDF, converte em OS |
| Clientes | Lista e ficha | Cadastra, edita, vê veículos do cliente |
| Veículos | Lista e ficha com histórico e vencimento do shaken | Cadastra, edita, vê o que já foi feito no carro |
| Catálogo | Serviços e peças, com preço fixo ou tempo padrão | Cadastra e ajusta preço |
| Aviso de shaken | Veículos por dias restantes, destacando os não avisados | Marca como avisado, copia o texto da mensagem |
| Importação | Pré-visualização da planilha e erro por linha | Confere e confirma |
| Assinatura | Situação da assinatura e acesso ao portal do Paddle | Regulariza pagamento |
| Configuração | Taxa-hora, imposto, janelas de aviso, idioma, dados da oficina | Ajusta os parâmetros |

## Navegação

Barra lateral fixa com Início, OS, Clientes, Veículos, Catálogo, Shaken e Configuração. No
celular, as mesmas entradas em menu inferior reduzido: Início, OS e Veículos.

Permissão dono × mecânico decidida pelo ADR-0020: o mecânico vê as telas de operação e não mexe
em preço, catálogo e assinatura, nem arquiva cliente ou veículo. A tela **Início** depende do
DOC-05 e do DOC-06; enquanto ela não existir, a entrada leva à lista de clientes (DOC-02 §6).
