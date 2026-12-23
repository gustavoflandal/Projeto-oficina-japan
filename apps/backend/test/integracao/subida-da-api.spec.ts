/**
 * Subida da API contra PostgreSQL real.
 *
 * RG-001 [INVIOLÁVEL]: superusuário e BYPASSRLS ignoram a RLS em silêncio, então a API recusa
 * subir com um papel assim. Os papéis daqui são descartáveis; oficina_app e oficina_worker não são
 * tocados. O papel de TESTE_BANCO_URL_ADMIN precisa ser superusuário para criar o caso negativo.
 */
import { randomBytes } from 'node:crypto';
import { INestApplication, Logger } from '@nestjs/common';
import { escapeIdentifier, escapeLiteral, Pool } from 'pg';
import request from 'supertest';
import { criarAplicacao } from '../../src/aplicacao';
import type { Configuracao } from '../../src/config/configuracao';
import { aplicarMigracoes, pastaPadraoDeMigracoes } from '../../src/banco/migrar';
import { CONTRATO_DE_TABELAS } from '../../src/banco/contrato-de-tabelas';
import { exigirFusoDeToquio } from '../../src/banco/fuso-da-sessao';
import { criarPoolVerificado } from '../../src/infra/infra.module';
import { BancoDeTeste, criarBancoDeTeste } from './apoio/banco-de-teste';
import { BancoMigrado, criarBancoMigrado } from './apoio/banco-migrado';
import {
  criarPapeisDeConexaoAusentes,
  derrubarPapeisDescartaveis,
  nomeDePapelDescartavel,
  varrerPapeisDescartaveis,
} from './apoio/papeis-de-teste';

const BANCO_COM_DONO_COMUM = 'oficina_teste_subida_dono';

let banco: BancoDeTeste;
let dono: Pool;
/** Migrado como em serviço gerenciado: o dono das tabelas é um papel comum. */
let migrado: BancoMigrado;
const papeis: string[] = [];
const abertas: INestApplication[] = [];

interface Papel {
  readonly nome: string;
  readonly senha: string;
  readonly url: string;
}

/**
 * Papel descartável com login, com os atributos pedidos. O CONNECT vem de ser membro de
 * oficina_app, e não de concessão no banco: a participação cai junto com o papel, então nada
 * impede derrubá-lo, nem a sobra de um banco de teste.
 */
async function criarPapel(atributos: string, nomeDoBanco?: string): Promise<Papel> {
  const nome = nomeDePapelDescartavel();
  const senha = randomBytes(24).toString('hex');
  await dono.query(
    `create role ${escapeIdentifier(nome)} login ${atributos} in role oficina_app password ${escapeLiteral(senha)}`,
  );
  papeis.push(nome);
  return { nome, senha, url: urlDe(nome, senha, nomeDoBanco) };
}

function urlDe(papel: string, senha: string, nomeDoBanco?: string): string {
  const url = new URL(banco.url);
  url.username = papel;
  url.password = senha;
  if (nomeDoBanco !== undefined) url.pathname = `/${nomeDoBanco}`;
  return url.toString();
}

function ambiente(bancoUrl: string): NodeJS.ProcessEnv {
  return {
    TZ: 'Asia/Tokyo',
    OFICINA_AMBIENTE: 'local',
    OFICINA_PORTA: '3100',
    BANCO_URL: bancoUrl,
    SEGREDO_DO_TOKEN: randomBytes(32).toString('hex'),
    OFICINA_ORIGEM_PUBLICA: 'http://localhost:3101',
    OFICINA_SESSAO_TETO_HORAS: '12',
  };
}

async function subir(bancoUrl: string): Promise<INestApplication> {
  // O registro fica calado: as recusas daqui são provocadas.
  const aplicacao = await criarAplicacao(ambiente(bancoUrl), () => false);
  abertas.push(aplicacao);
  await aplicacao.init();
  return aplicacao;
}

function configuracaoCom(bancoUrl: string): Configuracao {
  return {
    bancoUrl,
    porta: 3100,
    segredoDoToken: 'x'.repeat(32),
    ambiente: 'local',
    origemPublica: 'http://localhost:3101',
    cookieSeguro: false,
    tetoDaSessaoSegundos: 43200,
  };
}

/** A mensagem da recusa. Falha o teste se a API subir. */
async function recusa(bancoUrl: string): Promise<string> {
  try {
    await subir(bancoUrl);
  } catch (erro) {
    return (erro as Error).message;
  }
  throw new Error('a API subiu com um papel que deveria ser recusado');
}

beforeAll(async () => {
  // As recusas e quedas daqui são provocadas; o registro delas só sujaria a saída.
  Logger.overrideLogger(false);
  banco = await criarBancoDeTeste('oficina_teste_subida');
  dono = new Pool({ connectionString: banco.url, max: 2 });
  // Sobra de uma execução interrompida: nenhum papel descartável, muito menos superusuário, fica.
  await varrerPapeisDescartaveis(dono);
  await criarPapeisDeConexaoAusentes(dono);
  await aplicarMigracoes(dono, { pasta: pastaPadraoDeMigracoes() });
  migrado = await criarBancoMigrado(BANCO_COM_DONO_COMUM);
});

afterEach(async () => {
  for (const aplicacao of abertas.splice(0)) await aplicacao.close();
});

/** Por conexão própria: vale mesmo que o pool do dono ou a derrubada do banco tenham falhado. */
async function derrubarPapeisDoArquivo(): Promise<void> {
  const administrador = new Pool({ connectionString: process.env.TESTE_BANCO_URL_ADMIN, max: 1 });
  try {
    await derrubarPapeisDescartaveis(administrador, papeis);
  } finally {
    await administrador.end();
  }
}

afterAll(async () => {
  try {
    await dono?.end();
  } finally {
    try {
      // Antes dos papéis: concessão e posse dentro do banco caem junto com ele.
      await migrado?.derrubar();
    } finally {
      try {
        await banco?.derrubar();
      } finally {
        await derrubarPapeisDoArquivo();
      }
    }
  }
});

describe('Privilégio do papel na subida (RG-001)', () => {
  test('a API recusa subir com papel superusuário', async () => {
    const papel = await criarPapel('superuser nobypassrls');
    const mensagem = await recusa(papel.url);
    expect(mensagem).toContain(`"${papel.nome}"`);
    expect(mensagem).toContain('rolsuper');
    expect(mensagem).not.toContain('rolbypassrls');
    expect(mensagem).not.toContain(papel.senha);
  });

  test('a API recusa subir com papel que tem BYPASSRLS', async () => {
    const papel = await criarPapel('nosuperuser bypassrls');
    const mensagem = await recusa(papel.url);
    expect(mensagem).toContain(`"${papel.nome}"`);
    expect(mensagem).toContain('rolbypassrls');
    expect(mensagem).not.toContain('rolsuper');
    expect(mensagem).not.toContain(papel.senha);
  });

  test('conexão privilegiada disfarçada com role= na URL também é recusada', async () => {
    const privilegiado = await criarPapel('superuser');
    const comum = await criarPapel('nosuperuser nobypassrls');
    const url = new URL(privilegiado.url);
    url.searchParams.set('options', `-c role=${comum.nome}`);
    const mensagem = await recusa(url.toString());
    expect(mensagem).toContain(`"${privilegiado.nome}"`);
    expect(mensagem).toContain('rolsuper');
  });

  /** Papel descartável sem login: o papel privilegiado de que os outros são membros. */
  async function criarGrupo(atributos: string): Promise<string> {
    const nome = nomeDePapelDescartavel();
    await dono.query(`create role ${escapeIdentifier(nome)} nologin ${atributos}`);
    papeis.push(nome);
    return nome;
  }

  test('a API recusa papel comum que é membro de papel com BYPASSRLS: SET ROLE chega lá', async () => {
    const privilegiado = await criarGrupo('nosuperuser bypassrls');
    const papel = await criarPapel('nosuperuser nobypassrls');
    await dono.query(`grant ${escapeIdentifier(privilegiado)} to ${escapeIdentifier(papel.nome)}`);
    // O próprio papel não tem atributo nenhum: só a membresia o denuncia.
    const { rows } = await dono.query(
      'select rolsuper, rolbypassrls from pg_roles where rolname = $1',
      [papel.nome],
    );
    expect(rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);

    const mensagem = await recusa(papel.url);
    expect(mensagem).toContain(`"${papel.nome}" → "${privilegiado}"`);
    expect(mensagem).toContain('rolbypassrls');
    expect(mensagem).not.toContain('rolsuper');
    expect(mensagem).not.toContain(papel.senha);
  });

  test('a membresia é percorrida até o fim: papel → grupo comum → superusuário', async () => {
    const privilegiado = await criarGrupo('superuser');
    const intermediario = await criarGrupo('nosuperuser nobypassrls');
    const papel = await criarPapel('nosuperuser nobypassrls');
    await dono.query(
      `grant ${escapeIdentifier(privilegiado)} to ${escapeIdentifier(intermediario)}`,
    );
    await dono.query(`grant ${escapeIdentifier(intermediario)} to ${escapeIdentifier(papel.nome)}`);
    const mensagem = await recusa(papel.url);
    expect(mensagem).toContain(`"${papel.nome}" → "${intermediario}" → "${privilegiado}"`);
    expect(mensagem).toContain('rolsuper');
  });

  test('membresia sem herança e sem SET também é recusada: quem administra a concede a si', async () => {
    const privilegiado = await criarGrupo('nosuperuser bypassrls');
    const papel = await criarPapel('nosuperuser nobypassrls');
    await dono.query(
      `grant ${escapeIdentifier(privilegiado)} to ${escapeIdentifier(papel.nome)} with inherit false, set false`,
    );
    const mensagem = await recusa(papel.url);
    expect(mensagem).toContain(`"${papel.nome}" → "${privilegiado}"`);
  });

  test('a membresia do papel corrente também conta quando a URL troca de papel com role=', async () => {
    const privilegiado = await criarGrupo('nosuperuser bypassrls');
    const membro = await criarGrupo('nosuperuser nobypassrls');
    const quemConecta = await criarPapel('nosuperuser nobypassrls');
    await dono.query(`grant ${escapeIdentifier(privilegiado)} to ${escapeIdentifier(membro)}`);
    await dono.query(`grant ${escapeIdentifier(membro)} to ${escapeIdentifier(quemConecta.nome)}`);
    const url = new URL(quemConecta.url);
    url.searchParams.set('options', `-c role=${membro}`);
    const mensagem = await recusa(url.toString());
    expect(mensagem).toContain(`"${privilegiado}"`);
    expect(mensagem).toContain('rolbypassrls');
  });

  test('membro só de papéis comuns sobe: a verificação não recusa toda membresia', async () => {
    const grupo = await criarGrupo('nosuperuser nobypassrls');
    const papel = await criarPapel('nosuperuser nobypassrls');
    await dono.query(`grant ${escapeIdentifier(grupo)} to ${escapeIdentifier(papel.nome)}`);
    const aplicacao = await subir(papel.url);
    const resposta = await request(aplicacao.getHttpServer()).get('/health/ready');
    expect(resposta.status).toBe(200);
  });

  test('não há pool da API sem a verificação: o criador exportado recusa o dono', async () => {
    await expect(criarPoolVerificado(configuracaoCom(banco.url))).rejects.toThrow('rolsuper');
  });

  test('a API sobe com papel sem privilégio', async () => {
    const papel = await criarPapel('nosuperuser nobypassrls');
    const aplicacao = await subir(papel.url);
    const resposta = await request(aplicacao.getHttpServer()).get('/health/ready');
    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual({
      situacao: 'PRONTO',
      componentes: { banco: { situacao: 'DISPONIVEL', tempoMs: expect.any(Number) } },
    });
    const vivo = await request(aplicacao.getHttpServer()).get('/health/live');
    expect(vivo.status).toBe(200);
  });

  test('sem conseguir consultar o privilégio, a API não sobe', async () => {
    const url = new URL(banco.url);
    url.port = '1';
    await expect(subir(url.toString())).rejects.toThrow('ECONNREFUSED');
  });
});

/**
 * O dono das tabelas não é superusuário nem tem BYPASSRLS, e mesmo assim não pode ser o papel da
 * API: TRUNCATE ignora a RLS, o dono desliga o FORCE com ALTER TABLE, lê plataforma.usuario_login
 * (que não tem RLS) e reescreve as funções SECURITY DEFINER. Colar a URL do migrador em BANCO_URL
 * é o engano mais provável em serviço gerenciado, que entrega um usuário só.
 */
describe('Dono de objeto na subida (RG-001)', () => {
  /** O dono comum que o apoio criou, agora com login, como o usuário único de um serviço gerenciado. */
  async function donoComLogin(): Promise<Papel> {
    const senha = randomBytes(24).toString('hex');
    await migrado.admin.query(
      `alter role ${escapeIdentifier(migrado.papelDono)} login password ${escapeLiteral(senha)}`,
    );
    return {
      nome: migrado.papelDono,
      senha,
      url: urlDe(migrado.papelDono, senha, BANCO_COM_DONO_COMUM),
    };
  }

  /**
   * A recusa cita uma relação de que o papel é dono — a primeira em ordem alfabética — e diz
   * quantas mais são. Qual é a primeira muda a cada migração que cria tabela, então o nome não é
   * fixado aqui; o que se afirma é que a relação citada existe, é de schema da aplicação, pertence
   * de fato ao dono das tabelas, é a primeira delas, e que a contagem bate com o catálogo.
   */
  async function exigirPosseDenunciada(mensagem: string): Promise<void> {
    const citada = /é dono de ([a-z_]+\.[a-z0-9_]+) \(e de mais (\d+)\)/.exec(mensagem);
    expect(citada, mensagem).not.toBeNull();
    const { rows } = await migrado.admin.query<{ relacao: string; outras: number }>(
      `select min(n.nspname::text || '.' || c.relname::text) as relacao,
              count(*)::int - 1 as outras
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         join pg_roles r on r.oid = c.relowner
        where r.rolname = $1 and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'`,
      [migrado.papelDono],
    );
    expect({ relacao: citada![1], outras: Number(citada![2]) }).toEqual(rows[0]);
    // E o dono das tabelas é dono de TODAS as de dado de oficina do contrato, que é o que torna a
    // recusa necessária: com ele a API desligaria o FORCE de qualquer uma.
    const { rows: deOficina } = await migrado.admin.query(
      `select c.oid::regclass::text as tabela
         from pg_class c join pg_roles r on r.oid = c.relowner
        where r.rolname = $1 and c.relkind = 'r' and c.relforcerowsecurity
        order by 1`,
      [migrado.papelDono],
    );
    expect(deOficina.map((linha) => linha.tabela)).toEqual(
      CONTRATO_DE_TABELAS.filter((t) => typeof t.isolamento === 'string')
        .map((t) => t.tabela)
        .sort(),
    );
  }

  test('o dono comum das tabelas não tem superusuário nem BYPASSRLS: só a posse o denuncia', async () => {
    const { rows } = await migrado.admin.query(
      'select rolsuper, rolbypassrls from pg_roles where rolname = $1',
      [migrado.papelDono],
    );
    expect(rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
  });

  test('a API recusa subir com o dono das tabelas: BANCO_URL igual à do migrador', async () => {
    const papel = await donoComLogin();
    const mensagem = await recusa(papel.url);
    expect(mensagem).toContain(`"${papel.nome}"`);
    expect(mensagem).toContain(`é dono do banco "${BANCO_COM_DONO_COMUM}"`);
    await exigirPosseDenunciada(mensagem);
    expect(mensagem).toContain('BANCO_URL_MIGRACAO');
    expect(mensagem).not.toContain('rolsuper');
    expect(mensagem).not.toContain('rolbypassrls');
    expect(mensagem).not.toContain(papel.senha);
  });

  test('a API recusa papel que é membro do dono das tabelas: SET ROLE chega lá', async () => {
    const papel = await criarPapel('nosuperuser nobypassrls', BANCO_COM_DONO_COMUM);
    await migrado.admin.query(
      `grant ${escapeIdentifier(migrado.papelDono)} to ${escapeIdentifier(papel.nome)} with inherit false, set false`,
    );
    const mensagem = await recusa(papel.url);
    expect(mensagem).toContain(`"${papel.nome}" → "${migrado.papelDono}"`);
    await exigirPosseDenunciada(mensagem);
    expect(mensagem).not.toContain(papel.senha);
  });

  test('a API recusa papel que é dono de uma única tabela', async () => {
    const papel = await criarPapel('nosuperuser nobypassrls', BANCO_COM_DONO_COMUM);
    await migrado.admin.query('create table oficina.sonda_de_posse (id int)');
    try {
      await migrado.admin.query(
        `alter table oficina.sonda_de_posse owner to ${escapeIdentifier(papel.nome)}`,
      );
      const mensagem = await recusa(papel.url);
      expect(mensagem).toContain('é dono de oficina.sonda_de_posse');
      expect(mensagem).not.toContain('dono do banco');
    } finally {
      await migrado.admin.query('drop table oficina.sonda_de_posse');
    }
  });

  test('a API recusa papel que é dono de função: reescreveria uma SECURITY DEFINER', async () => {
    const papel = await criarPapel('nosuperuser nobypassrls', BANCO_COM_DONO_COMUM);
    await migrado.admin.query(
      'create function oficina.sonda_de_posse() returns int language sql as $$ select 1 $$',
    );
    try {
      await migrado.admin.query(
        `alter function oficina.sonda_de_posse() owner to ${escapeIdentifier(papel.nome)}`,
      );
      const mensagem = await recusa(papel.url);
      expect(mensagem).toContain('é dono da função oficina.sonda_de_posse');
    } finally {
      await migrado.admin.query('drop function oficina.sonda_de_posse()');
    }
  });

  test('a API recusa papel que pode criar objeto num schema da aplicação', async () => {
    const papel = await criarPapel('nosuperuser nobypassrls', BANCO_COM_DONO_COMUM);
    await migrado.admin.query(`grant create on schema servico to ${escapeIdentifier(papel.nome)}`);
    try {
      const mensagem = await recusa(papel.url);
      expect(mensagem).toContain('pode criar objeto no schema "servico"');
      expect(mensagem).not.toContain('é dono');
    } finally {
      await migrado.admin.query(
        `revoke create on schema servico from ${escapeIdentifier(papel.nome)}`,
      );
    }
  });

  test('a API recusa o dono do banco mesmo sem tabela nenhuma', async () => {
    const papel = await criarPapel('nosuperuser nobypassrls');
    const nomeDoBanco = new URL(banco.url).pathname.slice(1);
    const { rows } = await dono.query<{ dono: string }>(
      'select datdba::regrole::text as dono from pg_database where datname = $1',
      [nomeDoBanco],
    );
    await dono.query(
      `alter database ${escapeIdentifier(nomeDoBanco)} owner to ${escapeIdentifier(papel.nome)}`,
    );
    try {
      const mensagem = await recusa(papel.url);
      expect(mensagem).toContain(`é dono do banco "${nomeDoBanco}"`);
    } finally {
      await dono.query(
        `alter database ${escapeIdentifier(nomeDoBanco)} owner to ${escapeIdentifier(rows[0].dono)}`,
      );
    }
  });

  test('o papel da aplicação sobe no banco migrado pelo dono comum: a recusa não é de todo mundo', async () => {
    const papel = await criarPapel('nosuperuser nobypassrls', BANCO_COM_DONO_COMUM);
    const aplicacao = await subir(papel.url);
    const resposta = await request(aplicacao.getHttpServer()).get('/health/ready');
    expect(resposta.status).toBe(200);
  });
});

/**
 * RG-004 [INVIOLÁVEL]: TZ=Asia/Tokyo vale para o processo Node; a sessão do banco herda o fuso do
 * servidor, e banco gerenciado vem em UTC. Entre 0h e 9h de Tóquio, current_date diria ontem — e
 * é com ele que a janela de vencimento do shaken será calculada.
 */
describe('Fuso da sessão do banco (RG-004)', () => {
  /** 1h da manhã do dia 22 em Tóquio; ainda dia 21 em UTC e em São Paulo. */
  const MADRUGADA_EM_TOQUIO = '2026-12-21T16:00:00Z';
  const CONSULTA = `select current_setting('TimeZone') as fuso,
                           current_date::text as hoje,
                           ($1::timestamptz)::date::text as dia_da_madrugada`;

  function diaEmToquio(): string {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
  }

  /** Papel cujo fuso padrão é UTC, como o de um banco gerenciado. */
  async function papelEmUtc(): Promise<Papel> {
    const papel = await criarPapel('nosuperuser nobypassrls');
    await dono.query(`alter role ${escapeIdentifier(papel.nome)} set timezone to 'UTC'`);
    return papel;
  }

  async function lerDoPool(url: string): Promise<Record<string, string>> {
    const pool = await criarPoolVerificado(configuracaoCom(url));
    try {
      return (await pool.query(CONSULTA, [MADRUGADA_EM_TOQUIO])).rows[0];
    } finally {
      await pool.end();
    }
  }

  test('o caso de partida é real: sem a API, a sessão desse papel fica em UTC e um dia atrás', async () => {
    const papel = await papelEmUtc();
    const cru = new Pool({ connectionString: papel.url, max: 1 });
    try {
      const { rows } = await cru.query(CONSULTA, [MADRUGADA_EM_TOQUIO]);
      expect(rows[0].fuso).toBe('UTC');
      expect(rows[0].dia_da_madrugada).toBe('2026-12-21');
    } finally {
      await cru.end();
    }
  });

  test('o pool da API fixa Asia/Tokyo: current_date é o dia de Tóquio', async () => {
    const papel = await papelEmUtc();
    const antes = diaEmToquio();
    const lido = await lerDoPool(papel.url);
    expect(lido.fuso).toBe('Asia/Tokyo');
    // À meia-noite de Tóquio o dia vira entre uma leitura e outra; as duas pontas valem.
    expect([antes, diaEmToquio()]).toContain(lido.hoje);
    expect(lido.dia_da_madrugada).toBe('2026-12-22');
  });

  test('toda conexão do pool nasce em Asia/Tokyo, não só a primeira', async () => {
    const papel = await papelEmUtc();
    const pool = await criarPoolVerificado(configuracaoCom(papel.url));
    try {
      const clientes = await Promise.all([pool.connect(), pool.connect(), pool.connect()]);
      try {
        const lidos = await Promise.all(
          clientes.map((cliente) =>
            cliente.query<{ fuso: string; pid: number }>(
              "select current_setting('TimeZone') as fuso, pg_backend_pid() as pid",
            ),
          ),
        );
        expect(new Set(lidos.map((lido) => lido.rows[0].pid)).size).toBe(3);
        expect(lidos.map((lido) => lido.rows[0].fuso)).toEqual(Array(3).fill('Asia/Tokyo'));
      } finally {
        for (const cliente of clientes) cliente.release();
      }
    } finally {
      await pool.end();
    }
  });

  test('options que já vem na URL é mantido, e o fuso da API vence o que a URL pedir', async () => {
    const papel = await papelEmUtc();
    const url = new URL(papel.url);
    url.searchParams.set('options', '-c timezone=UTC -c lock_timeout=1234');
    const pool = await criarPoolVerificado(configuracaoCom(url.toString()));
    try {
      const { rows } = await pool.query(
        "select current_setting('TimeZone') as fuso, current_setting('lock_timeout') as trava",
      );
      expect(rows[0].fuso).toBe('Asia/Tokyo');
      // O que não é fuso continua valendo: o options da URL não foi descartado.
      expect(rows[0].trava).toBe('1234ms');
    } finally {
      await pool.end();
    }
  });

  test('a subida recusa sessão fora de Asia/Tokyo, dizendo o fuso que achou', async () => {
    // Um intermediário de conexões pode descartar o options; a conferência é o que sobra.
    const papel = await papelEmUtc();
    const foraDoFuso = new Pool({ connectionString: papel.url, max: 1 });
    try {
      await expect(exigirFusoDeToquio(foraDoFuso)).rejects.toThrow(
        /A API não sobe: .*Asia\/Tokyo.*"UTC".*RG-004/,
      );
    } finally {
      await foraDoFuso.end();
    }
  });

  test('o banco migrado tem Asia/Tokyo como padrão: migrador, psql e worker também caem nele', async () => {
    const semOpcao = new Pool({
      connectionString: urlDe('postgres', '', BANCO_COM_DONO_COMUM),
      max: 1,
    });
    try {
      const { rows } = await semOpcao.query(CONSULTA, [MADRUGADA_EM_TOQUIO]);
      expect(rows[0].fuso).toBe('Asia/Tokyo');
      expect(rows[0].dia_da_madrugada).toBe('2026-12-22');
    } finally {
      await semOpcao.end();
    }
  });
});

describe('Prontidão com o banco fora do ar', () => {
  test('503 quando o banco deixa de aceitar a API, sem expor o motivo', async () => {
    const papel = await criarPapel('nosuperuser nobypassrls');
    const aplicacao = await subir(papel.url);
    await dono.query(`alter role ${escapeIdentifier(papel.nome)} nologin`);
    await dono.query(
      'select pg_terminate_backend(pid, 5000) from pg_stat_activity where usename = $1',
      [papel.nome],
    );
    const resposta = await request(aplicacao.getHttpServer()).get('/health/ready');
    expect(resposta.status).toBe(503);
    expect(resposta.body).toEqual({
      situacao: 'INDISPONIVEL',
      componentes: { banco: { situacao: 'INDISPONIVEL', tempoMs: expect.any(Number) } },
    });
  });
});

describe('Formato de erro no processo real', () => {
  test.each([
    ['rota inexistente', 404, 'API_NAO_ENCONTRADO', undefined],
    ['POST com corpo válido', 404, 'API_NAO_ENCONTRADO', '{"a":1}'],
    ['JSON malformado', 400, 'API_DADO_INVALIDO', '{"a":'],
  ])('%s responde %i com código e correlação', async (_caso, status, codigo, corpo) => {
    const aplicacao = await subir((await criarPapel('nosuperuser nobypassrls')).url);
    const servidor = request(aplicacao.getHttpServer());
    const pedido =
      corpo === undefined
        ? servidor.get('/nao-existe')
        : servidor.post('/nao-existe').set('content-type', 'application/json').send(corpo);
    const resposta = await pedido.set('x-correlacao', 'teste-correlacao-1');
    expect(resposta.status).toBe(status);
    // O código que veio de fora volta marcado: nunca é gravado como veio.
    expect(resposta.body).toEqual({ codigo, correlacao: 'ext-teste-correlacao-1' });
    expect(resposta.headers['x-correlacao']).toBe('ext-teste-correlacao-1');
  });

  test('sem correlação recebida, a API gera a sua, e ela vai no corpo e no cabeçalho', async () => {
    const aplicacao = await subir((await criarPapel('nosuperuser nobypassrls')).url);
    const resposta = await request(aplicacao.getHttpServer()).get('/nao-existe');
    expect(resposta.body.correlacao).toMatch(/^[0-9a-f-]{36}$/);
    expect(resposta.headers['x-correlacao']).toBe(resposta.body.correlacao);
  });

  test('corpo acima do teto é 413 com código e correlação, e não erro interno', async () => {
    const aplicacao = await subir((await criarPapel('nosuperuser nobypassrls')).url);
    const erros = vi.spyOn(Logger.prototype, 'error');
    try {
      const resposta = await request(aplicacao.getHttpServer())
        .post('/autenticacao/entrar')
        .set('content-type', 'application/json')
        .send(JSON.stringify({ email: 'a@b.jp', senha: 'x'.repeat(150_000) }));
      expect(resposta.status).toBe(413);
      expect(resposta.body).toEqual({
        codigo: 'API_CORPO_GRANDE_DEMAIS',
        correlacao: expect.stringMatching(/^[0-9a-f-]{36}$/),
      });
      // Pedido grande demais é recusa ao cliente: não acende alarme de erro interno.
      expect(erros).not.toHaveBeenCalled();
    } finally {
      erros.mockRestore();
    }
  });
});

describe('Tempos limite das conexões da API', () => {
  test('o servidor aplica os limites de comando e de transação parada', async () => {
    const papel = await criarPapel('nosuperuser nobypassrls');
    const pool = await criarPoolVerificado(configuracaoCom(papel.url));
    try {
      const { rows } = await pool.query(
        `select current_setting('statement_timeout') as comando,
                current_setting('idle_in_transaction_session_timeout') as parada`,
      );
      expect(rows).toEqual([{ comando: '10s', parada: '15s' }]);
      expect(pool.options.query_timeout).toBe(15_000);
      expect(pool.options.keepAlive).toBe(true);
    } finally {
      await pool.end();
    }
  });
});
