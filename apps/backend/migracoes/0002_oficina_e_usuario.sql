-- FND-2 — Oficina, usuário, assinatura e auditoria: as primeiras tabelas de negócio.
--
-- No código o inquilino se chama `empresa`, como no chassi de origem, e representa a oficina.
--
-- RG-001 [INVIOLÁVEL]: toda tabela de dado de oficina tem a coluna da oficina, não nula, RLS
-- ENABLE + FORCE e a política ESTRITA:
--
--     empresa_id = current_setting('app.empresa_id')::uuid
--
-- current_setting com um argumento só. Sem contexto de oficina a consulta FALHA; não devolve
-- conjunto vazio. Vazio é o resultado que passa despercebido e vira bug de produção. Por isso a
-- política não leva o segundo argumento (missing_ok), nem nullif, nem coalesce, nem IS NULL OR,
-- nem USING (true) — é aqui que esta migração se afasta do chassi de origem, de propósito.
-- O teste de contrato varre pg_policies e recusa qualquer outra forma.
--
-- RG-002, RG-003 [INVIOLÁVEL]: dinheiro é inteiro de iene. Alíquota é inteiro em pontos-base.
-- RG-004 [INVIOLÁVEL]: o fuso da oficina é fixo em JST.
--
-- A migração 0001 concede por padrão SELECT, INSERT, UPDATE e DELETE em toda tabela nova. Aqui
-- cada tabela zera a concessão e declara a sua: negar por omissão. O contrato confere.

-- Aplica o isolamento padrão a uma tabela que tem a coluna empresa_id. Toda migração futura usa
-- esta função, para a política ser sempre a mesma. Não há parâmetro que a afrouxe.
create function plataforma.aplicar_rls(tabela regclass) returns void
language plpgsql as $$
begin
  execute format('alter table %s enable row level security', tabela);
  execute format('alter table %s force row level security', tabela);
  execute format(
    'create policy isolamento_por_empresa on %s
       using (empresa_id = current_setting(''app.empresa_id'')::uuid)
       with check (empresa_id = current_setting(''app.empresa_id'')::uuid)',
    tabela);
end
$$;
revoke all on function plataforma.aplicar_rls(regclass) from public;

-- ---------------------------------------------------------------------------
-- Oficina (o inquilino) e seus parâmetros
-- ---------------------------------------------------------------------------

create table plataforma.empresa (
  -- Sem valor padrão: quem cria a oficina escolhe o id e abre a transação com ele no contexto.
  id                     uuid primary key,
  nome                   text not null check (btrim(nome) <> ''),
  -- RG-004: fixo. A coluna existe para o dado dizer em que fuso foi gravado.
  fuso                   text not null default 'Asia/Tokyo' check (fuso = 'Asia/Tokyo'),
  -- Taxa-hora de mão de obra (レバーレート), em iene inteiro. Nula enquanto a oficina não informa;
  -- obrigatória só para serviço com tempo padrão (ADR-0009).
  taxa_hora_iene         integer check (taxa_hora_iene > 0),
  -- Alíquota do imposto de consumo em pontos-base: 1000 = 10 %.
  imposto_pontos_base    integer not null check (imposto_pontos_base between 0 and 10000),
  -- 内税 (embutido) ou 外税 (destacado).
  imposto_modo           text not null check (imposto_modo in ('UCHIZEI', 'SOTOZEI')),
  imposto_arredondamento text not null
    check (imposto_arredondamento in ('TRUNCAR', 'ARREDONDAR', 'PARA_CIMA')),
  idioma_padrao          text not null check (idioma_padrao in ('pt-BR', 'ja')),
  -- Dias de antecedência de cada aviso de vencimento do shaken.
  shaken_janelas_dias    integer[] not null check (
    cardinality(shaken_janelas_dias) >= 1
    and array_position(shaken_janelas_dias, null) is null
    and 0 < all (shaken_janelas_dias)
  ),
  criado_em              timestamptz not null default now(),
  alterado_em            timestamptz not null default now()
);

-- Na tabela da oficina a chave do isolamento é o próprio id.
alter table plataforma.empresa enable row level security;
alter table plataforma.empresa force row level security;
create policy isolamento_por_empresa on plataforma.empresa
  using (id = current_setting('app.empresa_id')::uuid)
  with check (id = current_setting('app.empresa_id')::uuid);
revoke all on plataforma.empresa from oficina_app, oficina_worker;
grant select, insert, update on plataforma.empresa to oficina_app;

-- ---------------------------------------------------------------------------
-- Usuário
-- ---------------------------------------------------------------------------

create table plataforma.usuario (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references plataforma.empresa (id),
  -- Único no sistema inteiro, e não por oficina: o login é só por email.
  email       text not null unique
    check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  -- Só o resumo argon2id. A senha nunca é gravada.
  senha_hash  text not null check (senha_hash like '$argon2id$%'),
  -- Nulo: herda o idioma padrão da oficina.
  idioma      text check (idioma in ('pt-BR', 'ja')),
  criado_em   timestamptz not null default now(),
  alterado_em timestamptz not null default now(),
  -- Alvo das chaves estrangeiras que carregam a oficina, para impedir referência cruzada.
  unique (empresa_id, id)
);
select plataforma.aplicar_rls('plataforma.usuario');
revoke all on plataforma.usuario from oficina_app, oficina_worker;
grant select, insert, update on plataforma.usuario to oficina_app;

-- ---------------------------------------------------------------------------
-- Assinatura (RG-013: ativa, inadimplente, cancelada; não existe estado de teste)
-- ---------------------------------------------------------------------------

create table plataforma.assinatura (
  -- Uma assinatura por oficina.
  empresa_id         uuid primary key references plataforma.empresa (id),
  situacao           text not null check (situacao in ('ATIVA', 'INADIMPLENTE', 'CANCELADA')),
  -- Identificador da assinatura no provedor de cobrança.
  referencia_externa text not null unique check (btrim(referencia_externa) <> ''),
  criado_em          timestamptz not null default now(),
  alterado_em        timestamptz not null default now()
);
select plataforma.aplicar_rls('plataforma.assinatura');
revoke all on plataforma.assinatura from oficina_app, oficina_worker;
-- O sistema só lê a situação. Quem grava é a borda de cobrança, na sessão ASS-1.
grant select on plataforma.assinatura to oficina_app;

-- ---------------------------------------------------------------------------
-- Auditoria: gravada pela unidade de trabalho na mesma transação da mudança
-- ---------------------------------------------------------------------------

create table plataforma.auditoria (
  id            bigint generated always as identity primary key,
  empresa_id    uuid not null references plataforma.empresa (id),
  momento       timestamptz not null default now(),
  -- [DEBITO: chave composta (empresa_id, autor_id) para plataforma.usuario (empresa_id, id) —
  --  sessão-alvo: FND-2, revisão final]
  autor_id      uuid,
  autor_sistema text,
  origem        text not null check (origem in ('TELA', 'APLICATIVO', 'INTEGRACAO', 'TAREFA')),
  requisito     text not null check (requisito ~ '^(RG|RN|RF|RNF)-([A-Z]+-)?\d{3}$'),
  entidade      text not null check (entidade ~ '^[a-z_]+\.[a-z_]+$'),
  entidade_id   uuid not null,
  acao          text not null check (acao ~ '^[A-Z_]+$'),
  antes         jsonb,
  depois        jsonb,
  justificativa text,
  correlacao    text not null,
  constraint autor_unico check ((autor_id is null) <> (autor_sistema is null)),
  constraint antes_ou_depois check (antes is not null or depois is not null)
);
create index auditoria_por_entidade on plataforma.auditoria (empresa_id, entidade, entidade_id, id);
select plataforma.aplicar_rls('plataforma.auditoria');
revoke all on plataforma.auditoria from oficina_app, oficina_worker;
-- Só inclusão e leitura: a aplicação não altera nem apaga auditoria.
grant select, insert on plataforma.auditoria to oficina_app;

-- Nem o dono do banco altera ou apaga auditoria: linha que pode ser reescrita não é auditoria.
create function plataforma.auditoria_so_inclusao() returns trigger
language plpgsql as $$
begin
  raise exception 'O registro de auditoria é só de inclusão'
    using errcode = 'restrict_violation';
end
$$;
revoke all on function plataforma.auditoria_so_inclusao() from public;
create trigger auditoria_sem_alteracao
  before update or delete on plataforma.auditoria
  for each row execute function plataforma.auditoria_so_inclusao();
create trigger auditoria_sem_truncamento
  before truncate on plataforma.auditoria
  for each statement execute function plataforma.auditoria_so_inclusao();

-- ---------------------------------------------------------------------------
-- Leitura de autenticação: o ÚNICO uso global (USOS_GLOBAIS no contrato de tabelas)
-- ---------------------------------------------------------------------------
-- O login precisa achar o usuário pelo email ANTES de existir contexto de oficina, e a política
-- estrita de plataforma.usuario faz essa consulta falhar — inclusive para o dono, por causa do
-- FORCE. A saída é um índice mínimo, sem RLS, que guarda só o email e os dois identificadores:
-- nem o resumo da senha, nem o idioma. Com a oficina em mãos, o login abre a transação com o
-- contexto dela e lê o resto debaixo da RLS, como qualquer outra consulta.
--
-- A aplicação não tem concessão nenhuma no índice. Ela só executa localizar_login, que busca por
-- igualdade e devolve no máximo uma linha: não há como listar os emails.

create table plataforma.usuario_login (
  email      text primary key,
  usuario_id uuid not null unique,
  empresa_id uuid not null,
  foreign key (empresa_id, usuario_id) references plataforma.usuario (empresa_id, id)
);
revoke all on plataforma.usuario_login from oficina_app, oficina_worker;

-- Mantém o índice na mesma transação da mudança do usuário. Roda com o privilégio do dono,
-- porque a aplicação não escreve no índice.
create function plataforma.manter_usuario_login() returns trigger
language plpgsql security definer set search_path = plataforma, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    insert into plataforma.usuario_login (email, usuario_id, empresa_id)
    values (new.email, new.id, new.empresa_id);
  else
    update plataforma.usuario_login set email = new.email where usuario_id = new.id;
  end if;
  return null;
end
$$;
revoke all on function plataforma.manter_usuario_login() from public;
create trigger usuario_login_sincronizado
  after insert or update of email on plataforma.usuario
  for each row execute function plataforma.manter_usuario_login();

create function plataforma.localizar_login(p_email text)
returns table (usuario_id uuid, empresa_id uuid)
language sql stable security definer set search_path = plataforma, pg_temp as $$
  select l.usuario_id, l.empresa_id
    from plataforma.usuario_login l
   where l.email = p_email
$$;
revoke all on function plataforma.localizar_login(text) from public;
grant execute on function plataforma.localizar_login(text) to oficina_app;
