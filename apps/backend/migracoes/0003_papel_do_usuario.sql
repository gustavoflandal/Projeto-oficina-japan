-- CAD-1 — Papel do usuário dentro da oficina: dono ou mecânico (ADR-0020).
--
-- O mecânico vê e trabalha veículo e ordem de serviço; não mexe em preço, catálogo e assinatura,
-- e não arquiva. O dono faz tudo. Esta migração só GRAVA o papel: quem o cobra é a guarda de
-- acesso, que o lê aqui a cada pedido, dentro da unidade de trabalho — nunca do token.
--
-- RG-001 [INVIOLÁVEL]: a política de plataforma.usuario não é tocada. Ela já é ENABLE + FORCE e
-- estrita (migração 0002), e política vale para a linha inteira: a coluna nova nasce debaixo
-- dela. A concessão da aplicação também é a da tabela (select, insert, update) e alcança a
-- coluna nova sem instrução nenhuma aqui.

-- O valor padrão existe só para a linha que já estiver gravada. Usuário que existe antes desta
-- migração é, por definição, o primeiro da sua oficina, e o primeiro usuário de uma oficina é
-- dono por regra: sem isso a oficina ficaria sem ninguém que possa administrá-la.
alter table plataforma.usuario
  add column papel text not null default 'dono' check (papel in ('dono', 'mecanico'));

-- E sai em seguida, na mesma transação. Se ficasse, todo usuário criado daqui em diante nasceria
-- dono em silêncio. Sem padrão, quem insere é obrigado a declarar o papel: esquecer é erro de
-- coluna nula, não um dono a mais.
alter table plataforma.usuario alter column papel drop default;
