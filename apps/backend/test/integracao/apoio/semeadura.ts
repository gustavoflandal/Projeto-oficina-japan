/**
 * Semeadura das tabelas reais, feita por papel que ignora RLS (superusuário do teste): prepara
 * as oficinas por fora do mecanismo que o teste afirma.
 */
import type { Pool } from 'pg';
import { normalizarTexto } from '../../../src/comum/forma-normalizada';

/** Resumo com o formato do argon2id. Não é senha de ninguém. */
export const HASH_DE_TESTE =
  '$argon2id$v=19$m=65536,t=3,p=4$c2FsZGV0ZXN0ZQ$aGFzaGRldGVzdGVkZXRlc3RlZGV0ZXN0ZQ';

export interface OficinaDeTeste {
  readonly id: string;
  readonly nome: string;
  readonly idiomaPadrao?: 'pt-BR' | 'ja';
}

/** Parâmetros do catálogo de parâmetros: 10 %, 外税, truncar, janelas de 90, 60 e 30 dias. */
export async function semearOficina(pool: Pool, oficina: OficinaDeTeste): Promise<void> {
  await pool.query(
    `insert into plataforma.empresa
       (id, nome, taxa_hora_iene, imposto_pontos_base, imposto_modo, imposto_arredondamento,
        idioma_padrao, shaken_janelas_dias)
     values ($1, $2, 8800, 1000, 'SOTOZEI', 'TRUNCAR', $3, '{90,60,30}')`,
    [oficina.id, oficina.nome, oficina.idiomaPadrao ?? 'pt-BR'],
  );
}

/**
 * A marca e o modelo no catálogo da oficina (migração 0008), para o veículo semeado por fora ter
 * a quem apontar (migração 0009). Devolve o identificador do modelo. Chamada de novo com os mesmos
 * nomes, devolve a mesma linha. A forma normalizada é a da função de produção.
 */
export async function semearModelo(
  pool: Pool,
  empresaId: string,
  marca = 'Toyota',
  modelo = 'Corolla',
): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `with ma as (
       insert into oficina.marca (empresa_id, nome, nome_normalizado) values ($1, $2, $3)
       on conflict (empresa_id, nome_normalizado) do update set nome = oficina.marca.nome
       returning id
     )
     insert into oficina.modelo (empresa_id, marca_id, nome, nome_normalizado)
     select $1, ma.id, $4, $5 from ma
     on conflict (empresa_id, marca_id, nome_normalizado) do update set nome = oficina.modelo.nome
     returning id`,
    [empresaId, marca, normalizarTexto(marca), modelo, normalizarTexto(modelo)],
  );
  return rows[0]!.id;
}
