/**
 * Unidade de trabalho: toda leitura e escrita de dado de oficina passa por aqui.
 *
 * No código o inquilino se chama `empresa`, como no chassi de origem, e representa a oficina.
 *
 * RG-001 [INVIOLÁVEL]: o contexto de empresa é definido com set_config(..., true) dentro de uma
 * transação explícita. Ele vale só até o COMMIT ou o ROLLBACK e não vaza para a próxima
 * requisição do pool. Fora daqui não há contexto, e a política RLS das tabelas de oficina faz a
 * consulta sem contexto falhar em vez de devolver vazio.
 *
 * A auditoria é gravada na mesma transação da mudança: ou ficam as duas, ou nenhuma.
 */
import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { correlacaoAtual } from '../comum/correlacao';
import { ehRequisito } from '../comum/erro';
import { POOL_BANCO } from '../infra/infra.module';

export type Autor =
  | { readonly tipo: 'USUARIO'; readonly usuarioId: string }
  | { readonly tipo: 'SISTEMA'; readonly nome: string };

export const ORIGENS = ['TELA', 'APLICATIVO', 'INTEGRACAO', 'TAREFA'] as const;
export type Origem = (typeof ORIGENS)[number];

export interface ContextoDeEmpresa {
  readonly empresaId: string;
  readonly autor: Autor;
  readonly origem: Origem;
}

export interface RegistroDeAuditoria {
  /** Tabela alterada, no formato schema.tabela. */
  readonly entidade: string;
  readonly entidadeId: string;
  readonly acao: string;
  /** ID do requisito que autoriza a escrita. */
  readonly requisito: string;
  readonly antes?: unknown;
  readonly depois?: unknown;
  readonly justificativa?: string;
}

/**
 * Variável de sessão que carrega a oficina da transação. As políticas RLS a leem com
 * current_setting('app.empresa_id')::uuid: sem o segundo argumento E com o cast.
 *
 * "Variável ausente é erro" só vale em conexão que nunca recebeu contexto. Em conexão
 * reaproveitada do pool a variável volta como texto vazio, sem erro, e quem faz a consulta falhar
 * é o cast. Os dois são necessários; a tabela medida está em
 * docs/05-arquitetura/seguranca-e-multiempresa.md, "De onde vem, de fato, a garantia da RG-001".
 */
export const VARIAVEL_DE_EMPRESA = 'app.empresa_id';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ContextoInvalido extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ContextoInvalido';
  }
}

function exigirUuid(valor: unknown, nome: string): void {
  if (typeof valor !== 'string' || !UUID.test(valor)) {
    throw new ContextoInvalido(`${nome} não é um identificador válido`);
  }
}

/** RG-001: sem oficina e sem autor válidos, nada chega ao banco. */
function exigirContexto(contexto: ContextoDeEmpresa): void {
  if (typeof contexto !== 'object' || contexto === null) {
    throw new ContextoInvalido('Contexto de empresa ausente');
  }
  exigirUuid(contexto.empresaId, 'empresaId');
  const autor = contexto.autor;
  if (typeof autor !== 'object' || autor === null) {
    throw new ContextoInvalido('Autor ausente');
  }
  if (autor.tipo === 'USUARIO') exigirUuid(autor.usuarioId, 'usuarioId');
  else if (autor.tipo !== 'SISTEMA' || typeof autor.nome !== 'string' || autor.nome.trim() === '') {
    throw new ContextoInvalido('Autor de sistema precisa de nome');
  }
  if (!ORIGENS.includes(contexto.origem)) {
    throw new ContextoInvalido('Origem desconhecida');
  }
}

/** A transação em curso, com o contexto de uma empresa. */
export class Transacao {
  constructor(
    private readonly cliente: PoolClient,
    readonly contexto: ContextoDeEmpresa,
  ) {}

  get empresaId(): string {
    return this.contexto.empresaId;
  }

  /** Identificador do usuário autor, ou null quando o autor é o sistema. */
  get autorId(): string | null {
    return this.contexto.autor.tipo === 'USUARIO' ? this.contexto.autor.usuarioId : null;
  }

  async auditar(registro: RegistroDeAuditoria): Promise<void> {
    // O mesmo formato de ErroDeNegocio e da restrição auditoria_requisito_check (migração 0004):
    // conferido aqui para a recusa ser limpa, e não erro cru do PostgreSQL.
    if (!ehRequisito(registro.requisito)) {
      throw new ContextoInvalido(`Requisito fora do padrão de ID do DOC-00: ${registro.requisito}`);
    }
    if (registro.antes === undefined && registro.depois === undefined) {
      throw new ContextoInvalido('Auditoria exige o estado de antes, o de depois ou os dois');
    }
    const autor = this.contexto.autor;
    await this.cliente.query(
      `insert into plataforma.auditoria
         (empresa_id, autor_id, autor_sistema, origem, requisito, entidade, entidade_id, acao,
          antes, depois, justificativa, correlacao)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        this.empresaId,
        autor.tipo === 'USUARIO' ? autor.usuarioId : null,
        autor.tipo === 'SISTEMA' ? autor.nome : null,
        this.contexto.origem,
        registro.requisito,
        registro.entidade,
        registro.entidadeId,
        registro.acao,
        registro.antes === undefined ? null : JSON.stringify(registro.antes),
        registro.depois === undefined ? null : JSON.stringify(registro.depois),
        registro.justificativa ?? null,
        correlacaoAtual() ?? `interna-${randomUUID()}`,
      ],
    );
  }
}

@Injectable()
export class UnidadeDeTrabalho {
  constructor(@Inject(POOL_BANCO) private readonly pool: Pool) {}

  /**
   * Executa o trabalho em uma transação com o contexto da empresa. Confirma se o trabalho
   * termina; desfaz tudo, inclusive a auditoria, se ele falha.
   *
   * O cliente só vale dentro do trabalho: guardá-lo para usar depois é consultar sem contexto.
   */
  async emTransacao<T>(
    contexto: ContextoDeEmpresa,
    trabalho: (cliente: PoolClient, transacao: Transacao) => Promise<T>,
  ): Promise<T> {
    exigirContexto(contexto);
    const cliente = await this.pool.connect();
    let falhaNaConexao: Error | undefined;
    // Conexão emprestada que cai entre duas consultas emite 'error' no cliente. Sem ouvinte, o
    // evento vira exceção não capturada e derruba o processo; com ele, a conexão é descartada.
    const aoPerderAConexao = (erro: Error): void => {
      falhaNaConexao = erro;
    };
    cliente.on('error', aoPerderAConexao);
    try {
      await cliente.query('begin');
      // O terceiro argumento (true) prende o valor à transação. Com false ele ficaria na sessão
      // e a requisição seguinte do pool herdaria a oficina desta.
      await cliente.query(`select set_config('${VARIAVEL_DE_EMPRESA}', $1, true)`, [
        contexto.empresaId,
      ]);
      const resultado = await trabalho(cliente, new Transacao(cliente, contexto));
      await cliente.query('commit');
      return resultado;
    } catch (erro) {
      try {
        await cliente.query('rollback');
      } catch (erroNoRollback) {
        // Conexão em estado desconhecido: é descartada, não volta ao pool.
        falhaNaConexao = erroNoRollback as Error;
      }
      throw erro;
    } finally {
      cliente.removeListener('error', aoPerderAConexao);
      cliente.release(falhaNaConexao);
    }
  }
}
