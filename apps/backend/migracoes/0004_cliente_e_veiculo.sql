-- CAD-1 — Cliente e veículo: as primeiras tabelas de dado de oficina além da fundação.
--
-- RG-001 [INVIOLÁVEL]: as duas têm a coluna da oficina, não nula, RLS ENABLE + FORCE e a política
-- ESTRITA, aplicada por plataforma.aplicar_rls (migração 0002), que não tem parâmetro que a
-- afrouxe:
--
--     empresa_id = current_setting('app.empresa_id')::uuid
--
-- current_setting com um argumento só E o cast para uuid. Sem contexto de oficina a consulta
-- FALHA; não devolve conjunto vazio. São as duas partes juntas que seguram isso, cada uma num
-- estado de conexão: em conexão nova quem falha é a leitura da variável, e em conexão
-- reaproveitada do pool — a variável volta como texto vazio, sem erro — quem falha é o cast.
-- Ver docs/05-arquitetura/seguranca-e-multiempresa.md, "De onde vem, de fato, a garantia da
-- RG-001".
--
-- A RG-001 também fura POR DENTRO, sem política nenhuma ser violada: a conferência de chave
-- estrangeira do PostgreSQL roda como o dono da tabela e não passa pela RLS, nem com FORCE. Por
-- isso a chave do veículo para o cliente carrega a oficina — (empresa_id, cliente_id) contra a
-- restrição única (empresa_id, id) do cliente. Chave só em cliente_id aceitaria veículo de uma
-- oficina ligado a cliente de outra.
--
-- Apagar não existe nesta versão, para nenhum papel (RN-02-007, RN-03-010 [INVIOLÁVEL]). A
-- aplicação recebe select, insert e update; não recebe delete. Remover da operação é arquivar.
--
-- Forma normalizada: nome, leitura, telefone e placa têm, cada um, uma coluna com a forma de
-- comparar, procurar e ordenar (DOC-02 §4, DOC-03 §4). Quem a calcula e grava é a APLICAÇÃO
-- (comum/forma-normalizada.ts): a normalização de kana não existe no PostgreSQL sem extensão.
-- O banco não a refaz; guarda, indexa e, na placa, garante a unicidade. As colunas normalizadas
-- têm ordenação "C": comparam e ordenam em binário, igual em qualquer máquina (RN-02-005).
--
-- RG-002 [INVIOLÁVEL]: ano e quilometragem são inteiros.
-- RG-004 [INVIOLÁVEL]: o vencimento do shaken é date, nunca timestamp.
--
-- Esta migração cria tabela nova e NÃO preenche nem lê linha de tabela de oficina. Em produção
-- quem a aplica é o dono do banco, sem superusuário, e o FORCE vale para ele também: um update de
-- preenchimento aqui, sem contexto de oficina, falharia lá — e também um ADD FOREIGN KEY sobre
-- tabela já povoada, cuja validação passa pela política. As chaves estrangeiras daqui nascem
-- junto com a tabela, vazia, e não validam nada. A única instrução sobre tabela já povoada é a
-- troca de restrição CHECK da auditoria, ao final, que confere as linhas sem passar pela política.
-- O teste de migrações aplica esta pasta com dono comum sobre banco povoado.

-- ---------------------------------------------------------------------------
-- Cliente (DOC-02)
-- ---------------------------------------------------------------------------

create table oficina.cliente (
  id                   uuid primary key default gen_random_uuid(),
  empresa_id           uuid not null references plataforma.empresa (id),
  -- Qualquer escrita: latino, kanji ou kana. Gravado e exibido como foi digitado.
  -- RN-02-002: não fica vazio sem os espaços das pontas, inclusive o de largura total (U+3000).
  -- A conferência completa é da aplicação; esta é o piso.
  nome                 text not null
    constraint cliente_nome_preenchido check (btrim(nome, E' \t\n\r\u3000') <> ''),
  -- RN-02-002: nome só de separadores ("ー", "-") não nomeia ninguém e tem forma normalizada
  -- vazia. RN-02-005: nunca se ordena por texto vazio. O mesmo piso da leitura e da placa.
  nome_normalizado     text collate "C" not null
    constraint cliente_nome_normalizado_preenchido check (nome_normalizado <> ''),
  -- Só kana (ADR-0018); quem confere a escrita é a aplicação. Nula quando não informada.
  leitura              text,
  leitura_normalizada  text collate "C",
  -- Guardado como digitado.
  telefone             text,
  telefone_normalizado text collate "C",
  observacao           text,
  -- RN-02-008: arquivado sai da busca e da lista e continua ligado aos veículos e ao histórico.
  arquivado            boolean not null default false,
  criado_em            timestamptz not null default now(),
  alterado_em          timestamptz not null default now(),
  -- Cada texto opcional anda junto com a sua forma normalizada: ou os dois, ou nenhum.
  constraint cliente_leitura_com_forma_normalizada
    check ((leitura is null) = (leitura_normalizada is null)),
  constraint cliente_telefone_com_forma_normalizada
    check ((telefone is null) = (telefone_normalizado is null)),
  -- RN-02-003: leitura só de separadores (ー, ・・) não é leitura de nada. RN-02-005: nunca se
  -- ordena por texto vazio.
  constraint cliente_leitura_normalizada_preenchida check (leitura_normalizada <> ''),
  -- Alvo das chaves estrangeiras que carregam a oficina, para impedir referência cruzada.
  unique (empresa_id, id)
);
-- Busca e ordenação, sempre dentro da oficina.
create index cliente_por_nome on oficina.cliente (empresa_id, nome_normalizado);
create index cliente_por_leitura on oficina.cliente (empresa_id, leitura_normalizada);
create index cliente_por_telefone on oficina.cliente (empresa_id, telefone_normalizado);
select plataforma.aplicar_rls('oficina.cliente');
-- Sem delete: apagar cliente não existe (RN-02-007).
grant select, insert, update on oficina.cliente to oficina_app;
create trigger marcar_alteracao
  before update on oficina.cliente
  for each row execute function plataforma.marcar_alteracao();

-- ---------------------------------------------------------------------------
-- Veículo (DOC-03): entidade própria, ligada ao cliente por relação (ADR-0004)
-- ---------------------------------------------------------------------------

create table oficina.veiculo (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid not null references plataforma.empresa (id),
  -- RN-03-002: carro sem dono é carro que ninguém consegue avisar.
  cliente_id        uuid not null,
  -- RN-03-004: gravada e exibida como foi digitada. Nunca é a coluna que se compara.
  placa             text not null
    constraint veiculo_placa_preenchida check (btrim(placa, E' \t\n\r\u3000') <> ''),
  -- RN-03-003 [INVIOLÁVEL]: é esta a coluna do índice único. Gravada pela aplicação.
  placa_normalizada text collate "C" not null
    -- RN-03-002: placa só de separadores (・・, -) entraria no índice como texto vazio.
    constraint veiculo_placa_normalizada_preenchida check (placa_normalizada <> '')
    -- Piso, não a normalização. Se a placa crua for gravada aqui por engano, o índice único
    -- viraria índice da coluna crua, em silêncio, e "品川 300 あ 12-34" e "品川300あ1234" entrariam
    -- as duas. A restrição recusa, por ponto de código e sem classe que dependa de localidade, o
    -- que a forma normalizada da placa (DOC-03 §4) nunca contém:
    --   1. espaço, como o \s do JavaScript: U+0009 a U+000D, U+0020, U+00A0, U+1680, U+2000 a
    --      U+200A, U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF;
    --   2. traço de pontuação, categoria Pd: o hífen, U+058A, U+05BE, U+1400, U+1806, U+2010 a
    --      U+2015, U+2E17, U+2E1A, U+2E3A, U+2E3B, U+2E40, U+2E5D, U+301C, U+3030, U+30A0, U+FE31,
    --      U+FE32, U+FE58, U+FE63, U+FF0D, U+10D6E, U+10EAD;
    --   3. o menos matemático U+2212, ・ U+30FB, ー U+30FC e as formas de meia largura U+FF65 e
    --      U+FF70;
    --   4. o ヶ pequeno U+30F6, dobrado em ケ;
    --   5. letra latina minúscula, a a z.
    -- As listas de espaço e de Pd são as do Unicode 17: caractere que o Unicode criar depois não
    -- entra aqui sozinho, e a normalização, que é por classe, o tira do mesmo jeito. O teste de
    -- isolamento compara as listas com as classes do Node em execução e falha quando divergirem;
    -- a correção é uma migração nova que troque esta restrição, nunca a edição desta.
    constraint veiculo_placa_normalizada_na_forma check (
      placa_normalizada !~ (
        '[-a-z'
        '\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF'
        '\u058A\u05BE\u1400\u1806\u2010-\u2015\u2E17\u2E1A\u2E3A\u2E3B\u2E40\u2E5D'
        '\u301C\u3030\u30A0\uFE31\uFE32\uFE58\uFE63\uFF0D\U00010D6E\U00010EAD'
        '\u2212\u30FB\u30FC\uFF65\uFF70\u30F6]'
      )
    ),
  -- Texto livre: é o que o mecânico lê, como "Toyota Corolla".
  modelo            text not null
    constraint veiculo_modelo_preenchido check (btrim(modelo, E' \t\n\r\u3000') <> ''),
  -- RG-002: inteiros. Valor com fração é recusado pelo tipo, não arredondado.
  ano               integer constraint veiculo_ano_positivo check (ano > 0),
  -- Em quilômetros.
  quilometragem     integer constraint veiculo_quilometragem_nao_negativa check (quilometragem >= 0),
  -- RG-004: data, sem hora e sem fuso. Vencimento no passado é aceito (RN-03-008).
  vencimento_shaken date,
  observacao        text,
  -- RN-03-010: arquivado sai da busca e continua ligado ao histórico. A placa continua ocupada.
  arquivado         boolean not null default false,
  criado_em         timestamptz not null default now(),
  alterado_em       timestamptz not null default now(),
  -- A oficina vai na chave: o cliente tem de ser da MESMA oficina do veículo.
  constraint veiculo_cliente_da_mesma_oficina
    foreign key (empresa_id, cliente_id) references oficina.cliente (empresa_id, id),
  -- Alvo das chaves estrangeiras que carregam a oficina (ordem de serviço, aviso de shaken).
  unique (empresa_id, id)
);
-- RN-03-003 [INVIOLÁVEL]: a placa não se repete dentro da oficina, comparada pela forma
-- normalizada. O índice é inteiro, e não parcial: a placa de veículo arquivado continua ocupada.
-- É ele, e não a conferência em aplicação, que segura dois cadastros simultâneos da mesma placa.
create unique index veiculo_placa_unica_por_oficina
  on oficina.veiculo (empresa_id, placa_normalizada);
-- Os veículos de um cliente: a ficha do cliente e a contagem da lista (DOC-02 §6).
create index veiculo_por_cliente on oficina.veiculo (empresa_id, cliente_id);
select plataforma.aplicar_rls('oficina.veiculo');
-- Sem delete: apagar veículo não existe (RN-03-010).
grant select, insert, update on oficina.veiculo to oficina_app;
create trigger marcar_alteracao
  before update on oficina.veiculo
  for each row execute function plataforma.marcar_alteracao();

-- ---------------------------------------------------------------------------
-- Auditoria: o ID de requisito passa a aceitar regra de módulo (RN-02-009, RN-03-011)
-- ---------------------------------------------------------------------------
-- A restrição da migração 0002 só aceitava sigla em maiúsculas no trecho do meio (RF-OS-001). As
-- regras dos documentos de módulo levam o número do módulo, com exatamente dois algarismos. O
-- formato é o mesmo de ehRequisito, em comum/erro.ts, que a unidade de trabalho confere antes de
-- gravar: os dois têm de aceitar e recusar exatamente o mesmo.
--
-- [0-9], e não \d: \d é classe de caractere, e o alcance de classe depende da localidade do
-- banco; a faixa não depende. A aplicação recusa algarismo de largura total, e o banco tem de
-- recusar também, em qualquer localidade. (Em localidade C e C.UTF-8 os dois recusam: medido.)
--
-- A tabela já tem linha em produção. A troca é uma instrução só, e toda linha gravada sob a
-- restrição antiga satisfaz a nova, que só alarga. A conferência das linhas existentes não passa
-- pela política de RLS: funciona para o dono do banco, sem contexto de oficina.
alter table plataforma.auditoria
  drop constraint auditoria_requisito_check,
  add constraint auditoria_requisito_check
    check (requisito ~ '^(RG|RN|RF|RNF)-(([A-Z]+|[0-9]{2})-)?[0-9]{3}$');
