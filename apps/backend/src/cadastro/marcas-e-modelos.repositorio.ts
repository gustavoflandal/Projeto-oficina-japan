/**
 * Consultas do catálogo de marcas, modelos e motorizações da oficina, e a leitura da base de
 * plataforma (DOC-10). Só SQL: quem valida, normaliza e decide é o serviço. O mesmo desenho de
 * cliente.repositorio.ts e veiculo.repositorio.ts.
 *
 * RN-10-001 e proibição 13 do DOC-00 §7 [INVIOLÁVEL]: toda consulta vai como TEXTO, sem nome de
 * instrução preparada, pela conexão da unidade de trabalho. Sem contexto de oficina a consulta de
 * tabela de oficina falha. A oficina vai também como parâmetro, para servir aos índices.
 *
 * RN-10-002 e ADR-0032 [INVIOLÁVEL]: a base NÃO é lida daqui por tabela — a aplicação não tem
 * privilégio nenhum sobre `plataforma.marca_base` e `plataforma.modelo_base`. O que existe é a
 * chamada das duas funções de sugestão. Três coisas que a migração 0008 deixou medidas, e que
 * valem para quem chama:
 * - as funções NÃO normalizam nada: termo, marca e cada item da exclusão chegam já na forma
 *   normalizada, ou a resposta vem vazia;
 * - item NULO na lista de exclusão zera a resposta inteira (é como o SQL compara com nulo), e por
 *   isso `semNulo` recusa a lista antes de ela sair daqui;
 * - o teto é da função: pedir mil devolve 21.
 * A função devolve nome e forma normalizada, e nunca identificador: linha da base não tem
 * identificador que saia do banco.
 *
 * RN-10-005 [INVIOLÁVEL]: não há conferência de "esse nome já existe?" que sirva de garantia.
 * `acharPelaForma` é atalho de leitura. Quem decide é o índice único, e `criarSeNaoExistir` grava
 * com `on conflict do nothing` sobre as colunas dele: a recusa do índice não vira erro `23505` —
 * que abortaria a transação do veículo inteira —, vira "nenhuma linha devolvida" (RN-10-010).
 *
 * RN-10-019 [INVIOLÁVEL]: não há instrução de remover linha, e o papel do banco não tem o
 * privilégio. Remover é `marcarArquivado`, e ele vale nos dois sentidos.
 *
 * RN-10-018: `renomear` também não confere "esse nome já existe?". Ele grava o nome — e a forma,
 * quando ela muda —, e a recusa do índice único chega a quem chamou como erro `23505` com o nome
 * do índice (`INDICES_DE_NOME`). Aqui a transação é só o renomear, e a recusa é a resposta que o
 * dono recebe.
 *
 * As duas leituras da tela do dono (`listar` e `abrirModelo`) filtram o arquivado NO SQL, salvo
 * onde o serviço passa `true` na opção que o libera; e a contagem de veículos deixa de fora o
 * veículo arquivado em qualquer caso. As opções não têm valor padrão, e o que não for `true`
 * esconde — o desenho de `veiculo.repositorio.ts` (ADR-0028).
 *
 * RN-10-011 [INVIOLÁVEL]: nenhuma consulta daqui lê linha de outra oficina, e a função da base não
 * lê tabela de oficina nenhuma. O que entra na exclusão é a lista DESTA oficina.
 */
import { Injectable } from '@nestjs/common';
import type { Conexao } from './cliente.repositorio';

export type Nivel = 'marca' | 'modelo' | 'motorizacao';

/**
 * A tabela de cada nível, a coluna que aponta para o nível de cima e as colunas do índice único
 * (migração 0008). São constantes do código, nunca texto vindo de fora.
 */
const TABELAS = {
  marca: { tabela: 'oficina.marca', pai: null, indice: '(empresa_id, nome_normalizado)' },
  modelo: {
    tabela: 'oficina.modelo',
    pai: 'marca_id',
    indice: '(empresa_id, marca_id, nome_normalizado)',
  },
  motorizacao: {
    tabela: 'oficina.motorizacao',
    pai: 'modelo_id',
    indice: '(empresa_id, modelo_id, nome_normalizado)',
  },
} as const;

/** O índice único que garante a RN-10-005 em cada nível, pelo nome que a migração 0008 lhe deu. */
export const INDICES_DE_NOME: Readonly<Record<Nivel, string>> = {
  marca: 'marca_nome_unico_por_oficina',
  modelo: 'modelo_nome_unico_por_marca',
  motorizacao: 'motorizacao_nome_unico_por_modelo',
};

/** O que `acharPelaForma` devolve: o bastante para ligar o veículo à linha. */
export interface LinhaAchada {
  readonly id: string;
  readonly arquivado: boolean;
}

/** Uma linha do catálogo da oficina como a tela do dono a recebe. */
export interface LinhaDoCatalogo {
  readonly id: string;
  /** Como está gravado (RN-10-006). */
  readonly nome: string;
  /** Com este campo a tela escreve "arquivado", em texto (RG-011). */
  readonly arquivado: boolean;
}

/** A linha travada para renomear ou arquivar, com a forma gravada e o nível de cima. */
export interface LinhaTravada extends LinhaDoCatalogo {
  readonly nomeNormalizado: string;
  /** A marca do modelo, o modelo da motorização; nulo na marca. */
  readonly paiId: string | null;
}

export interface ModeloDaLista extends LinhaDoCatalogo {
  /** Veículos NÃO arquivados que apontam para o modelo. Inteiro. */
  readonly veiculos: number;
}

export interface MarcaDaLista extends LinhaDoCatalogo {
  readonly modelos: readonly ModeloDaLista[];
}

export interface ModeloAberto extends ModeloDaLista {
  readonly marca: LinhaDoCatalogo;
  readonly motorizacoes: readonly LinhaDoCatalogo[];
}

/** Uma linha da consulta da lista: a marca, e um modelo dela ou nenhum. */
export interface LinhaDaLista {
  readonly marca: LinhaDoCatalogo;
  readonly modelo: ModeloDaLista | null;
}

export interface OpcoesDaLista {
  readonly limite: number;
  /**
   * RN-10-019, ADR-0028: se a consulta traz marca e modelo arquivados. Só `true` para o dono que
   * pede, com o papel lido no banco. Sem valor padrão de propósito.
   */
  readonly incluirArquivados: boolean;
}

export interface OpcoesDoModelo {
  readonly limite: number;
  /**
   * Se o modelo arquivado, ou de marca arquivada, é achado. Só `true` para o dono, com o papel
   * lido no banco. Sem valor padrão de propósito.
   */
  readonly acharArquivado: boolean;
  /** Se as motorizações arquivadas vêm. Só `true` para o dono que pede. Sem valor padrão. */
  readonly incluirMotorizacoesArquivadas: boolean;
}

/**
 * A quantidade de veículos de um modelo. `not v.arquivado` não depende de papel nem de pedido:
 * veículo arquivado não é contado para ninguém, e a contagem não diz que ele existe.
 */
const VEICULOS = `(select count(*)::int from oficina.veiculo v
    where v.empresa_id = mo.empresa_id and v.modelo_id = mo.id and not v.arquivado)`;

/** O nome como está gravado e a forma normalizada dele. Sem identificador, de propósito. */
export interface NomeSugerido {
  readonly nome: string;
  readonly nomeNormalizado: string;
}

/**
 * Marca não tem nível de cima; modelo e motorização têm, sempre. Trocar um pelo outro é defeito
 * de quem chamou, e falha aqui em vez de virar consulta mais larga.
 */
function exigirPai(nivel: Nivel, paiId: string | null): void {
  if ((TABELAS[nivel].pai === null) !== (paiId === null)) {
    throw new Error(`Consulta de ${nivel} com o nível de cima trocado`);
  }
}

function exigirTeto(limite: number): void {
  if (!Number.isInteger(limite) || limite <= 0) {
    throw new Error('Consulta do catálogo sem teto de linhas: o limite é inteiro positivo');
  }
}

/**
 * Item nulo em `p_excluir` faz `<> all` valer nulo para toda linha, e a função devolve zero
 * linhas sem erro. Lista com item que não é texto é defeito, e não sai daqui.
 */
function semNulo(excluir: readonly string[]): string[] {
  if (excluir.some((forma) => typeof forma !== 'string')) {
    throw new Error('Lista de exclusão da base com item que não é texto');
  }
  return [...excluir];
}

@Injectable()
export class MarcasEModelosRepositorio {
  /** A linha com este nome normalizado, ARQUIVADA OU NÃO (RN-10-009, RN-10-019). */
  async acharPelaForma(
    conexao: Conexao,
    empresaId: string,
    nivel: Nivel,
    paiId: string | null,
    forma: string,
  ): Promise<LinhaAchada | null> {
    exigirPai(nivel, paiId);
    const { tabela, pai } = TABELAS[nivel];
    const { rows } = await conexao.query<LinhaAchada>(
      pai === null
        ? `select t.id, t.arquivado from ${tabela} t
            where t.empresa_id = $1 and t.nome_normalizado = $2`
        : `select t.id, t.arquivado from ${tabela} t
            where t.empresa_id = $1 and t.nome_normalizado = $2 and t.${pai} = $3`,
      pai === null ? [empresaId, forma] : [empresaId, forma, paiId],
    );
    return rows[0] ?? null;
  }

  /**
   * Grava a linha, ou não grava nada se o índice único já tem o nome. Devolve o identificador da
   * linha criada, ou nulo quando outra gravação ocupou o nome — inclusive uma que ainda estava em
   * curso: o `on conflict do nothing` ESPERA a outra transação terminar antes de decidir.
   */
  async criarSeNaoExistir(
    conexao: Conexao,
    empresaId: string,
    nivel: Nivel,
    paiId: string | null,
    nome: string,
    forma: string,
  ): Promise<string | null> {
    exigirPai(nivel, paiId);
    const { tabela, pai, indice } = TABELAS[nivel];
    const { rows } = await conexao.query<{ id: string }>(
      pai === null
        ? `insert into ${tabela} (empresa_id, nome, nome_normalizado)
           values ($1, $2, $3)
           on conflict ${indice} do nothing
           returning id`
        : `insert into ${tabela} (empresa_id, nome, nome_normalizado, ${pai})
           values ($1, $2, $3, $4)
           on conflict ${indice} do nothing
           returning id`,
      pai === null ? [empresaId, nome, forma] : [empresaId, nome, forma, paiId],
    );
    return rows[0]?.id ?? null;
  }

  /**
   * A linha como está, travada até o fim da transação. A trava é `for no key update`: não segura
   * quem está pendurando modelo, motorização ou veículo nela. Linha de outra oficina não é vista
   * (RLS, e a oficina no `where`), e volta nulo como a que não existe.
   */
  async travar(
    conexao: Conexao,
    empresaId: string,
    nivel: Nivel,
    id: string,
  ): Promise<LinhaTravada | null> {
    const { tabela, pai } = TABELAS[nivel];
    const paiId = pai === null ? 'null::uuid' : `t.${pai}`;
    const { rows } = await conexao.query<LinhaTravada>(
      `select t.id, t.nome, t.nome_normalizado as "nomeNormalizado", t.arquivado,
              ${paiId} as "paiId"
         from ${tabela} t
        where t.empresa_id = $1 and t.id = $2
          for no key update`,
      [empresaId, id],
    );
    return rows[0] ?? null;
  }

  /**
   * A forma normalizada de uma marca da oficina, sem trava: é com ela que a base é perguntada
   * sobre um modelo (os modelos da base são de uma marca da base). Nulo se a marca não é vista.
   */
  async formaDaMarca(conexao: Conexao, empresaId: string, id: string): Promise<string | null> {
    const { rows } = await conexao.query<{ forma: string }>(
      `select t.nome_normalizado as forma from oficina.marca t
        where t.empresa_id = $1 and t.id = $2`,
      [empresaId, id],
    );
    return rows[0]?.forma ?? null;
  }

  /**
   * Grava o nome e, quando ela muda, a forma normalizada. `forma` nula quer dizer "a forma é a
   * mesma": a coluna NÃO entra na instrução. Sem conferência antes: se o nome já existe naquele
   * nível, quem recusa é o índice único, com `23505` (RN-10-018).
   *
   * Por que a coluna fica de fora quando não muda — medido no PostgreSQL 16, e travado em teste
   * de integração: `nome_normalizado` está num índice único, e gravar nela faz o PostgreSQL
   * tratar a instrução como mudança de chave. Com o gatilho `marcar_alteracao` na tabela, isso
   * acontece mesmo gravando o MESMO valor. Mudança de chave e conferência de chave estrangeira
   * se esperam: o renomear espera as transações em curso que penduraram linha nesta (modelo na
   * marca, motorização ou veículo no modelo), e elas esperam por ele. Com a coluna fora da
   * instrução, quem só corrige a grafia não espera ninguém e não segura ninguém.
   *
   * O renomear que muda a forma tem uma SEGUNDA espera, medida em 24/12/2026 e travada em teste:
   * já com a linha travada, a gravação entra no índice único e ESPERA a transação em curso que
   * gravou, sem confirmar, outra linha com o nome novo (o balcão cadastrando um veículo com esse
   * nome). Se ela confirma, sai o `23505`; se desfaz, o renomear segue. É segurando a linha e
   * parado aí que o renomear fecha o impasse a três descrito em
   * docs/05-arquitetura/seguranca-e-multiempresa.md.
   */
  async renomear(
    conexao: Conexao,
    empresaId: string,
    nivel: Nivel,
    id: string,
    nome: string,
    forma: string | null,
  ): Promise<void> {
    const { tabela } = TABELAS[nivel];
    if (forma === null) {
      await conexao.query(`update ${tabela} set nome = $3 where empresa_id = $1 and id = $2`, [
        empresaId,
        id,
        nome,
      ]);
      return;
    }
    await conexao.query(
      `update ${tabela} set nome = $3, nome_normalizado = $4
        where empresa_id = $1 and id = $2`,
      [empresaId, id, nome, forma],
    );
  }

  /** Arquivar e desarquivar são a mesma instrução (RN-10-019). Não toca filho nem veículo. */
  async marcarArquivado(
    conexao: Conexao,
    empresaId: string,
    nivel: Nivel,
    id: string,
    arquivado: boolean,
  ): Promise<void> {
    await conexao.query(
      `update ${TABELAS[nivel].tabela} set arquivado = $3 where empresa_id = $1 and id = $2`,
      [empresaId, id, arquivado],
    );
  }

  /**
   * As marcas da oficina e os modelos de cada uma, numa consulta só, com teto: uma linha por
   * modelo, e uma linha sem modelo para a marca que não tem nenhum à vista. Só o que a OFICINA
   * tem; a base não se navega.
   *
   * Sem `incluirArquivados`, marca arquivada não vem — e os modelos dela vão junto — nem modelo
   * arquivado. Com ele, vêm todos, marcados.
   */
  async listar(
    conexao: Conexao,
    empresaId: string,
    opcoes: OpcoesDaLista,
  ): Promise<LinhaDaLista[]> {
    exigirTeto(opcoes.limite);
    // Qualquer coisa que não seja `true` mantém os dois filtros.
    const incluir = opcoes.incluirArquivados === true;
    const soModeloAtivo = incluir ? '' : 'and not mo.arquivado';
    const soMarcaAtiva = incluir ? '' : 'and not ma.arquivado';
    const { rows } = await conexao.query<LinhaDaLista>(
      `select json_build_object('id', ma.id, 'nome', ma.nome, 'arquivado', ma.arquivado) as marca,
              case when mo.id is null then null
                   else json_build_object('id', mo.id, 'nome', mo.nome, 'arquivado', mo.arquivado,
                                          'veiculos', ${VEICULOS})
              end as modelo
         from oficina.marca ma
         left join oficina.modelo mo
           on mo.empresa_id = ma.empresa_id and mo.marca_id = ma.id ${soModeloAtivo}
        where ma.empresa_id = $1 ${soMarcaAtiva}
        order by ma.nome_normalizado, ma.id, mo.nome_normalizado, mo.id
        limit $2`,
      [empresaId, opcoes.limite],
    );
    return rows;
  }

  /**
   * Um modelo pelo identificador, com a marca dele e as motorizações, estas com teto. Sem
   * `acharArquivado`, o modelo arquivado e o modelo de marca arquivada NÃO são achados — volta
   * nulo, como o que não existe. Sem `incluirMotorizacoesArquivadas`, motorização arquivada não
   * vem.
   */
  async abrirModelo(
    conexao: Conexao,
    empresaId: string,
    id: string,
    opcoes: OpcoesDoModelo,
  ): Promise<ModeloAberto | null> {
    exigirTeto(opcoes.limite);
    // Qualquer coisa que não seja `true` mantém os filtros.
    const soAtivos =
      opcoes.acharArquivado === true ? '' : 'and not mo.arquivado and not ma.arquivado';
    const { rows } = await conexao.query<Omit<ModeloAberto, 'motorizacoes'>>(
      `select mo.id, mo.nome, mo.arquivado, ${VEICULOS} as veiculos,
              json_build_object('id', ma.id, 'nome', ma.nome, 'arquivado', ma.arquivado) as marca
         from oficina.modelo mo
         join oficina.marca ma on ma.empresa_id = mo.empresa_id and ma.id = mo.marca_id
        where mo.empresa_id = $1 and mo.id = $2 ${soAtivos}`,
      [empresaId, id],
    );
    const modelo = rows[0];
    if (modelo === undefined) return null;
    const soMotorizacaoAtiva =
      opcoes.incluirMotorizacoesArquivadas === true ? '' : 'and not t.arquivado';
    const motorizacoes = await conexao.query<LinhaDoCatalogo>(
      `select t.id, t.nome, t.arquivado
         from oficina.motorizacao t
        where t.empresa_id = $1 and t.modelo_id = $2 ${soMotorizacaoAtiva}
        order by t.nome_normalizado, t.id
        limit $3`,
      [empresaId, id, opcoes.limite],
    );
    return { ...modelo, motorizacoes: motorizacoes.rows };
  }

  /**
   * As linhas NÃO arquivadas da oficina cujo nome normalizado contém o termo, com teto. O termo é
   * procurado com `strpos`: não há curinga para escapar. Termo vazio casa tudo, e é o teto que
   * segura (RN-10-013). O nome idêntico ao termo vem primeiro, como na função da base.
   */
  async sugerirDaOficina(
    conexao: Conexao,
    empresaId: string,
    nivel: Nivel,
    paiId: string | null,
    termo: string,
    limite: number,
  ): Promise<NomeSugerido[]> {
    exigirPai(nivel, paiId);
    exigirTeto(limite);
    const { tabela, pai } = TABELAS[nivel];
    const doPai = pai === null ? '' : `and t.${pai} = $4`;
    const { rows } = await conexao.query<NomeSugerido>(
      `select t.nome, t.nome_normalizado as "nomeNormalizado"
         from ${tabela} t
        where t.empresa_id = $1 and not t.arquivado and strpos(t.nome_normalizado, $2) > 0 ${doPai}
        order by (t.nome_normalizado = $2) desc, t.nome_normalizado, t.id
        limit $3`,
      pai === null ? [empresaId, termo, limite] : [empresaId, termo, limite, paiId],
    );
    return rows;
  }

  /**
   * As formas normalizadas da oficina que casam o termo, ARQUIVADAS INCLUSIVE: é a lista que tira
   * da sugestão da base o que a oficina já tem, e é por levar o arquivado que a marca arquivada
   * não volta pela base (RN-10-012). Com teto.
   */
  async formasDaOficina(
    conexao: Conexao,
    empresaId: string,
    nivel: Nivel,
    paiId: string | null,
    termo: string,
    limite: number,
  ): Promise<string[]> {
    exigirPai(nivel, paiId);
    exigirTeto(limite);
    const { tabela, pai } = TABELAS[nivel];
    const doPai = pai === null ? '' : `and t.${pai} = $4`;
    const { rows } = await conexao.query<{ forma: string }>(
      `select t.nome_normalizado as forma
         from ${tabela} t
        where t.empresa_id = $1 and strpos(t.nome_normalizado, $2) > 0 ${doPai}
        order by t.nome_normalizado
        limit $3`,
      pai === null ? [empresaId, termo, limite] : [empresaId, termo, limite, paiId],
    );
    return rows.map((linha) => linha.forma);
  }

  /** `termo` e cada item de `excluir` JÁ na forma de `normalizarTexto`. */
  async sugerirMarcaDaBase(
    conexao: Conexao,
    termo: string,
    excluir: readonly string[],
    limite: number,
  ): Promise<NomeSugerido[]> {
    exigirTeto(limite);
    const { rows } = await conexao.query<NomeSugerido>(
      `select b.nome, b.nome_normalizado as "nomeNormalizado"
         from plataforma.sugerir_marca_base($1, $2::text[], $3) b`,
      [termo, semNulo(excluir), limite],
    );
    return rows;
  }

  /** `marca`, `termo` e cada item de `excluir` JÁ na forma de `normalizarTexto`. */
  async sugerirModeloDaBase(
    conexao: Conexao,
    marca: string,
    termo: string,
    excluir: readonly string[],
    limite: number,
  ): Promise<NomeSugerido[]> {
    exigirTeto(limite);
    const { rows } = await conexao.query<NomeSugerido>(
      `select b.nome, b.nome_normalizado as "nomeNormalizado"
         from plataforma.sugerir_modelo_base($1, $2, $3::text[], $4) b`,
      [marca, termo, semNulo(excluir), limite],
    );
    return rows;
  }
}
