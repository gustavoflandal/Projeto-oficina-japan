-- FND-1 — Fundação do banco.
-- Um schema por módulo de negócio. Os papéis oficina_app e oficina_worker são criados pelo
-- migrador antes desta migração, sem superusuário e sem BYPASSRLS.
-- As tabelas de negócio, com RLS ENABLE + FORCE (RG-001), entram a partir da FND-2.

revoke create on schema public from public;
do $$
begin
  execute format('revoke all on database %I from public', current_database());
  execute format('grant connect, temporary on database %I to oficina_app, oficina_worker', current_database());
end
$$;

create schema if not exists plataforma;
create schema if not exists oficina;
create schema if not exists catalogo;
create schema if not exists servico;
create schema if not exists shaken;
create schema if not exists importacao;
create schema if not exists assinatura;

do $$
declare
  esquema text;
begin
  foreach esquema in array array[
    'plataforma', 'oficina', 'catalogo', 'servico', 'shaken', 'importacao', 'assinatura'
  ] loop
    execute format('revoke all on schema %I from public', esquema);
    execute format('grant usage on schema %I to oficina_app, oficina_worker', esquema);
    execute format(
      'alter default privileges in schema %I grant select, insert, update, delete on tables to oficina_app, oficina_worker',
      esquema);
    execute format(
      'alter default privileges in schema %I grant usage, select on sequences to oficina_app, oficina_worker',
      esquema);
  end loop;
end
$$;

-- Controle das migrações é só do migrador.
revoke all on plataforma.migracao from oficina_app, oficina_worker;
