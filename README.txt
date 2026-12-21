================================================================================
 OFICINA JAPAN
 Sistema de gestão para oficinas mecânicas de brasileiros no Japão
================================================================================

 Situação em 20/12/2026: design aprovado, especificação em rascunho.
 Nenhum código escrito. Nenhuma sessão de implementação executada.

 "Oficina Japan" é nome de pasta e de repositório. O produto ainda não tem
 nome (LACUNA-010).

--------------------------------------------------------------------------------
 1. O QUE É
--------------------------------------------------------------------------------

 Sistema de gestão vendido como SaaS para oficinas mecânicas tocadas por
 brasileiros no Japão. Moeda padrão: iene. Interface em português e japonês.

 Público: oficina de 1 a 5 pessoas, dono brasileiro, estabelecida no Japão,
 que executa o shaken além da manutenção corrente, com clientela
 majoritariamente brasileira.

 O problema que resolve: a oficina toca a operação em papel e planilha. Montar
 um orçamento à mão leva de 20 a 30 minutos, e controlar o vencimento do shaken
 mais preparar os avisos consome de 15 a 20 horas por mês. Existe software
 japonês que resolve isso, e é bom. O que não existe é software que o dono
 brasileiro consiga avaliar, contratar e usar sem depender de alguém que leia
 japonês.

 O diferencial não é função: é idioma, suporte em português e entrada sem
 implantação. Em comparação de recursos, o incumbente japonês ganha — tem mais
 de 30.000 oficinas instaladas, integração com fornecedor de peças e suporte por
 telefone. O que ele cobra é de ¥500.000 a ¥1.200.000 de implantação e um
 contrato que começa com um vendedor na sala.

--------------------------------------------------------------------------------
 2. ESCOPO DA PRIMEIRA VERSÃO
--------------------------------------------------------------------------------

 Entra na v1:
   - Ordem de serviço, com recebimento simples (pago ou pendente, e a forma)
   - Orçamento, com saída em PDF A4
   - Cadastro de clientes
   - Cadastro de veículos, como entidade própria, com histórico por carro
   - Catálogo de serviços e peças, com preço fixo ou tempo padrão x taxa-hora
   - Aviso de vencimento do shaken, em janelas de 90, 60 e 30 dias
   - Importador de planilha, operado pelo próprio dono da oficina
   - Interface com i18n completo e português 100% traduzido
   - Assinatura em plano único, cobrada em iene pelo Paddle

 Fica para a v2:
   - Movimento de estoque e cadastro de fornecedores

 Está fora do produto, não adiado:
   - Documento legal ou fiscal japonês (registros regulamentados, OSS)

--------------------------------------------------------------------------------
 3. COMO A DOCUMENTAÇÃO ESTÁ ORGANIZADA
--------------------------------------------------------------------------------

 docs/00-visao ........... Visão do produto, glossário (inclui os termos
                           japoneses) e o design aprovado da v1
 docs/01-mercado ......... Estudo de mercado, concorrentes e fontes
 docs/02-estrategia ...... Estratégia, roteiro, lacunas em aberto, cobrança da
                           assinatura e as notas do brainstorming
 docs/03-decisoes ........ Registros de decisão (ADR), um arquivo por decisão.
                           17 registros
 docs/04-requisitos ...... Documento mestre (DOC-00), módulos, telas,
                           parâmetros e plano de sessões
 docs/05-arquitetura ..... Arquitetura, modelo de dados, segurança e
                           multiempresa, API e eventos, operação e qualidade
 docs/06-marca ........... Nome e identidade visual (em aberto)
 docs/07-regulatorio ..... Imposto japonês, APPI, fronteira legal e lado Brasil
 docs/relatorios ......... Relatórios das sessões de implementação (vazio)
 docs/_modelos ........... Modelos de ADR, de módulo e de relatório
 .claude ................. Time de agentes e skills do projeto
 CLAUDE.md ............... Instruções permanentes para as sessões

--------------------------------------------------------------------------------
 4. POR ONDE COMEÇAR
--------------------------------------------------------------------------------

 1. docs/00-visao/visao-do-produto.md
    O que é o produto e para quem.

 2. docs/00-visao/design-aprovado-v1.md
    O design aprovado: objetivos, não-objetivos, anti-objetivos, restrições,
    alternativas consideradas e decisões de construção.

 3. docs/04-requisitos/00-documento-mestre.md
    Regras globais, stack, mapa da especificação e proibições. Em conflito com
    qualquer outro documento, este vence.

 4. docs/03-decisoes/README.md
    O que já foi decidido e o que ainda é proposta.

 5. docs/02-estrategia/lacunas-em-aberto.md
    O que precisa ser respondido antes de avançar.

--------------------------------------------------------------------------------
 5. ANTES DA PRIMEIRA SESSÃO DE IMPLEMENTAÇÃO
--------------------------------------------------------------------------------

 Três bloqueios, nesta ordem:

 1. Confirmar o ADR-0015 (stack). Ele diverge da redação do design aprovado,
    por consequência da decisão de copiar a fundação do portfólio. Enquanto
    estiver como Proposta, nenhuma sessão começa.

 2. Fechar a LACUNA-008: conta Paddle aberta, aprovada para vendedor brasileiro
    e com sandbox. Sem sandbox não se constrói nem se testa o checkout.

 3. Fechar a LACUNA-007: capacidade de desenvolvimento por semana, que
    dimensiona o tamanho das fatias.

--------------------------------------------------------------------------------
 6. CONVENÇÕES
--------------------------------------------------------------------------------

 - Um assunto por arquivo, em Markdown, nomes em minúsculas com hífen.
 - Toda decisão relevante vira um ADR numerado em docs/03-decisoes.
   Decisão não registrada não vale. ADR não se apaga: substitui-se.
 - Cada documento abre com uma linha de estado: Rascunho, Em revisão, Aprovado,
   Esqueleto ou Vivo.
 - Proposta ainda não confirmada pelo dono do projeto é marcada como Proposta.
   Nunca se marca como aceita uma recomendação da IA.
 - Número tirado de pesquisa leva a fonte; estimativa própria vai marcada como
   estimativa.
 - Informação que falta vira [LACUNA: ...] no documento e uma linha em
   docs/02-estrategia/lacunas-em-aberto.md.
 - Todo o desenvolvimento é conduzido por IA, com o modelo acompanhando a
   complexidade da tarefa (ADR-0017).

--------------------------------------------------------------------------------
 7. DOCUMENTOS RELACIONADOS
--------------------------------------------------------------------------------

 Cobrança da assinatura, com o estudo completo de Merchant of Record, imposto
 japonês e lado brasileiro: docs/02-estrategia/cobranca-da-assinatura.md

 Benchmark dos sistemas japoneses de oficina, com preços e funções
 consideradas básicas no setor: docs/01-mercado/estudo-de-mercado.md

================================================================================
