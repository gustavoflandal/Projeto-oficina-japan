/**
 * Consultas do cadastro de cliente (DOC-02). Só SQL: quem valida e normaliza é o serviço.
 *
 * RN-02-001 e proibição 13 do DOC-00 §7 [INVIOLÁVEL]: toda consulta daqui vai como TEXTO, sem nome
 * de instrução preparada, pela conexão que a unidade de trabalho entrega — a que está na transação
 * com o contexto de oficina. Este arquivo não conhece o pool. Chamada com conexão sem contexto, a
 * política da tabela faz a consulta falhar; não devolve zero linhas.
 *
 * A oficina vai também como parâmetro em toda consulta. Não substitui a política, que continua
 * sendo a guarda: serve aos índices, que começam todos por `empresa_id`.
 *
 * RN-02-007 [INVIOLÁVEL]: não há instrução de remover linha neste arquivo, e o papel do banco não
 * tem o privilégio. Tirar da operação é arquivar.
 *
 * RN-02-008 [INVIOLÁVEL]: `listar` e `parecidos` são os dois lugares que devolvem mais de um
 * cliente, e os dois filtram `not arquivado` na própria consulta. `parecidos` não tem parâmetro
 * que desligue o filtro. `listar` tem um, `incluirArquivados`, obrigatório e sem valor padrão, que
 * existe para a RN-02-013: quem o liga é o serviço, e só depois de ler no banco que o autor é dono.
 * A contagem de veículos, que vai em toda resposta, não conta veículo arquivado (RN-03-010).
 *
 * RN-02-012: as duas consultas de lista levam `limit`. Quem chama pede um a mais que o teto e
 * sabe, pela sobra, que houve corte.
 */
import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';

/** O que a consulta precisa da conexão da unidade de trabalho. */
export type Conexao = Pick<PoolClient, 'query'>;

/** O que a lista mostra (DOC-02 §6), e o identificador para abrir a ficha. */
export interface ClienteDaLista {
  readonly id: string;
  readonly nome: string;
  readonly leitura: string | null;
  readonly telefone: string | null;
  /** Veículos não arquivados. Inteiro (RG-002). */
  readonly veiculos: number;
  /** RN-02-013: é com este campo que a tela escreve "arquivado", em texto (RG-011). */
  readonly arquivado: boolean;
}

export interface FichaDoCliente extends ClienteDaLista {
  readonly observacao: string | null;
}

export interface OpcoesDaLista {
  /**
   * RN-02-013 [INVIOLÁVEL]: só `true` quando o serviço leu no banco que o autor é dono. Sem valor
   * padrão de propósito: quem chama decide, e escreve a decisão.
   */
  readonly incluirArquivados: boolean;
  /** Quantas linhas, no máximo (RN-02-012). */
  readonly limite: number;
}

/** Os campos que o usuário preenche, cada texto comparável com a sua forma normalizada. */
export interface DadosDoCliente {
  readonly nome: string;
  readonly nomeNormalizado: string;
  readonly leitura: string | null;
  readonly leituraNormalizada: string | null;
  readonly telefone: string | null;
  readonly telefoneNormalizado: string | null;
  readonly observacao: string | null;
}

/** Como a linha está gravada, para a edição comparar e a auditoria dizer o que mudou. */
export interface ClienteGravado {
  readonly nome: string;
  readonly leitura: string | null;
  readonly telefone: string | null;
  readonly observacao: string | null;
  readonly arquivado: boolean;
}

/** Termos JÁ normalizados. Ausente: não filtra por aquela forma. Vazio é recusado. */
export interface FiltroDeBusca {
  /** Forma normalizada de texto: procurada como trecho no nome e na leitura (RN-02-004). */
  readonly texto?: string;
  /** Forma normalizada de telefone: procurada como trecho no telefone (RN-02-006). */
  readonly telefone?: string;
}

/** Formas JÁ normalizadas do que está sendo digitado no cadastro (RN-02-011). */
export interface FormasDigitadas {
  readonly nome?: string;
  readonly leitura?: string;
  readonly telefone?: string;
}

/** RN-03-010: veículo arquivado sai da operação; não entra na contagem do cliente. */
const VEICULOS = `(select count(*)::int from oficina.veiculo v
                   where v.empresa_id = c.empresa_id and v.cliente_id = c.id and not v.arquivado)`;

const DA_LISTA = `c.id, c.nome, c.leitura, c.telefone, ${VEICULOS} as veiculos, c.arquivado`;
const DA_FICHA = `${DA_LISTA}, c.observacao`;

/**
 * RN-02-005: pela forma normalizada da leitura quando ela existe, e pela do nome quando não. A
 * leitura normalizada nunca é texto vazio — a restrição cliente_leitura_normalizada_preenchida
 * garante —, então `coalesce` basta e nunca se ordena por vazio. Ordenação binária, escrita aqui
 * além de estar na coluna: o resultado não depende da localidade do banco. O nome normalizado e o
 * identificador só desempatam, para a ordem ser a mesma a cada consulta.
 */
const ORDEM = `coalesce(c.leitura_normalizada, c.nome_normalizado) collate "C",
               c.nome_normalizado collate "C", c.id`;

/**
 * RN-02-004a: termo vazio nunca chega a uma consulta. "Contém vazio" é verdade para toda linha, e
 * "igual a vazio" casa todo telefone gravado só com separadores. Quem decide o que fazer com termo
 * vazio é o serviço (não filtra, não avisa); se um chegar aqui, é defeito de quem chamou, e a
 * resposta é falhar — nunca consultar com ele.
 */
function exigirTermo(termo: string | undefined, nome: string): termo is string {
  if (termo === undefined) return false;
  if (typeof termo !== 'string' || termo === '') {
    throw new Error(
      `Consulta de cliente com termo vazio em "${nome}": termo vazio é busca ausente`,
    );
  }
  return true;
}

/** O teto vai como parâmetro, e tem de ser inteiro positivo: `limit null` seria lista sem teto. */
function exigirLimite(limite: number): number {
  if (!Number.isInteger(limite) || limite <= 0) {
    throw new Error('Consulta de cliente sem teto de linhas: o limite é inteiro positivo');
  }
  return limite;
}

@Injectable()
export class ClienteRepositorio {
  async inserir(conexao: Conexao, empresaId: string, dados: DadosDoCliente): Promise<string> {
    const { rows } = await conexao.query<{ id: string }>(
      `insert into oficina.cliente
         (empresa_id, nome, nome_normalizado, leitura, leitura_normalizada,
          telefone, telefone_normalizado, observacao)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       returning id`,
      [empresaId, ...this.valores(dados)],
    );
    return rows[0]!.id;
  }

  /** A ficha, arquivada ou não: quem abre pelo identificador vê o estado. */
  async buscar(conexao: Conexao, empresaId: string, id: string): Promise<FichaDoCliente | null> {
    const { rows } = await conexao.query<FichaDoCliente>(
      `select ${DA_FICHA} from oficina.cliente c where c.empresa_id = $1 and c.id = $2`,
      [empresaId, id],
    );
    return rows[0] ?? null;
  }

  /**
   * A linha como está gravada, travada até o fim da transação: quem altera lê, compara e grava sem
   * que outra alteração entre no meio. `no key update`: não segura quem só referencia o cliente
   * por chave estrangeira — cadastrar veículo dele não espera.
   */
  async travar(conexao: Conexao, empresaId: string, id: string): Promise<ClienteGravado | null> {
    const { rows } = await conexao.query<ClienteGravado>(
      `select c.nome, c.leitura, c.telefone, c.observacao, c.arquivado
         from oficina.cliente c
        where c.empresa_id = $1 and c.id = $2
          for no key update`,
      [empresaId, id],
    );
    return rows[0] ?? null;
  }

  async atualizar(
    conexao: Conexao,
    empresaId: string,
    id: string,
    dados: DadosDoCliente,
  ): Promise<void> {
    await conexao.query(
      `update oficina.cliente
          set nome = $3, nome_normalizado = $4, leitura = $5, leitura_normalizada = $6,
              telefone = $7, telefone_normalizado = $8, observacao = $9
        where empresa_id = $1 and id = $2`,
      [empresaId, id, ...this.valores(dados)],
    );
  }

  async marcarArquivado(
    conexao: Conexao,
    empresaId: string,
    id: string,
    arquivado: boolean,
  ): Promise<void> {
    await conexao.query(
      `update oficina.cliente set arquivado = $3 where empresa_id = $1 and id = $2`,
      [empresaId, id, arquivado],
    );
  }

  /**
   * A lista do balcão, na ordem da RN-02-005 e com teto (RN-02-012). Só cliente não arquivado
   * (RN-02-008), a menos que `incluirArquivados` venha `true` — exatamente `true` (RN-02-013).
   *
   * O termo é procurado com `strpos`, e não com `LIKE`: `strpos` procura o texto como texto, e não
   * existe caractere que ele leia como curinga. `%`, `_` e `\` do que o usuário digitou são
   * caracteres comuns por construção — não há escape para esquecer.
   */
  async listar(
    conexao: Conexao,
    empresaId: string,
    filtro: FiltroDeBusca,
    opcoes: OpcoesDaLista,
  ): Promise<ClienteDaLista[]> {
    const parametros: unknown[] = [empresaId, exigirLimite(opcoes.limite)];
    const condicoes: string[] = [];
    // Qualquer coisa que não seja `true` mantém o filtro: valor torto não abre a porta.
    const soAtivos = opcoes.incluirArquivados === true ? '' : 'and not c.arquivado';
    if (exigirTermo(filtro.texto, 'texto')) {
      parametros.push(filtro.texto);
      const n = parametros.length;
      condicoes.push(`strpos(c.nome_normalizado, $${n}) > 0`);
      condicoes.push(`strpos(c.leitura_normalizada, $${n}) > 0`);
    }
    if (exigirTermo(filtro.telefone, 'telefone')) {
      parametros.push(filtro.telefone);
      condicoes.push(`strpos(c.telefone_normalizado, $${parametros.length}) > 0`);
    }
    const filtragem = condicoes.length === 0 ? '' : `and (${condicoes.join(' or ')})`;
    const { rows } = await conexao.query<ClienteDaLista>(
      `select ${DA_LISTA}
         from oficina.cliente c
        where c.empresa_id = $1 ${soAtivos} ${filtragem}
        order by ${ORDEM}
        limit $2`,
      parametros,
    );
    return rows;
  }

  /**
   * RN-02-011: clientes não arquivados cuja forma normalizada é IGUAL a uma das digitadas. Nome e
   * leitura são conferidos um contra o outro também: quem digita em kana o nome de quem está
   * gravado com kanji e leitura é a mesma pessoa. Telefone só casa telefone. Arquivado não entra,
   * para papel nenhum: não há opção que o inclua.
   *
   * Sem forma nenhuma, não consulta e não devolve ninguém (RN-02-004a).
   */
  async parecidos(
    conexao: Conexao,
    empresaId: string,
    digitado: FormasDigitadas,
    limite: number,
  ): Promise<ClienteDaLista[]> {
    const parametros: unknown[] = [empresaId, exigirLimite(limite)];
    const condicoes: string[] = [];
    for (const campo of ['nome', 'leitura'] as const) {
      const forma = digitado[campo];
      if (!exigirTermo(forma, campo)) continue;
      parametros.push(forma);
      const n = parametros.length;
      condicoes.push(`c.nome_normalizado = $${n}`, `c.leitura_normalizada = $${n}`);
    }
    if (exigirTermo(digitado.telefone, 'telefone')) {
      parametros.push(digitado.telefone);
      condicoes.push(`c.telefone_normalizado = $${parametros.length}`);
    }
    if (condicoes.length === 0) return [];
    const { rows } = await conexao.query<ClienteDaLista>(
      `select ${DA_LISTA}
         from oficina.cliente c
        where c.empresa_id = $1 and not c.arquivado and (${condicoes.join(' or ')})
        order by ${ORDEM}
        limit $2`,
      parametros,
    );
    return rows;
  }

  private valores(dados: DadosDoCliente): unknown[] {
    return [
      dados.nome,
      dados.nomeNormalizado,
      dados.leitura,
      dados.leituraNormalizada,
      dados.telefone,
      dados.telefoneNormalizado,
      dados.observacao,
    ];
  }
}
