-- CAD-2A — O veículo passa a apontar para modelo e motorização cadastrados (DOC-10 §3.4,
-- RN-10-004 [INVIOLÁVEL], RN-10-014, RN-10-020), e o piso da placa ganha as duas faixas que a
-- migração 0008 já recusa no catálogo.
--
-- O que muda em oficina.veiculo:
--   - saem `modelo` (texto livre) e `modelo_normalizado` (migração 0007);
--   - entram `modelo_id`, obrigatório e sem valor padrão, e `motorizacao_id`, opcional;
--   - entram duas chaves estrangeiras compostas, que carregam a oficina (RN-10-004):
--       veiculo_modelo_da_mesma_oficina      (empresa_id, modelo_id)
--                                            -> oficina.modelo (empresa_id, id)
--       veiculo_motorizacao_do_mesmo_modelo  (empresa_id, modelo_id, motorizacao_id)
--                                            -> oficina.motorizacao (empresa_id, modelo_id, id)
--     A segunda carrega também o modelo: o banco recusa veículo de um modelo com motorização de
--     outro. Com `motorizacao_id` nulo ela não confere nada (MATCH SIMPLE), e o veículo entra.
--   - o veículo NÃO guarda a marca: ela é lida pelo modelo.
--
-- 1. A GUARDA (RN-10-020). É a primeira instrução: a migração exige oficina.veiculo VAZIA e não
--    converte texto nenhum. Havendo uma linha, de qualquer oficina, o CHECK (false) falha com o
--    nome veiculo_vazia_para_a_0009_rn_10_020, a transação do migrador é desfeita e a tabela
--    fica como estava, com `modelo` e o texto de cada veículo. Partir "Toyota Corolla" em marca
--    e modelo é regra que erra ("Land Rover Defender", "ホンダ フィット"); banco de
--    desenvolvimento com veículo se recria. A guarda é CHECK porque a conferência de CHECK lê as
--    linhas sem passar pela política de RLS (medido na Task 4 da CAD-2A, M4): o dono comum, sem
--    contexto de oficina, enxerga a linha de qualquer oficina. Uma contagem com `select` não
--    serviria: sem contexto ela falha, e dentro de um contexto conta só as linhas daquela oficina.
--
-- 2. AS CHAVES, PELO ADR-0034 (Aceita em 24/12/2026). Esta migração DESLIGA o FORCE ROW LEVEL
--    SECURITY de oficina.veiculo, oficina.modelo e oficina.motorizacao, acrescenta as duas chaves
--    e RELIGA o FORCE nas três. O migrador aplica cada arquivo numa transação só (banco/migrar.ts,
--    `aplicar`), e é nela que as sete instruções correm, sem contexto de oficina.
--
--    Por que não um ADD FOREIGN KEY simples — medido na Task 4, em PostgreSQL 16.15, com dono
--    comum e a política de plataforma.aplicar_rls
--    (apps/backend/test/integracao/chave-composta-sob-force.spec.ts):
--      - sem contexto, com FORCE em qualquer das duas tabelas da chave, o ADD FOREIGN KEY FALHA,
--        mesmo com as duas vazias: a política entra na consulta de validação;
--      - dentro de um contexto ele passa, e marca `convalidated = true` por cima de linha de
--        outra oficina que viola a chave;
--      - com o FORCE desligado nas duas, na mesma transação, a validação lê as linhas de todas as
--        oficinas: entra validada de fato, ou falha com 23503 se houver linha que viola; a
--        transação desfeita devolve o FORCE; e outra sessão que leia ou grave nas tabelas
--        enquanto isso espera a trava do ALTER TABLE.
--    ENABLE ROW LEVEL SECURITY e a política não são tocados: o que se desliga é só a sujeição do
--    DONO da tabela à política, até o fim desta transação.
--
--    Sem NOT VALID. Foi medido como igual ao ADD direto em cada célula da tabela da Task 4, e
--    restrição `convalidated = false` é chave que não afirma nada sobre o que já está gravado.
--
--    O PostgreSQL aceita o COMMIT com o FORCE desligado. Duas travas respondem por isso, e as
--    duas ficam (ADR-0034, "O que esta decisão exige de quem a usar", itens 2 e 4):
--      - a ÚLTIMA instrução deste arquivo é um bloco que lê relrowsecurity e relforcerowsecurity
--        das três tabelas que a migração desligou e lança, com o nome
--        force_religado_na_0009_adr_0034, se alguma não estiver com ENABLE e FORCE. A exceção
--        desfaz a transação do migrador: a migração sem o religar não confirma;
--      - o contrato de tabelas (banco/contrato-de-tabelas.ts, tabelasSemRlsForcado) acusa a
--        tabela sem FORCE em qualquer migração — é o que pega a que esquecer o religar E o bloco.
--    O teste de migrações aplica cópias deste arquivo sem as instruções de religar: com o bloco,
--    exige que a migração falhe e nada fique; sem o bloco, exige a acusação do contrato.
--
-- 3. O PISO DA PLACA. A restrição veiculo_placa_normalizada_na_forma (migração 0004) é trocada
--    por uma que recusa também as formas de LARGURA TOTAL do ASCII, de ！ a ～ (U+FF01 a U+FF5E),
--    e a pontuação e o KANA DE MEIA LARGURA, de ｡ a ﾟ (U+FF61 a U+FF9F) — as mesmas duas faixas
--    da 0008. O NFKC de normalizarPlaca dobra todas, e a forma normalizada de uma placa não as
--    contém; "ＡＢＣ１２３" e "ｼﾅｶﾞﾜ" gravados crus na coluna do índice único passam a ser recusados.
--    O hiragana NÃO entra na lista, ao contrário do catálogo: na placa ele é identificador
--    ("品川300あ1234") e normalizarPlaca não o dobra. Katakana de largura total e kanji também
--    ficam de fora da lista: "スズキ" e "品川" são forma normalizada legítima.
--    Como na 0008, as duas faixas não cobrem ￥ (U+FFE5) nem U+FF5F e U+FF60, e o piso continua
--    sendo uma lista, e não a normalização: o que ele não pega está descrito na 0008.
--    A troca é uma instrução só, sobre a tabela que a guarda do item 1 acabou de provar vazia.
--
-- Nenhuma política e nenhuma concessão de oficina.veiculo muda: a aplicação continua com select,
-- insert e update, sem delete (RN-03-010 [INVIOLÁVEL]). O índice único da placa
-- (veiculo_placa_unica_por_oficina, RN-03-003 [INVIOLÁVEL]) não é tocado.

-- ---------------------------------------------------------------------------
-- 1. A guarda: a tabela tem de estar vazia (RN-10-020)
-- ---------------------------------------------------------------------------
alter table oficina.veiculo
  add constraint veiculo_vazia_para_a_0009_rn_10_020 check (false);
alter table oficina.veiculo
  drop constraint veiculo_vazia_para_a_0009_rn_10_020;

-- ---------------------------------------------------------------------------
-- As colunas
-- ---------------------------------------------------------------------------
-- A restrição veiculo_modelo_preenchido é da coluna `modelo` e sai com ela.
alter table oficina.veiculo
  drop column modelo,
  drop column modelo_normalizado;
-- Sem valor padrão: veículo sem modelo é recusado pelo banco (RN-10-014).
alter table oficina.veiculo
  add column modelo_id uuid not null,
  add column motorizacao_id uuid;

-- ---------------------------------------------------------------------------
-- 2. As chaves (ADR-0034): desligar o FORCE, acrescentar, religar — na transação do migrador
-- ---------------------------------------------------------------------------
alter table oficina.veiculo no force row level security;
alter table oficina.modelo no force row level security;
alter table oficina.motorizacao no force row level security;

alter table oficina.veiculo
  add constraint veiculo_modelo_da_mesma_oficina
    foreign key (empresa_id, modelo_id) references oficina.modelo (empresa_id, id),
  add constraint veiculo_motorizacao_do_mesmo_modelo
    foreign key (empresa_id, modelo_id, motorizacao_id)
    references oficina.motorizacao (empresa_id, modelo_id, id);

alter table oficina.veiculo force row level security;
alter table oficina.modelo force row level security;
alter table oficina.motorizacao force row level security;

-- Os veículos de um modelo: a contagem da tela de marcas e modelos e a conferência da chave.
create index veiculo_por_modelo on oficina.veiculo (empresa_id, modelo_id);

-- ---------------------------------------------------------------------------
-- 3. O piso da placa, com a largura total e o kana de meia largura
-- ---------------------------------------------------------------------------
alter table oficina.veiculo
  drop constraint veiculo_placa_normalizada_na_forma,
  add constraint veiculo_placa_normalizada_na_forma check (
    placa_normalizada !~ (
      '[-a-z'
      '\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF'
      '\u058A\u05BE\u1400\u1806\u2010-\u2015\u2E17\u2E1A\u2E3A\u2E3B\u2E40\u2E5D'
      '\u301C\u3030\u30A0\uFE31\uFE32\uFE58\uFE63\uFF0D\U00010D6E\U00010EAD'
      '\u2212\u30FB\u30FC\uFF65\uFF70\u30F6'
      '\uFF01-\uFF5E\uFF61-\uFF9F]'
    )
  );

-- ---------------------------------------------------------------------------
-- A conferência do religar (ADR-0034, item 4) — a última instrução da migração
-- ---------------------------------------------------------------------------
-- As três tabelas da lista são as três que o item 2 desligou. Lê só o catálogo do PostgreSQL:
-- não lê linha de tabela de oficina e não depende de contexto.
do $$
declare
  sem_force text;
begin
  select string_agg(c.oid::regclass::text, ', ' order by c.oid::regclass::text)
    into sem_force
    from pg_catalog.pg_class c
   where c.oid in ('oficina.veiculo'::regclass, 'oficina.modelo'::regclass,
                   'oficina.motorizacao'::regclass)
     and not (c.relrowsecurity and c.relforcerowsecurity);
  if sem_force is not null then
    raise exception 'force_religado_na_0009_adr_0034: a migração terminaria com tabela de oficina sem ENABLE e FORCE ROW LEVEL SECURITY: %', sem_force;
  end if;
end
$$;
