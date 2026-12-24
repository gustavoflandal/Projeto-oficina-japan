/**
 * Consultas do cadastro de veículo (DOC-03). Só SQL: quem valida e normaliza é o serviço. O mesmo
 * desenho de cliente.repositorio.ts.
 *
 * RN-03-001 e proibição 13 do DOC-00 §7 [INVIOLÁVEL]: toda consulta vai como TEXTO, sem nome de
 * instrução preparada, pela conexão da unidade de trabalho. Sem contexto de oficina a consulta
 * falha. A oficina vai também como parâmetro, para servir aos índices.
 *
 * RN-03-003 [INVIOLÁVEL]: não há conferência de "essa placa já existe?" antes de gravar, de
 * propósito. Quem recusa a repetida é o índice único sobre `placa_normalizada`, que vale também
 * para duas gravações ao mesmo tempo. `donoDaPlaca` só serve para DESCREVER a recusa depois dela.
 *
 * RN-03-010 [INVIOLÁVEL]: não há instrução de remover linha, e o papel do banco não tem o
 * privilégio. A única consulta que devolve vários veículos, `listar`, filtra `not v.arquivado`,
 * salvo quando o dono pede (ADR-0028); o arquivado vem marcado.
 *
 * Cliente arquivado visto pelo veículo (ADR-0027, sobre a RN-02-013 [INVIOLÁVEL] e a RN-02-014):
 * - NA LISTA, quem não é dono não recebe o nome nem o identificador dele: só a marca de
 *   arquivado. A máscara é da consulta, e o dado não sai do banco para a resposta.
 *   `[PREMISSA: o ADR-0027 fala do nome; tirar também o identificador é estender para negar]`
 * - NA BUSCA, o nome dele só casa para o dono que pede. Placa, marca e modelo acham o carro para
 *   os dois.
 * - NA FICHA do veículo, pelo identificador, o nome vem marcado para os dois papéis (RN-02-014).
 *
 * Marca, modelo e motorização (DOC-10 §3.4, migração 0009): o veículo guarda `modelo_id` e
 * `motorizacao_id`, e a marca é lida pelo modelo. Toda junção leva `empresa_id` (RN-10-004). A
 * resposta leva os NOMES como estão gravados no catálogo da oficina, arquivados ou não, e nenhum
 * identificador de marca, de modelo ou de motorização (RG-010).
 */
import { Injectable } from '@nestjs/common';
import type { Conexao } from './cliente.repositorio';

/** O índice que garante a RN-03-003 (migração 0004). */
export const INDICE_DA_PLACA = 'veiculo_placa_unica_por_oficina';

export interface ClienteDoVeiculo {
  readonly id: string;
  readonly nome: string;
  /** Com este campo a tela escreve "arquivado", em texto (RG-011, RN-02-014). */
  readonly arquivado: boolean;
}

/** ADR-0027: o que a lista leva no lugar do cliente arquivado, para quem não é dono. */
export interface ClienteOculto {
  readonly id: null;
  readonly nome: null;
  readonly arquivado: true;
}

/** O que a lista mostra (DOC-03 §6), e o identificador para abrir a ficha. */
export interface VeiculoDaLista {
  readonly id: string;
  /** Como foi digitada (RN-03-004). */
  readonly placa: string;
  /** O nome da marca como está gravado no catálogo da oficina (RN-10-009). */
  readonly marca: string;
  /** Só o modelo, como está gravado: "Corolla", não "Toyota Corolla". */
  readonly modelo: string;
  readonly cliente: ClienteDoVeiculo | ClienteOculto;
  /** `AAAA-MM-DD` (RG-004), ou nulo. */
  readonly vencimentoShaken: string | null;
  /** RN-03-008: anterior a hoje em JST. */
  readonly vencido: boolean;
  /** Com este campo a tela escreve "arquivado" na linha, em texto (RG-011, ADR-0028). */
  readonly arquivado: boolean;
}

export interface FichaDoVeiculo extends VeiculoDaLista {
  readonly cliente: ClienteDoVeiculo;
  /** Como está gravada no catálogo, ou nulo: motorização é opcional (RN-10-014). */
  readonly motorizacao: string | null;
  readonly ano: number | null;
  readonly quilometragem: number | null;
  readonly observacao: string | null;
}

/**
 * Os campos que o usuário preenche, com a forma normalizada da placa. `modeloId` e `motorizacaoId`
 * são identificadores de linha do catálogo DESTA oficina, resolvidos pelo serviço na mesma
 * transação (RN-10-003); a motorização, quando há, é do modelo apontado.
 */
export interface DadosDoVeiculo {
  readonly clienteId: string;
  readonly placa: string;
  readonly placaNormalizada: string;
  readonly modeloId: string;
  readonly motorizacaoId: string | null;
  readonly ano: number | null;
  readonly quilometragem: number | null;
  readonly vencimentoShaken: string | null;
  readonly observacao: string | null;
}

/** Como a linha está gravada, para a edição comparar. */
export interface VeiculoGravado {
  readonly clienteId: string;
  readonly placa: string;
  readonly modeloId: string;
  readonly motorizacaoId: string | null;
  readonly ano: number | null;
  readonly quilometragem: number | null;
  readonly vencimentoShaken: string | null;
  readonly observacao: string | null;
  readonly arquivado: boolean;
}

/** Termos JÁ normalizados. Ausente: não filtra por aquela forma. Vazio é recusado. */
export interface FiltroDeVeiculo {
  /** `normalizarPlaca`: na placa hiragana e katakana são diferentes. */
  readonly placa?: string;
  /** `normalizarTexto`: procurada na marca seguida do modelo, e no nome do cliente. */
  readonly texto?: string;
  /** Só os veículos deste cliente (DOC-02 §6). Identificador já conferido. */
  readonly clienteId?: string;
}

export interface OpcoesDaListaDeVeiculos {
  readonly hoje: string;
  readonly limite: number;
  /**
   * RN-02-013 [INVIOLÁVEL]: se o termo pode casar o nome de cliente arquivado. Só `true` quando o
   * serviço leu no banco que o autor é dono. Sem valor padrão de propósito.
   */
  readonly incluirClientesArquivados: boolean;
  /**
   * ADR-0027: se a resposta leva nome e identificador de cliente arquivado. Só `true` para dono,
   * lido no banco. Sem valor padrão de propósito.
   */
  readonly mostrarClienteArquivado: boolean;
  /**
   * ADR-0028: se a lista traz veículo arquivado. Só `true` para o dono que pede, com o papel lido
   * no banco. Sem valor padrão de propósito.
   */
  readonly incluirArquivados: boolean;
}

/** A data vai como texto para não virar `Date`, que carrega hora e fuso. */
const VENCIMENTO = `to_char(v.vencimento_shaken, 'YYYY-MM-DD')`;

/** O cliente inteiro, como a ficha o leva. */
const CLIENTE = `json_build_object('id', c.id, 'nome', c.nome, 'arquivado', c.arquivado)`;

/** ADR-0027. `mostrar` é o número do parâmetro booleano; o que não for verdadeiro esconde. */
const clienteNaLista = (mostrar: number): string => `case
    when c.arquivado and $${mostrar}::boolean is not true
      then json_build_object('id', null, 'nome', null, 'arquivado', true)
    else ${CLIENTE}
  end`;

/**
 * `hoje` é o número do parâmetro com a data de hoje em JST. `cliente` não tem valor padrão: cada
 * consulta diz se leva o cliente inteiro ou a forma da lista.
 */
const colunas = (hoje: number, cliente: string): string => `v.id, v.placa,
  ma.nome as marca, mo.nome as modelo,
  ${cliente} as cliente,
  ${VENCIMENTO} as "vencimentoShaken",
  coalesce(v.vencimento_shaken < $${hoje}::date, false) as vencido,
  v.arquivado`;

/** A marca vem pelo modelo. Toda junção leva a oficina (RN-10-004). */
const DE = `oficina.veiculo v
  join oficina.cliente c on c.empresa_id = v.empresa_id and c.id = v.cliente_id
  join oficina.modelo mo on mo.empresa_id = v.empresa_id and mo.id = v.modelo_id
  join oficina.marca ma on ma.empresa_id = mo.empresa_id and ma.id = mo.marca_id`;

/** A motorização é opcional: junção externa, pela oficina, pelo modelo e pelo identificador. */
const MOTORIZACAO = `left join oficina.motorizacao mt
    on mt.empresa_id = v.empresa_id and mt.modelo_id = v.modelo_id and mt.id = v.motorizacao_id`;

/** Termo vazio "está contido" em toda linha: se chegar aqui, é defeito de quem chamou. */
function exigirTermo(termo: string | undefined): termo is string {
  if (termo === '') throw new Error('Consulta de veículo com termo vazio: é busca ausente');
  return termo !== undefined;
}

@Injectable()
export class VeiculoRepositorio {
  async inserir(conexao: Conexao, empresaId: string, dados: DadosDoVeiculo): Promise<string> {
    const { rows } = await conexao.query<{ id: string }>(
      `insert into oficina.veiculo
         (empresa_id, cliente_id, placa, placa_normalizada, modelo_id, motorizacao_id, ano,
          quilometragem, vencimento_shaken, observacao)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       returning id`,
      [empresaId, ...this.valores(dados)],
    );
    return rows[0]!.id;
  }

  /**
   * `modelo_id` e `motorizacao_id` são gravados JUNTOS, na mesma instrução: a chave do veículo para
   * a motorização carrega o modelo, e trocar um deixando o outro é recusado pelo banco (`23503`).
   */
  async atualizar(
    conexao: Conexao,
    empresaId: string,
    id: string,
    dados: DadosDoVeiculo,
  ): Promise<void> {
    await conexao.query(
      `update oficina.veiculo
          set cliente_id = $3, placa = $4, placa_normalizada = $5, modelo_id = $6,
              motorizacao_id = $7, ano = $8, quilometragem = $9, vencimento_shaken = $10,
              observacao = $11
        where empresa_id = $1 and id = $2`,
      [empresaId, id, ...this.valores(dados)],
    );
  }

  /** A ficha, arquivada ou não: quem abre pelo identificador vê o estado. */
  async buscar(
    conexao: Conexao,
    empresaId: string,
    id: string,
    hoje: string,
  ): Promise<FichaDoVeiculo | null> {
    const { rows } = await conexao.query<FichaDoVeiculo>(
      `select ${colunas(3, CLIENTE)}, mt.nome as motorizacao, v.ano, v.quilometragem,
              v.observacao
         from ${DE}
         ${MOTORIZACAO}
        where v.empresa_id = $1 and v.id = $2`,
      [empresaId, id, hoje],
    );
    return rows[0] ?? null;
  }

  /** A linha como está, travada até o fim da transação. */
  async travar(conexao: Conexao, empresaId: string, id: string): Promise<VeiculoGravado | null> {
    const { rows } = await conexao.query<VeiculoGravado>(
      `select v.cliente_id as "clienteId", v.placa, v.modelo_id as "modeloId",
              v.motorizacao_id as "motorizacaoId", v.ano, v.quilometragem,
              ${VENCIMENTO} as "vencimentoShaken", v.observacao, v.arquivado
         from oficina.veiculo v
        where v.empresa_id = $1 and v.id = $2
          for no key update`,
      [empresaId, id],
    );
    return rows[0] ?? null;
  }

  async marcarArquivado(
    conexao: Conexao,
    empresaId: string,
    id: string,
    arquivado: boolean,
  ): Promise<void> {
    await conexao.query(
      `update oficina.veiculo set arquivado = $3 where empresa_id = $1 and id = $2`,
      [empresaId, id, arquivado],
    );
  }

  /** O veículo que ocupa a placa, arquivado ou não. */
  async donoDaPlaca(
    conexao: Conexao,
    empresaId: string,
    placaNormalizada: string,
  ): Promise<{ readonly id: string; readonly arquivado: boolean } | null> {
    const { rows } = await conexao.query<{ id: string; arquivado: boolean }>(
      `select v.id, v.arquivado from oficina.veiculo v
        where v.empresa_id = $1 and v.placa_normalizada = $2`,
      [empresaId, placaNormalizada],
    );
    return rows[0] ?? null;
  }

  /**
   * A lista do balcão, com teto. Arquivado só entra quando o dono pede (RN-03-010, ADR-0028). O termo é procurado com
   * `strpos`: não há curinga para escapar.
   */
  async listar(
    conexao: Conexao,
    empresaId: string,
    filtro: FiltroDeVeiculo,
    opcoes: OpcoesDaListaDeVeiculos,
  ): Promise<VeiculoDaLista[]> {
    if (!Number.isInteger(opcoes.limite) || opcoes.limite <= 0) {
      throw new Error('Consulta de veículo sem teto de linhas: o limite é inteiro positivo');
    }
    // Qualquer coisa que não seja `true` esconde: valor torto não abre a porta.
    const mostrar = opcoes.mostrarClienteArquivado === true;
    const parametros: unknown[] = [empresaId, opcoes.limite, opcoes.hoje, mostrar];
    const condicoes: string[] = [];
    if (exigirTermo(filtro.placa)) {
      parametros.push(filtro.placa);
      condicoes.push(`strpos(v.placa_normalizada, $${parametros.length}) > 0`);
    }
    if (exigirTermo(filtro.texto)) {
      parametros.push(filtro.texto);
      const n = parametros.length;
      // RN-10-036: o termo é comparado, por trecho, com a forma normalizada da marca seguida da do
      // modelo. "TOYOTACOROLLA" contém "toyota corolla", "corolla", "toyota" e "yotacor"
      // normalizados, e não contém "corolla toyota".
      condicoes.push(`strpos(ma.nome_normalizado || mo.nome_normalizado, $${n}) > 0`);
      // RN-02-013. Qualquer coisa que não seja `true` mantém o filtro. Placa, marca e modelo
      // continuam achando o carro de cliente arquivado: ali quem se procurou foi o carro
      // (RN-02-014).
      const soAtivos = opcoes.incluirClientesArquivados === true ? '' : 'and not c.arquivado';
      condicoes.push(`(strpos(c.nome_normalizado, $${n}) > 0 ${soAtivos})`);
    }
    let filtragem = condicoes.length === 0 ? '' : `and (${condicoes.join(' or ')})`;
    // Pelo identificador, o cliente arquivado também responde (RN-02-014).
    // `[PREMISSA: a lista dos veículos de um cliente é parte de chegar à ficha dele]`
    if (filtro.clienteId !== undefined) {
      parametros.push(filtro.clienteId);
      filtragem += ` and v.cliente_id = $${parametros.length}`;
    }
    // Qualquer coisa que não seja `true` mantém o filtro.
    const semArquivado = opcoes.incluirArquivados === true ? '' : 'and not v.arquivado';
    const { rows } = await conexao.query<VeiculoDaLista>(
      `select ${colunas(3, clienteNaLista(4))}
         from ${DE}
        where v.empresa_id = $1 ${semArquivado} ${filtragem}
        order by v.placa_normalizada collate "C", v.id
        limit $2`,
      parametros,
    );
    return rows;
  }

  private valores(dados: DadosDoVeiculo): unknown[] {
    return [
      dados.clienteId,
      dados.placa,
      dados.placaNormalizada,
      dados.modeloId,
      dados.motorizacaoId,
      dados.ano,
      dados.quilometragem,
      dados.vencimentoShaken,
      dados.observacao,
    ];
  }
}
