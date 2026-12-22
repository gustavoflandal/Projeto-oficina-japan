-- FND-1 — Fundação do banco.
-- Um schema por módulo de negócio. Os papéis oficina_app e oficina_worker são criados pelo
-- migrador antes desta migração, sem superusuário e sem BYPASSRLS.
-- As tabelas de negócio, com RLS ENABLE + FORCE (RG-001), entram a partir da FND-2.

revoke create on schema public from public;
do $$
begin
  execute format('revoke all on database %I from public', current_database());
  execute format('grant connect, temporary on database %I to oficina_app, oficina_worker', current_database());
  -- RG-004 [INVIOLÁVEL]: a data operacional é JST. Sem isto a sessão herda o fuso do servidor, e
  -- banco gerenciado vem em UTC: entre 0h e 9h de Tóquio, current_date devolveria o dia anterior.
  -- Vale para toda sessão nova neste banco — API, worker, migrador e psql. A API ainda pede o fuso
  -- na conexão e confere na subida.
  execute format('alter database %I set timezone to ''Asia/Tokyo''', current_database());
end
$$;

create schema if not exists plataforma;
create schema if not exists oficina;
create schema if not exists catalogo;
create schema if not exists servico;
create schema if not exists shaken;
create schema if not exists importacao;
create schema if not exists assinatura;

-- Negar por omissão, também nas concessões. Não há concessão padrão: tabela, sequência ou função
-- criada por uma migração nasce sem acesso para a aplicação, e cada migração declara, tabela a
-- tabela, o que oficina_app e oficina_worker podem. Esquecer a concessão faz a aplicação falhar
-- no primeiro uso; o padrão inverso deixaria aberto, em silêncio, o que alguém esqueceu de fechar.
do $$
declare
  esquema text;
begin
  foreach esquema in array array[
    'plataforma', 'oficina', 'catalogo', 'servico', 'shaken', 'importacao', 'assinatura'
  ] loop
    execute format('revoke all on schema %I from public', esquema);
    execute format('grant usage on schema %I to oficina_app, oficina_worker', esquema);
  end loop;
end
$$;

-- O PostgreSQL concede EXECUTE a PUBLIC em toda função nova. Aqui o padrão é retirado para as
-- funções que o papel que aplica esta migração criar neste banco: função SECURITY DEFINER roda com
-- o privilégio do dono, e não pode depender só de alguém lembrar o REVOKE. É global, e não por
-- schema, porque padrão por schema não retira o que o padrão global concede.
-- O padrão é do papel que o definiu: se um dia outro papel aplicar migrações, ele não herda isto.
-- Por isso cada migração continua escrevendo o REVOKE da função que cria; são duas travas.
alter default privileges revoke execute on functions from public;

-- Controle das migrações é só do migrador.
revoke all on plataforma.migracao from oficina_app, oficina_worker;
