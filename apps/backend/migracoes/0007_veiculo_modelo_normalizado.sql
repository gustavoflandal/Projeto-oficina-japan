-- CAD-1B — Forma normalizada do modelo do veículo (DOC-03 §6).
--
-- A lista de veículos procura por placa, modelo ou cliente. Placa e nome do cliente já têm a forma
-- normalizada gravada; o modelo não tinha, e sem ela `ＣＯＲＯＬＬＡ` não é achado por `corolla`
-- nem `ホンダ　フィット` por `ふぃっと`. Como nas demais, quem a calcula é a APLICAÇÃO
-- (comum/forma-normalizada.ts, normalizarTexto): o banco guarda e compara.
--
-- Sem piso de "não vazia": a RN-03-002 recusa modelo vazio depois de retirados os espaços das
-- pontas, e não modelo só de separadores. Forma vazia não casa termo nenhum.
--
-- A tabela pode já ter linha, e tem FORCE: preencher as linhas antigas pediria update sem contexto
-- de oficina, que não passa. A coluna nasce com vazio nas linhas que existirem (o valor constante
-- não regrava a tabela nem passa pela política) e perde o valor padrão na instrução seguinte, para
-- que linha NOVA sem a forma seja recusada em vez de sumir da busca calada. Linha anterior a esta
-- migração só é achada pelo modelo depois de o modelo ser gravado de novo; nenhuma foi criada pela
-- aplicação, que não tinha rota de veículo.
alter table oficina.veiculo
  add column modelo_normalizado text collate "C" not null default '';
alter table oficina.veiculo
  alter column modelo_normalizado drop default;
