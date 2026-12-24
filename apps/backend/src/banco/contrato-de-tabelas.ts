/**
 * Contrato das tabelas (RG-001 [INVIOLÁVEL]). Toda tabela do banco, em qualquer schema que não
 * seja do sistema, precisa estar declarada aqui: com a coluna que a isola por oficina ou, se não tiver RLS, com o motivo. As
 * varreduras deste arquivo leem o catálogo do PostgreSQL; o teste de contrato as roda contra o
 * banco migrado e falha se houver tabela sem RLS forçado, sem coluna de empresa, com política
 * diferente da estrita, não declarada ou com concessão diferente da declarada.
 *
 * No código o inquilino se chama `empresa`, como no chassi de origem, e representa a oficina.
 */
import type { Pool } from 'pg';

export const PRIVILEGIOS = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
] as const;
export type Privilegio = (typeof PRIVILEGIOS)[number];

export interface ContratoDeTabela {
  readonly tabela: string;
  /**
   * Texto: a coluna que carrega a oficina, comparada ao contexto pela política estrita. É
   * `empresa_id` em toda tabela, menos na da própria oficina, em que é o `id`.
   * Objeto: tabela sem RLS e o motivo. Só o controle do migrador e o que estiver em USOS_GLOBAIS.
   */
  readonly isolamento: string | { readonly semRls: string };
  readonly oficina_app: readonly Privilegio[];
  readonly oficina_worker: readonly Privilegio[];
}

/**
 * USOS_GLOBAIS: tudo o que pode ser lido sem contexto de oficina. São três, de duas espécies.
 *
 * 1. A leitura de autenticação. O login precisa achar o usuário pelo email antes de saber de que
 *    oficina ele é. A aplicação não lê a tabela: executa a função, que busca por igualdade e
 *    devolve só os dois identificadores. O resumo da senha e o idioma são lidos depois, com o
 *    contexto da oficina, debaixo da RLS (LeituraDeAutenticacao).
 *
 * 2. A base de marcas e modelos (ADR-0032, RN-10-002 [INVIOLÁVEL]). É tabela de REFERÊNCIA: não
 *    tem coluna de oficina, não guarda dado de oficina nenhum e por isso não tem política — nem
 *    `USING (true)`. É lida sem contexto porque não há o que isolar, e não por exceção à RG-001.
 *    A forma é a mesma do item 1: a aplicação tem ZERO privilégio sobre as tabelas e só executa a
 *    função de sugestão, que só lê, devolve só o nome e a forma normalizada e corta no próprio
 *    teto. Só migração escreve na base.
 *
 * O acréscimo de cada oficina NÃO está aqui: mora em oficina.marca, oficina.modelo e
 * oficina.motorizacao, debaixo da política estrita, como todo dado de oficina.
 *
 * Acrescentar um item aqui é decisão de arquitetura, não detalhe de implementação. Os itens 2
 * entraram pelo ADR-0032, afirmado pelo dono do projeto em 23/12/2026.
 */
export const USOS_GLOBAIS = [
  {
    uso: 'LEITURA_DE_AUTENTICACAO',
    tabela: 'plataforma.usuario_login',
    funcao: 'plataforma.localizar_login(text)',
    devolve: ['usuario_id', 'empresa_id'],
    motivo:
      'O login acha o usuário pelo email antes de existir contexto de oficina. A aplicação não ' +
      'lê a tabela; só executa a função, que devolve os dois identificadores de um email exato.',
  },
  {
    uso: 'SUGESTAO_DE_MARCA_DA_BASE',
    tabela: 'plataforma.marca_base',
    funcao: 'plataforma.sugerir_marca_base(text, text[], integer)',
    devolve: ['nome', 'nome_normalizado'],
    motivo:
      'Tabela de referência entregue por nós (ADR-0032): não tem coluna de oficina nem dado de ' +
      'oficina, e por isso não tem política. A aplicação não lê a tabela; só executa a função, ' +
      'que só lê e devolve o nome e a forma normalizada. Só migração escreve nela.',
  },
  {
    uso: 'SUGESTAO_DE_MODELO_DA_BASE',
    tabela: 'plataforma.modelo_base',
    funcao: 'plataforma.sugerir_modelo_base(text, text, text[], integer)',
    devolve: ['nome', 'nome_normalizado'],
    motivo:
      'Tabela de referência entregue por nós (ADR-0032): não tem coluna de oficina nem dado de ' +
      'oficina, e por isso não tem política. A aplicação não lê a tabela; só executa a função, ' +
      'que só lê e devolve o nome e a forma normalizada. Só migração escreve nela.',
  },
] as const;

const CADASTRO: readonly Privilegio[] = ['SELECT', 'INSERT', 'UPDATE'];

export const CONTRATO_DE_TABELAS: readonly ContratoDeTabela[] = [
  {
    tabela: 'plataforma.migracao',
    isolamento: { semRls: 'Controle do migrador, sem dado de oficina; a aplicação não acessa' },
    oficina_app: [],
    oficina_worker: [],
  },
  ...USOS_GLOBAIS.map((uso) => ({
    tabela: uso.tabela,
    isolamento: { semRls: uso.motivo },
    oficina_app: [],
    oficina_worker: [],
  })),
  { tabela: 'plataforma.empresa', isolamento: 'id', oficina_app: CADASTRO, oficina_worker: [] },
  {
    tabela: 'plataforma.usuario',
    isolamento: 'empresa_id',
    oficina_app: CADASTRO,
    oficina_worker: [],
  },
  {
    tabela: 'plataforma.assinatura',
    isolamento: 'empresa_id',
    oficina_app: ['SELECT'],
    oficina_worker: [],
  },
  {
    tabela: 'plataforma.auditoria',
    isolamento: 'empresa_id',
    oficina_app: ['SELECT', 'INSERT'],
    oficina_worker: [],
  },
  // CADASTRO não tem DELETE: apagar cliente e veículo não existe (RN-02-007, RN-03-010
  // [INVIOLÁVEL]). Remover da operação é arquivar, que é UPDATE.
  {
    tabela: 'oficina.cliente',
    isolamento: 'empresa_id',
    oficina_app: CADASTRO,
    oficina_worker: [],
  },
  {
    tabela: 'oficina.veiculo',
    isolamento: 'empresa_id',
    oficina_app: CADASTRO,
    oficina_worker: [],
  },
  // O catálogo da oficina (DOC-10 §3.3, RN-10-001 [INVIOLÁVEL]). Também sem DELETE: apagar marca,
  // modelo ou motorização não existe, para nenhum papel (RN-10-019 [INVIOLÁVEL]).
  { tabela: 'oficina.marca', isolamento: 'empresa_id', oficina_app: CADASTRO, oficina_worker: [] },
  { tabela: 'oficina.modelo', isolamento: 'empresa_id', oficina_app: CADASTRO, oficina_worker: [] },
  {
    tabela: 'oficina.motorizacao',
    isolamento: 'empresa_id',
    oficina_app: CADASTRO,
    oficina_worker: [],
  },
];

/** Variável de sessão que a política estrita lê. A mesma da unidade de trabalho. */
const VARIAVEL_DE_EMPRESA = 'app.empresa_id';

/**
 * Recorte opcional das varreduras. Sem ele — que é como o teste de contrato roda — a varredura
 * olha TODO schema que não é do sistema: `public` e schema de módulo que ainda não existe
 * inclusive. Não há lista de schemas para esquecer de atualizar.
 */
type Schemas = readonly string[] | undefined;

/** Filtro de schema para as consultas ao catálogo; o parâmetro $1 é o recorte, ou null. */
const SCHEMA_VARRIDO = `n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
        and ($1::text[] is null or n.nspname = any($1))`;

const recorte = (schemas: Schemas): [string[] | null] => [schemas ? [...schemas] : null];

const colunaDeIsolamento = (tabela: string): string => {
  const declarada = CONTRATO_DE_TABELAS.find((t) => t.tabela === tabela)?.isolamento;
  return typeof declarada === 'string' ? declarada : 'empresa_id';
};

const semRlsDeclarada = (tabela: string): boolean => {
  const declarada = CONTRATO_DE_TABELAS.find((t) => t.tabela === tabela)?.isolamento;
  return typeof declarada === 'object';
};

/**
 * A forma estrita, como o PostgreSQL a devolve em pg_policies: `current_setting` com um argumento
 * só E o cast para uuid. Sem contexto de oficina a consulta falha em vez de devolver vazio, e são
 * as duas partes juntas que seguram isso — cada uma cobre um estado de conexão. Ver
 * docs/05-arquitetura/seguranca-e-multiempresa.md, "De onde vem, de fato, a garantia da RG-001".
 */
function politicaEstrita(coluna: string): string {
  return `(${coluna} = (current_setting('${VARIAVEL_DE_EMPRESA}'::text))::uuid)`;
}

/**
 * Tabelas e visões que não têm RLS habilitado E forçado. Visão entra na lista sempre: ela lê com
 * o privilégio do dono e não tem política própria. As tabelas declaradas sem RLS no contrato
 * ficam de fora, a não ser que `incluirDeclaradas` peça o retrato inteiro.
 */
export async function tabelasSemRlsForcado(
  pool: Pool,
  schemas?: Schemas,
  opcoes: { incluirDeclaradas?: boolean } = {},
): Promise<string[]> {
  const { rows } = await pool.query<{ tabela: string }>(
    `select n.nspname || '.' || c.relname as tabela
       from pg_catalog.pg_class c
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where ${SCHEMA_VARRIDO}
        and c.relkind in ('r', 'p', 'v', 'm', 'f')
        and not (c.relrowsecurity and c.relforcerowsecurity)
      order by 1`,
    recorte(schemas),
  );
  const todas = rows.map((linha) => linha.tabela);
  return opcoes.incluirDeclaradas === true ? todas : todas.filter((t) => !semRlsDeclarada(t));
}

/** Trechos que afrouxam a política. Servem para a acusação dizer o que está errado. */
const AFROUXAMENTOS: readonly (readonly [RegExp, string])[] = [
  [/nullif/i, 'usa nullif'],
  [/coalesce/i, 'usa coalesce'],
  [/current_setting\s*\([^()]*,/i, 'usa current_setting com missing_ok'],
  [/\btrue\b/i, 'usa true'],
  [/\bis\s+(not\s+)?null\b/i, 'usa IS NULL'],
  [/\bor\b/i, 'usa OR'],
];

interface LinhaDePolitica {
  tabela: string;
  politica: string | null;
  comando: string | null;
  permissiva: boolean | null;
  para_todos: boolean | null;
  usando: string | null;
  verificando: string | null;
}

/**
 * Políticas que não são, literalmente, a forma estrita. Cada tabela com RLS tem de ter uma
 * política só, permissiva, para todos os comandos e todos os papéis, com USING e WITH CHECK
 * iguais à forma estrita. Qualquer outra coisa é acusada — a lista de afrouxamentos só dá nome
 * ao motivo; quem decide é a comparação exata.
 *
 * Devolve acusações no formato `schema.tabela: motivo`.
 */
export async function politicasPermissivas(pool: Pool, schemas?: Schemas): Promise<string[]> {
  const { rows } = await pool.query<LinhaDePolitica>(
    `select n.nspname || '.' || c.relname as tabela,
            p.polname as politica,
            p.polcmd::text as comando,
            p.polpermissive as permissiva,
            p.polroles = '{0}'::oid[] as para_todos,
            pg_catalog.pg_get_expr(p.polqual, p.polrelid) as usando,
            pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) as verificando
       from pg_catalog.pg_class c
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       left join pg_catalog.pg_policy p on p.polrelid = c.oid
      where ${SCHEMA_VARRIDO}
        and c.relkind in ('r', 'p')
        and (c.relrowsecurity or p.oid is not null)
      order by 1, 2`,
    recorte(schemas),
  );
  const acusacoes: string[] = [];
  const porTabela = new Map<string, LinhaDePolitica[]>();
  for (const linha of rows) {
    porTabela.set(linha.tabela, [...(porTabela.get(linha.tabela) ?? []), linha]);
  }
  for (const [tabela, linhas] of porTabela) {
    const politicas = linhas.filter((linha) => linha.politica !== null);
    if (politicas.length !== 1) {
      acusacoes.push(`${tabela}: tem ${politicas.length} políticas; o contrato exige exatamente 1`);
    }
    const estrita = politicaEstrita(colunaDeIsolamento(tabela));
    for (const p of politicas) {
      const onde = `${tabela}: política ${p.politica}`;
      if (p.comando !== '*') acusacoes.push(`${onde} não vale para todos os comandos`);
      if (p.para_todos !== true) acusacoes.push(`${onde} não vale para todos os papéis`);
      if (p.permissiva !== true) acusacoes.push(`${onde} é restritiva, sem política que conceda`);
      if (p.verificando === null) acusacoes.push(`${onde}: WITH CHECK ausente`);
      for (const [nome, expressao] of [
        ['USING', p.usando],
        ['WITH CHECK', p.verificando],
      ] as const) {
        if (expressao === null || expressao === estrita) continue;
        const motivos = AFROUXAMENTOS.filter(([padrao]) => padrao.test(expressao)).map(
          ([, motivo]) => motivo,
        );
        acusacoes.push(
          `${onde}: ${nome} difere da forma estrita` +
            (motivos.length > 0 ? ` (${motivos.join(', ')})` : '') +
            `: ${expressao}`,
        );
      }
      if (p.usando === null) acusacoes.push(`${onde}: USING ausente`);
    }
  }
  return acusacoes;
}

/**
 * Tabelas sem a coluna que carrega a oficina — `uuid`, não nula. Ficam de fora só as declaradas
 * sem RLS no contrato.
 */
export async function tabelasSemColunaDeEmpresa(pool: Pool, schemas?: Schemas): Promise<string[]> {
  const { rows } = await pool.query<{ tabela: string; colunas: string[] }>(
    `select n.nspname || '.' || c.relname as tabela,
            coalesce(array_agg(a.attname::text) filter (where a.attname is not null), '{}') as colunas
       from pg_catalog.pg_class c
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       left join pg_catalog.pg_attribute a
         on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        and a.atttypid = 'uuid'::regtype and a.attnotnull
      where ${SCHEMA_VARRIDO} and c.relkind in ('r', 'p')
      group by 1
      order by 1`,
    recorte(schemas),
  );
  return rows
    .filter((linha) => !semRlsDeclarada(linha.tabela))
    .filter((linha) => !linha.colunas.includes(colunaDeIsolamento(linha.tabela)))
    .map((linha) => linha.tabela);
}

/**
 * Diferenças entre o banco e o contrato: tabela não declarada, tabela declarada que não existe e
 * concessão a mais ou a menos para oficina_app e oficina_worker. Concessão a PUBLIC conta para
 * os dois papéis.
 *
 * has_table_privilege só responde pela tabela inteira. Concessão por coluna
 * (GRANT SELECT (coluna)) e concessão em sequência são lidas à parte, direto da lista de acesso
 * de cada coluna e de cada sequência. O contrato não declara nenhuma das duas: toda uma que
 * alcance oficina_app ou oficina_worker é acusada, com tabela, coluna, papel e privilégio — mesmo
 * a que só repete um privilégio que o papel já tem pela tabela, porque ela sobreviveria à
 * revogação da tabela.
 */
export async function concessoesForaDoContrato(pool: Pool): Promise<string[]> {
  const { rows } = await pool.query<{ tabela: string; papel: string; privilegios: Privilegio[] }>(
    `select n.nspname || '.' || c.relname as tabela, papel,
            coalesce(array_agg(p order by p) filter (where has_table_privilege(papel, c.oid, p)), '{}') as privilegios
       from pg_catalog.pg_class c
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      cross join unnest(array['oficina_app', 'oficina_worker']) papel
      cross join unnest($2::text[]) p
      where ${SCHEMA_VARRIDO} and c.relkind in ('r', 'p', 'v', 'm', 'f')
      group by 1, 2
      order by 1, 2`,
    [null, [...PRIVILEGIOS]],
  );
  const acusacoes: string[] = [];
  const noBanco = new Set(rows.map((linha) => linha.tabela));
  for (const declarada of CONTRATO_DE_TABELAS) {
    if (!noBanco.has(declarada.tabela)) {
      acusacoes.push(`${declarada.tabela}: declarada no contrato, não existe no banco`);
    }
  }
  for (const linha of rows) {
    const declarada = CONTRATO_DE_TABELAS.find((t) => t.tabela === linha.tabela);
    if (declarada === undefined) {
      if (linha.papel === 'oficina_app') {
        acusacoes.push(`${linha.tabela}: não declarada no contrato`);
      }
      continue;
    }
    const esperados = declarada[linha.papel as 'oficina_app' | 'oficina_worker'];
    for (const privilegio of linha.privilegios) {
      if (!esperados.includes(privilegio)) {
        acusacoes.push(`${linha.tabela}: ${linha.papel} tem ${privilegio} fora do contrato`);
      }
    }
    for (const privilegio of esperados) {
      if (!linha.privilegios.includes(privilegio)) {
        acusacoes.push(`${linha.tabela}: ${linha.papel} não tem ${privilegio} do contrato`);
      }
    }
  }
  return [...acusacoes, ...(await concessoesPorColunaOuEmSequencia(pool))];
}

/**
 * Lê as listas de acesso (pg_attribute.attacl e, para sequência, pg_class.relacl) em vez de
 * perguntar por has_column_privilege: essa função responde "sim" também quando o privilégio vem
 * da tabela, e não deixaria separar a concessão por coluna da concessão declarada no contrato.
 *
 * Uma entrada alcança o papel quando foi concedida a PUBLIC (beneficiário 0), ao próprio papel ou
 * a um papel cujo privilégio ele HERDA (pg_has_role com 'usage'). Membresia sem herança
 * (inherit false), que só vale depois de SET ROLE, não é vista aqui — como não é vista na
 * consulta de tabela inteira acima, porque has_table_privilege segue a mesma regra.
 *
 * Coluna de sistema entra na varredura (não há filtro de attnum): select (ctid) concedido numa
 * tabela que o papel não lê deixaria contar as linhas dela.
 */
async function concessoesPorColunaOuEmSequencia(pool: Pool): Promise<string[]> {
  const { rows } = await pool.query<{
    objeto: string;
    forma: 'por coluna' | 'em sequência';
    papel: string;
    privilegio: string;
    origem: string | null;
  }>(
    `with entradas as (
       select n.nspname || '.' || c.relname || '.' || a.attname as objeto,
              'por coluna' as forma, e.grantee, e.privilege_type
         from pg_catalog.pg_class c
         join pg_catalog.pg_namespace n on n.oid = c.relnamespace
         join pg_catalog.pg_attribute a
           on a.attrelid = c.oid and not a.attisdropped
        cross join lateral aclexplode(a.attacl) e
        where ${SCHEMA_VARRIDO} and c.relkind in ('r', 'p', 'v', 'm', 'f')
       union all
       select n.nspname || '.' || c.relname, 'em sequência', e.grantee, e.privilege_type
         from pg_catalog.pg_class c
         join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        cross join lateral aclexplode(c.relacl) e
        where ${SCHEMA_VARRIDO} and c.relkind = 'S'
     )
     select distinct e.objeto, e.forma, papel, e.privilege_type as privilegio,
            case when e.grantee = 0 then 'PUBLIC'
                 when e.grantee::regrole::text <> papel then e.grantee::regrole::text
            end as origem
       from entradas e
      cross join unnest(array['oficina_app', 'oficina_worker']) papel
      where e.grantee = 0 or pg_catalog.pg_has_role(papel, e.grantee, 'usage')
      order by 1, 3, 4, 5`,
    recorte(undefined),
  );
  return rows.map(
    (linha) =>
      `${linha.objeto}: ${linha.papel} tem ${linha.privilegio} ${linha.forma}` +
      (linha.origem === null ? '' : `, concedido a ${linha.origem}`) +
      ', fora do contrato',
  );
}

/**
 * Tabelas que têm a coluna `alterado_em` e não têm, ligado, um gatilho BEFORE UPDATE por linha que
 * execute plataforma.marcar_alteracao. Sem ele a coluna tem só o valor padrão e diz para sempre a
 * data de criação.
 */
export async function tabelasComAlteradoEmSemGatilho(
  pool: Pool,
  schemas?: Schemas,
): Promise<string[]> {
  // tgtype: bit 0 = por linha, bit 1 = BEFORE, bit 4 = UPDATE. tgenabled 'D' = desligado.
  const { rows } = await pool.query<{ tabela: string }>(
    `select n.nspname || '.' || c.relname as tabela
       from pg_catalog.pg_attribute a
       join pg_catalog.pg_class c on c.oid = a.attrelid
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where ${SCHEMA_VARRIDO} and c.relkind in ('r', 'p')
        and a.attname = 'alterado_em' and a.attnum > 0 and not a.attisdropped
        and not exists (
          select 1
            from pg_catalog.pg_trigger g
           where g.tgrelid = c.oid
             and not g.tgisinternal
             and g.tgenabled <> 'D'
             and g.tgfoid = 'plataforma.marcar_alteracao()'::regprocedure
             and (g.tgtype & 1) = 1 and (g.tgtype & 2) = 2 and (g.tgtype & 16) = 16
        )
      order by 1`,
    recorte(schemas),
  );
  return rows.map((linha) => linha.tabela);
}

/**
 * Funções SECURITY DEFINER de todo schema que não é do sistema e quem as executa. Função assim roda com o
 * privilégio do dono: é o outro caminho, além de tabela sem RLS, para ler sem contexto.
 */
export async function funcoesComPrivilegioDoDono(
  pool: Pool,
): Promise<{ funcao: string; executam: string[] }[]> {
  const { rows } = await pool.query<{ funcao: string; executam: string[] }>(
    `select n.nspname || '.' || p.proname || '(' || pg_catalog.oidvectortypes(p.proargtypes) || ')' as funcao,
            coalesce(array_agg(papel order by papel) filter (where has_function_privilege(papel, p.oid, 'execute')), '{}') as executam
       from pg_catalog.pg_proc p
       join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      cross join unnest(array['oficina_app', 'oficina_worker', 'public']) papel
      where ${SCHEMA_VARRIDO} and p.prosecdef
      group by 1
      order by 1`,
    [null],
  );
  return rows;
}

/**
 * Colunas em ponto flutuante ou no tipo money (RG-002, RG-003 [INVIOLÁVEL]): dinheiro é inteiro
 * de iene, e tempo de serviço e quilometragem também são inteiros.
 *
 * [DEBITO: a varredura não vê `numeric` com escala (numeric(10,2) guarda centavo) nem domínio
 *  criado sobre float ou numeric: compara só o nome do tipo da coluna — sessão-alvo: antes da
 *  CAT-1, que cria a primeira tabela de preço]
 */
export async function colunasEmPontoFlutuante(pool: Pool, schemas?: Schemas): Promise<string[]> {
  const { rows } = await pool.query<{ coluna: string }>(
    `select n.nspname || '.' || c.relname || '.' || a.attname || ' (' || t.typname || ')' as coluna
       from pg_catalog.pg_attribute a
       join pg_catalog.pg_class c on c.oid = a.attrelid
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       join pg_catalog.pg_type t on t.oid = a.atttypid
      where ${SCHEMA_VARRIDO} and c.relkind in ('r', 'p')
        and a.attnum > 0 and not a.attisdropped
        and t.typname in ('float4', 'float8', 'money', '_float4', '_float8', '_money')
      order by 1`,
    recorte(schemas),
  );
  return rows.map((linha) => linha.coluna);
}
