-- CAD-1 — A leitura em kana sai do cadastro de cliente (ADR-0022, que substitui o ADR-0018).
--
-- As oficinas atendem 99% de clientes brasileiros: o campo de leitura (furigana), que existia para
-- ordenar e procurar nome japonês, era um campo a mais em todo cadastro para servir a 1 em 100. A
-- busca passa a procurar só no nome (RN-02-004), a lista ordena só pela forma normalizada do nome
-- (RN-02-005), e a RN-02-003 deixou de existir.
--
-- Saem as duas colunas, o índice de busca por leitura e as duas restrições que só existiam por
-- causa delas. A 0004 não se edita: o migrador recusa migração aplicada que mudou de conteúdo.
--
-- O QUE ESTA MIGRAÇÃO APAGA: a leitura de todo cliente que a tiver gravada. É irreversível, e é o
-- que a decisão aceita — está escrito no ADR-0022 que, se um dia o campo voltar, o dado terá de ser
-- preenchido à mão. O resto da linha não é tocado.
--
-- O que NÃO sai, e não é desta migração tirar: nome_normalizado e telefone_normalizado, com os
-- pisos e a ordenação "C" (largura total é do teclado, não do cliente); tudo de oficina.veiculo —
-- placa, forma normalizada, vencimento do shaken; e as colunas de idioma
-- (plataforma.empresa.idioma_padrao, plataforma.usuario.idioma), que ficam no banco, sem uso.
--
-- A tabela pode já ter linha, e tem FORCE. Retirar coluna, índice e restrição não lê nem regrava
-- linha: funciona para o dono do banco, sem superusuário e sem contexto de oficina. O teste de
-- migrações aplica esta pasta com dono comum sobre um cliente que tem leitura gravada.

-- Explícitos, e antes das colunas: o que sai fica escrito, em vez de sair por arrasto.
drop index oficina.cliente_por_leitura;
alter table oficina.cliente
  drop constraint cliente_leitura_com_forma_normalizada,
  drop constraint cliente_leitura_normalizada_preenchida,
  drop column leitura,
  drop column leitura_normalizada;
