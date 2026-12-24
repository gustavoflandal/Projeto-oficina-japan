-- CAD-2A — Marcas e modelos: a base de plataforma, as funções que a leem e o catálogo da oficina
-- (DOC-10 §3, ADR-0030, ADR-0032).
--
-- São DOIS conjuntos de tabelas, e eles nunca se misturam (DOC-10 §3.1):
--
-- 1. A BASE, em plataforma: marca_base e modelo_base. RN-10-002 [INVIOLÁVEL]. É tabela de
--    referência entregue por nós. NÃO tem coluna de oficina, não guarda dado de oficina nenhum e
--    por isso NÃO tem RLS nem política — nem USING (true), que a proibição 2 veta: simplesmente
--    não há política, porque não há o que isolar. Uma tabela só, com a oficina anulável para
--    dizer "esta linha é de todos" e política com IS NULL OR, é proibida, e é exatamente o furo
--    que a RG-001 existe para fechar.
--
--    A aplicação NÃO tem privilégio nenhum sobre a base — nem select (ADR-0032). Ela executa as
--    funções de sugestão, no desenho de plataforma.localizar_login (migração 0002): SECURITY
--    DEFINER, caminho de busca fixo, só leitura, devolvendo só o nome e a forma normalizada. Quem
--    escreve na base é migração, e mais ninguém. O contrato de tabelas declara as duas em
--    USOS_GLOBAIS, com o motivo, e a varredura dele confere que nenhum papel da aplicação tem
--    concessão nelas.
--
-- 2. O CATÁLOGO DA OFICINA, em oficina: marca, modelo e motorizacao. RN-10-001, sob a RG-001
--    [INVIOLÁVEL]: coluna da oficina não nula, RLS ENABLE + FORCE e a política ESTRITA, aplicada
--    por plataforma.aplicar_rls, que não tem parâmetro que a afrouxe:
--
--        empresa_id = current_setting('app.empresa_id')::uuid
--
--    current_setting com um argumento só E o cast para uuid. Sem contexto de oficina a consulta
--    FALHA; não devolve conjunto vazio. São as duas partes juntas que seguram isso, cada uma num
--    estado de conexão: em conexão nova quem falha é a leitura da variável, e em conexão
--    reaproveitada do pool — a variável volta como texto vazio, sem erro — quem falha é o cast.
--    Ver docs/05-arquitetura/seguranca-e-multiempresa.md, "De onde vem, de fato, a garantia da
--    RG-001".
--
-- A ponte entre os dois é a ADOÇÃO, e não uma referência (RN-10-003 [INVIOLÁVEL]): nenhuma tabela
-- de oficina aponta para a base, e a base não aponta para tabela de oficina. A linha adotada não
-- guarda vínculo com a linha da base de onde veio (DOC-10 P1); o que as liga é o nome em forma
-- normalizada.
--
-- RN-10-004 [INVIOLÁVEL]: toda chave estrangeira entre tabelas de oficina carrega a oficina. A
-- conferência de chave estrangeira roda como o dono da tabela e não passa pela RLS, nem com
-- FORCE: chave só em marca_id aceitaria modelo de uma oficina ligado a marca de outra, sem
-- política nenhuma ser violada.
--
-- RN-10-005 [INVIOLÁVEL]: o nome não se repete, comparado pela forma normalizada — marca dentro
-- da oficina, modelo dentro da marca, motorização dentro do modelo. Quem garante é o índice
-- único, INTEIRO e não parcial: o nome de linha arquivada continua ocupado. Conferência em
-- aplicação antes de gravar passa nos testes em sequência e cai na gravação simultânea (medido
-- na CAD-1B); não é a garantia e não a substitui.
--
-- RN-10-019 [INVIOLÁVEL]: apagar não existe, para nenhum papel. A aplicação recebe select, insert
-- e update nas três tabelas da oficina; não recebe delete. Remover é arquivar.
--
-- Forma normalizada (DOC-10 §4.1, RN-10-006): quem a calcula e grava é a APLICAÇÃO
-- (comum/forma-normalizada.ts — normalizarTexto e, na motorização, normalizarMotorizacao). O
-- banco não a refaz; guarda com ordenação "C", indexa e garante a unicidade.
--
-- Cada tabela tem um PISO, a restrição <tabela>_nome_normalizado_na_forma. Ele NÃO é a
-- normalização e NÃO garante que a coluna guarda a forma normalizada: recusa, por ponto de código,
-- uma lista do que a forma normalizada nunca contém. Serve para que o engano mais provável — a
-- aplicação gravar o nome CRU na coluna normalizada — seja recusado em vez de fazer do índice
-- único, em silêncio, um índice da coluna crua.
--
-- O que o piso PEGA — a lista da restrição veiculo_placa_normalizada_na_forma (migração 0004, onde
-- cada classe está explicada: espaço, traço de pontuação Pd, menos, ・ e ー com as formas de meia
-- largura, o ヶ pequeno e a letra latina minúscula de a a z), MAIS:
--   - o hiragana de ぁ a ゖ (U+3041 a U+3096), que normalizarTexto dobra em katakana e
--     normalizarPlaca não dobra;
--   - as formas de LARGURA TOTAL do ASCII, de ！ a ～ (U+FF01 a U+FF5E): "ＳＵＢＡＲＵ" e "ｓｕｂａｒｕ";
--   - a pontuação e o KANA DE MEIA LARGURA, de ｡ a ﾟ (U+FF61 a U+FF9F): "ｽｽﾞｷ".
--     As duas faixas cobrem o ASCII de largura total e o kana de meia largura, e o NFKC dobra
--     todas. Elas NÃO cobrem os símbolos de largura total fora de U+FF5E — ￥ U+FFE5 é o caso
--     que importa, porque o IME em 全角 o produz —, nem U+FF5F e U+FF60, que ficam entre as duas
--     faixas. Esses passam pelo piso. (Corrigido em 23/12/2026: esta linha dizia que as faixas
--     são "as formas cruas que o teclado japonês de fato produz", o que é maior que a verdade.)
--   - na motorização, a vírgula e as três formas que o NFKC dobra nela — ， U+FF0C, ︐ U+FE10 e
--     ﹐ U+FE50 —, porque normalizarMotorizacao troca a vírgula por ponto.
-- Katakana de largura total e kanji NÃO estão na lista: "スズキ" e "日産" são forma normalizada
-- legítima, e entram.
--
-- O que o piso NÃO PEGA, e não é esquecimento: letra minúscula fora de a–z ("é", "ñ", cirílico,
-- grego), caractere invisível de categoria Cf — **salvo U+FEFF, que a lista herdada da placa já
-- pega**; o espaço de largura zero U+200B, por exemplo, passa —, seletor de variação,
-- e as demais formas de compatibilidade que o NFKC dobra (ligaduras como "ﬁ", algarismos e letras
-- circulados ou sobrescritos, hangul de meia largura, "㈱"). Forma crua que só difira da
-- normalizada por um desses passa pelo piso, e o índice único não acusa o duplicado. Fechar isso
-- exigiria reimplementar normalizarTexto em SQL — NFKC, maiúscula e as classes do Unicode —, e o
-- projeto evita isso de propósito: duas implementações da mesma normalização divergem, e a
-- divergência (o banco recusando forma que a aplicação calcula, ou aceitando outra) é pior que a
-- fresta. A garantia de que a coluna guarda a forma certa é da aplicação, que tem um caminho só
-- para calculá-la, e dos testes dela; o piso é a segunda trava, parcial.
--
-- As listas são as do Unicode 17. O teste de isolamento compara-as com as classes do Node em
-- execução e falha quando divergirem; a correção é migração nova que troque a restrição. (Esta
-- migração foi corrigida antes de ser aplicada em qualquer banco que não fosse de teste; depois
-- de aplicada, não se edita: o migrador confere o resumo do arquivo.)
--
-- RN-10-007: o banco tem o piso das duas recusas de nome — vazio sem os espaços das pontas,
-- inclusive o de largura total (U+3000), e forma normalizada vazia ("-" e "・・" não nomeiam
-- nada). O teto de comprimento é conferido pela aplicação.
--
-- A base NASCE VAZIA. O conteúdo dela é a LACUNA-024 — quem compila, de que fonte, com que
-- direito de uso —, e só o dono do projeto responde. Esta migração não traz lista de marcas. As
-- linhas da base, quando vierem, chegam por migração com a forma normalizada JÁ CALCULADA por
-- normalizarTexto; um teste de integração recalcula todas e compara.
--
-- Esta migração só cria tabela, índice e função: NÃO preenche nem lê linha de tabela de oficina.
-- Em produção quem a aplica é o dono do banco, sem superusuário, e o FORCE vale para ele. As
-- chaves estrangeiras nascem junto com as tabelas, vazias, e não validam nada — é por isso que
-- estão no create table, e não em alter table depois.

-- ---------------------------------------------------------------------------
-- A base (plataforma): referência, sem dado de oficina, sem RLS, sem política, sem concessão
-- ---------------------------------------------------------------------------

create table plataforma.marca_base (
  id               uuid primary key default gen_random_uuid(),
  nome             text not null
    constraint marca_base_nome_preenchido check (btrim(nome, E' \t\n\r\u3000') <> ''),
  nome_normalizado text collate "C" not null
    constraint marca_base_nome_normalizado_preenchido check (nome_normalizado <> '')
    constraint marca_base_nome_normalizado_na_forma check (
      nome_normalizado !~ (
        '[-a-z'
        '\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF'
        '\u058A\u05BE\u1400\u1806\u2010-\u2015\u2E17\u2E1A\u2E3A\u2E3B\u2E40\u2E5D'
        '\u301C\u3030\u30A0\uFE31\uFE32\uFE58\uFE63\uFF0D\U00010D6E\U00010EAD'
        '\u2212\u30FB\u30FC\uFF65\uFF70\u30F6'
        '\u3041-\u3096\uFF01-\uFF5E\uFF61-\uFF9F]'
      )
    )
);
-- RN-10-005: a marca não se repete na base, pela forma normalizada.
create unique index marca_base_nome_unico on plataforma.marca_base (nome_normalizado);
-- Nenhuma concessão: a aplicação não lê nem escreve aqui.

create table plataforma.modelo_base (
  id               uuid primary key default gen_random_uuid(),
  marca_base_id    uuid not null
    constraint modelo_base_marca_base references plataforma.marca_base (id),
  nome             text not null
    constraint modelo_base_nome_preenchido check (btrim(nome, E' \t\n\r\u3000') <> ''),
  nome_normalizado text collate "C" not null
    constraint modelo_base_nome_normalizado_preenchido check (nome_normalizado <> '')
    constraint modelo_base_nome_normalizado_na_forma check (
      nome_normalizado !~ (
        '[-a-z'
        '\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF'
        '\u058A\u05BE\u1400\u1806\u2010-\u2015\u2E17\u2E1A\u2E3A\u2E3B\u2E40\u2E5D'
        '\u301C\u3030\u30A0\uFE31\uFE32\uFE58\uFE63\uFF0D\U00010D6E\U00010EAD'
        '\u2212\u30FB\u30FC\uFF65\uFF70\u30F6'
        '\u3041-\u3096\uFF01-\uFF5E\uFF61-\uFF9F]'
      )
    )
);
-- RN-10-005: o modelo não se repete dentro da marca. Serve também à leitura por marca.
create unique index modelo_base_nome_unico_por_marca
  on plataforma.modelo_base (marca_base_id, nome_normalizado);
-- Nenhuma concessão: a aplicação não lê nem escreve aqui.

-- As duas funções de leitura. STABLE: uma função SQL que não é volátil não pode conter instrução
-- que grave. Não leem tabela de oficina nem a variável de contexto: a base não sabe de oficina, e
-- o que uma oficina fez com uma linha adotada não muda o que outra recebe. "A oficina já tem esse
-- nome" é decidido por quem chama, com a lista DELA, que entra em p_excluir.
--
-- O casamento é por trecho da forma normalizada, com strpos e não com LIKE: % e _ no termo são
-- texto. Termo vazio casa tudo, e é o teto que segura (RN-10-013). O teto é da função, não de
-- quem chama: 21, que são as 20 da tela mais uma para ela saber que houve corte (RN-10-012).
-- Argumento nulo não alarga nada: termo ou lista nulos não casam linha nenhuma, e limite nulo
-- vale zero, porque greatest ignora o nulo.
create function plataforma.sugerir_marca_base(p_termo text, p_excluir text[], p_limite integer)
returns table (nome text, nome_normalizado text)
language sql stable security definer set search_path = plataforma, pg_temp as $$
  select b.nome, b.nome_normalizado
    from plataforma.marca_base b
   where strpos(b.nome_normalizado, p_termo) > 0
     and b.nome_normalizado <> all (p_excluir)
   order by (b.nome_normalizado = p_termo) desc, b.nome_normalizado
   limit least(greatest(p_limite, 0), 21)
$$;
revoke all on function plataforma.sugerir_marca_base(text, text[], integer) from public;
grant execute on function plataforma.sugerir_marca_base(text, text[], integer) to oficina_app;

-- p_marca é a forma normalizada da marca, comparada por igualdade: a sugestão de modelo é sempre
-- dentro de uma marca (RN-10-012).
create function plataforma.sugerir_modelo_base(
  p_marca text, p_termo text, p_excluir text[], p_limite integer
)
returns table (nome text, nome_normalizado text)
language sql stable security definer set search_path = plataforma, pg_temp as $$
  select m.nome, m.nome_normalizado
    from plataforma.modelo_base m
    join plataforma.marca_base b on b.id = m.marca_base_id
   where b.nome_normalizado = p_marca
     and strpos(m.nome_normalizado, p_termo) > 0
     and m.nome_normalizado <> all (p_excluir)
   order by (m.nome_normalizado = p_termo) desc, m.nome_normalizado
   limit least(greatest(p_limite, 0), 21)
$$;
revoke all on function plataforma.sugerir_modelo_base(text, text, text[], integer) from public;
grant execute on function plataforma.sugerir_modelo_base(text, text, text[], integer)
  to oficina_app;

-- ---------------------------------------------------------------------------
-- O catálogo da oficina (DOC-10 §3.3): dado de oficina, sob a RG-001
-- ---------------------------------------------------------------------------

create table oficina.marca (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references plataforma.empresa (id),
  -- Gravado e exibido como foi digitado, ou como a base o escreve quando adotado.
  nome             text not null
    constraint marca_nome_preenchido check (btrim(nome, E' \t\n\r\u3000') <> ''),
  nome_normalizado text collate "C" not null
    constraint marca_nome_normalizado_preenchido check (nome_normalizado <> '')
    constraint marca_nome_normalizado_na_forma check (
      nome_normalizado !~ (
        '[-a-z'
        '\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF'
        '\u058A\u05BE\u1400\u1806\u2010-\u2015\u2E17\u2E1A\u2E3A\u2E3B\u2E40\u2E5D'
        '\u301C\u3030\u30A0\uFE31\uFE32\uFE58\uFE63\uFF0D\U00010D6E\U00010EAD'
        '\u2212\u30FB\u30FC\uFF65\uFF70\u30F6'
        '\u3041-\u3096\uFF01-\uFF5E\uFF61-\uFF9F]'
      )
    ),
  -- RN-10-019: o arquivado sai da sugestão e continua ligado aos veículos. O nome continua ocupado.
  arquivado        boolean not null default false,
  criado_em        timestamptz not null default now(),
  alterado_em      timestamptz not null default now(),
  -- Alvo da chave do modelo, que carrega a oficina.
  unique (empresa_id, id)
);
-- RN-10-005 [INVIOLÁVEL]: inteiro, e não parcial.
create unique index marca_nome_unico_por_oficina
  on oficina.marca (empresa_id, nome_normalizado);
select plataforma.aplicar_rls('oficina.marca');
-- Sem delete: apagar marca não existe (RN-10-019).
grant select, insert, update on oficina.marca to oficina_app;
create trigger marcar_alteracao
  before update on oficina.marca
  for each row execute function plataforma.marcar_alteracao();

create table oficina.modelo (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references plataforma.empresa (id),
  marca_id         uuid not null,
  -- Só o modelo: "Corolla", não "Toyota Corolla".
  nome             text not null
    constraint modelo_nome_preenchido check (btrim(nome, E' \t\n\r\u3000') <> ''),
  nome_normalizado text collate "C" not null
    constraint modelo_nome_normalizado_preenchido check (nome_normalizado <> '')
    constraint modelo_nome_normalizado_na_forma check (
      nome_normalizado !~ (
        '[-a-z'
        '\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF'
        '\u058A\u05BE\u1400\u1806\u2010-\u2015\u2E17\u2E1A\u2E3A\u2E3B\u2E40\u2E5D'
        '\u301C\u3030\u30A0\uFE31\uFE32\uFE58\uFE63\uFF0D\U00010D6E\U00010EAD'
        '\u2212\u30FB\u30FC\uFF65\uFF70\u30F6'
        '\u3041-\u3096\uFF01-\uFF5E\uFF61-\uFF9F]'
      )
    ),
  arquivado        boolean not null default false,
  criado_em        timestamptz not null default now(),
  alterado_em      timestamptz not null default now(),
  -- RN-10-004: a oficina vai na chave — a marca tem de ser da MESMA oficina do modelo.
  constraint modelo_marca_da_mesma_oficina
    foreign key (empresa_id, marca_id) references oficina.marca (empresa_id, id),
  -- Alvo das chaves da motorização e do veículo, que carregam a oficina.
  unique (empresa_id, id)
);
-- RN-10-005 [INVIOLÁVEL]: dentro da marca. "Fit" de duas marcas não colide.
create unique index modelo_nome_unico_por_marca
  on oficina.modelo (empresa_id, marca_id, nome_normalizado);
select plataforma.aplicar_rls('oficina.modelo');
-- Sem delete: apagar modelo não existe (RN-10-019).
grant select, insert, update on oficina.modelo to oficina_app;
create trigger marcar_alteracao
  before update on oficina.modelo
  for each row execute function plataforma.marcar_alteracao();

create table oficina.motorizacao (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references plataforma.empresa (id),
  modelo_id        uuid not null,
  -- Texto curto como a oficina fala: "1.5", "660 turbo". A forma normalizada é a de
  -- normalizarMotorizacao: a de normalizarTexto com a vírgula trocada por ponto.
  nome             text not null
    constraint motorizacao_nome_preenchido check (btrim(nome, E' \t\n\r\u3000') <> ''),
  nome_normalizado text collate "C" not null
    constraint motorizacao_nome_normalizado_preenchido check (nome_normalizado <> '')
    constraint motorizacao_nome_normalizado_na_forma check (
      nome_normalizado !~ (
        '[-a-z'
        '\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF'
        '\u058A\u05BE\u1400\u1806\u2010-\u2015\u2E17\u2E1A\u2E3A\u2E3B\u2E40\u2E5D'
        '\u301C\u3030\u30A0\uFE31\uFE32\uFE58\uFE63\uFF0D\U00010D6E\U00010EAD'
        '\u2212\u30FB\u30FC\uFF65\uFF70\u30F6'
        '\u3041-\u3096\uFF01-\uFF5E\uFF61-\uFF9F,\uFF0C\uFE10\uFE50]'
      )
    ),
  arquivado        boolean not null default false,
  criado_em        timestamptz not null default now(),
  alterado_em      timestamptz not null default now(),
  -- RN-10-004: o modelo tem de ser da MESMA oficina da motorização.
  constraint motorizacao_modelo_da_mesma_oficina
    foreign key (empresa_id, modelo_id) references oficina.modelo (empresa_id, id),
  unique (empresa_id, id),
  -- Alvo da chave do veículo para a motorização, que carrega também o modelo: o banco recusa
  -- veículo de um modelo com motorização de outro (RN-10-004).
  unique (empresa_id, modelo_id, id)
);
-- RN-10-005 [INVIOLÁVEL]: dentro do modelo.
create unique index motorizacao_nome_unico_por_modelo
  on oficina.motorizacao (empresa_id, modelo_id, nome_normalizado);
select plataforma.aplicar_rls('oficina.motorizacao');
-- Sem delete: apagar motorização não existe (RN-10-019).
grant select, insert, update on oficina.motorizacao to oficina_app;
create trigger marcar_alteracao
  before update on oficina.motorizacao
  for each row execute function plataforma.marcar_alteracao();
