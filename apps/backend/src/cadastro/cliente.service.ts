/**
 * Regras do cadastro de cliente (DOC-02). Valida, normaliza e grava, sempre dentro da unidade de
 * trabalho, com o contexto de oficina que veio da sessão (RN-02-001 [INVIOLÁVEL]).
 *
 * A forma normalizada de nome, leitura e telefone é calculada AQUI, por comum/forma-normalizada, e
 * gravada junto do texto: o banco não a refaz (migração 0004). Texto e forma são sempre gravados
 * juntos, na mesma instrução.
 *
 * RN-02-007 [INVIOLÁVEL]: não existe operação de remover cliente. Tirar da operação é arquivar.
 * RN-02-009 [INVIOLÁVEL]: quem cobra que só o dono arquive é a guarda, pela declaração da rota
 * (ADR-0020). `arquivar` e `desarquivar` não conferem o papel de quem chama; rota nova que os use
 * declara o papel.
 *
 * RN-02-013 [INVIOLÁVEL]: cliente arquivado só chega a quem é dono. Aqui a rota não basta — lista,
 * ficha e edição são as mesmas rotas para os dois papéis —, então o papel do autor é lido NO BANCO,
 * na mesma transação da consulta (`autorEhDono`), como a guarda faz e nunca do token. Para quem não
 * é dono, cliente arquivado não existe: a lista não o traz nem pedindo, e ficha e edição respondem
 * o mesmo "não encontrado" de identificador que não existe.
 *
 * LACUNA-001: a auditoria é só de inclusão, e dado pessoal gravado nela não sai mais. Por isso a
 * auditoria daqui diz QUE campos mudaram, nunca o conteúdo: sem nome, leitura, telefone nem
 * observação. `[PREMISSA: auditoria sem dado pessoal até a LACUNA-001 fechar]`
 */
import { BadRequestException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ContextoDeEmpresa, UnidadeDeTrabalho } from '../banco/unidade-de-trabalho';
import { ErroDeNegocio } from '../comum/erro';
import { normalizarTelefone, normalizarTexto, pareceLeitura } from '../comum/forma-normalizada';
import { ehPapel, papelSatisfaz } from '../seguranca/declaracoes';
import {
  ClienteDaLista,
  ClienteGravado,
  ClienteRepositorio,
  Conexao,
  DadosDoCliente,
  FichaDoCliente,
  FiltroDeBusca,
  FormasDigitadas,
} from './cliente.repositorio';

/** O que vem da tela. Ausente: não informado. Nulo ou só espaço: sem valor. */
export interface EntradaDeCliente {
  readonly nome?: string;
  readonly leitura?: string | null;
  readonly telefone?: string | null;
  readonly observacao?: string | null;
}

/** O que está sendo digitado no cadastro, para o aviso de duplicata (RN-02-011). */
export interface Digitado {
  readonly nome?: string;
  readonly leitura?: string;
  readonly telefone?: string;
}

/** A lista e o aviso de duplicata, com a notícia de corte (RN-02-012). */
export interface ListaDeClientes {
  readonly clientes: ClienteDaLista[];
  /** Havia mais do que o teto: a tela diz isso em texto e manda procurar. */
  readonly cortada: boolean;
}

/** RN-02-012: a lista devolve no máximo este tanto. */
export const LIMITE_DA_LISTA = 200;

const ENTIDADE = 'oficina.cliente';

/** Consulta um a mais que o teto: a sobra é a notícia de que houve corte. */
function comTeto(linhas: ClienteDaLista[]): ListaDeClientes {
  return { clientes: linhas.slice(0, LIMITE_DA_LISTA), cortada: linhas.length > LIMITE_DA_LISTA };
}

/**
 * Teto de cada campo, em caracteres. `[PREMISSA: os números não estão no DOC-02]`. O teto em si
 * não é opcional: nome, leitura e telefone normalizados são chave de índice, e o PostgreSQL recusa
 * chave acima de um terço de página — sem teto, texto grande demais sairia como erro cru do banco.
 */
export const LIMITES = { nome: 200, leitura: 200, telefone: 50, observacao: 2000 } as const;

/**
 * A forma normalizada pode ser MAIOR que o digitado: o NFKC expande (`㈱` vira `(株)`; U+FDFA vira
 * 18 caracteres). É ela que vai para o índice, então o teto vale para ela também, com esta folga
 * sobre o do campo. 400 unidades UTF-16 são no máximo 1 200 bytes, abaixo do teto do índice.
 */
const FOLGA_DA_FORMA_NORMALIZADA = 2;

/** Byte nulo o PostgreSQL recusa em texto; os demais não são nome, telefone nem termo de busca. */
const CONTROLE = /[\u0000-\u001f\u007f]/;
/** A observação é texto livre de várias linhas: quebra de linha e tabulação ficam. */
const CONTROLE_FORA_QUEBRA_DE_LINHA = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Campo = keyof typeof LIMITES;

/**
 * Tira os espaços das pontas, inclusive o de largura total. Vazio depois disso é "sem valor".
 * `[PREMISSA: as pontas saem de todos os campos; o meio fica como foi digitado (DOC-02 §3)]`
 */
function limpar(valor: string | null | undefined): string | null | undefined {
  if (valor === undefined || valor === null) return valor;
  const semPontas = valor.trim();
  return semPontas === '' ? null : semPontas;
}

/** Fora do formato: dado inválido, sem regra de negócio envolvida. A resposta não repete o valor. */
function exigirFormato(campo: Campo, valor: string, forma?: string): void {
  const controle = campo === 'observacao' ? CONTROLE_FORA_QUEBRA_DE_LINHA : CONTROLE;
  if (valor.length > LIMITES[campo] || controle.test(valor)) throw new BadRequestException();
  if (forma !== undefined && forma.length > LIMITES[campo] * FOLGA_DA_FORMA_NORMALIZADA) {
    throw new BadRequestException();
  }
}

/** RN-02-002. */
function validarNome(nome: string | null | undefined): { nome: string; normalizado: string } {
  if (nome === undefined || nome === null) {
    throw new ErroDeNegocio('CLI_NOME_OBRIGATORIO', 'RN-02-002', { campo: 'nome' });
  }
  const normalizado = normalizarTexto(nome);
  exigirFormato('nome', nome, normalizado);
  // Só separadores: não nomeia ninguém e não tem por onde ser ordenado (RN-02-005).
  if (normalizado === '') {
    throw new ErroDeNegocio('CLI_NOME_SO_SEPARADOR', 'RN-02-002', { campo: 'nome' });
  }
  return { nome, normalizado };
}

/** RN-02-003. Quem decide se é leitura é `pareceLeitura`; aqui só se escolhe o código da recusa. */
function validarLeitura(leitura: string | null): { leitura: string; normalizada: string } | null {
  if (leitura === null) return null;
  const normalizada = normalizarTexto(leitura);
  exigirFormato('leitura', leitura, normalizada);
  if (!pareceLeitura(leitura)) {
    const codigo = normalizada === '' ? 'CLI_LEITURA_SO_SEPARADOR' : 'CLI_LEITURA_SO_KANA';
    throw new ErroDeNegocio(codigo, 'RN-02-003', { campo: 'leitura' });
  }
  return { leitura, normalizada };
}

/**
 * DOC-02 §3: guardado como digitado. A forma normalizada é só para comparar. RN-02-006: telefone
 * cuja forma normalizada fica vazia — só separadores, só parênteses — não disca e não se procura.
 */
function validarTelefone(
  telefone: string | null,
): { telefone: string; normalizado: string } | null {
  if (telefone === null) return null;
  const normalizado = normalizarTelefone(telefone);
  exigirFormato('telefone', telefone, normalizado);
  if (normalizado === '') {
    throw new ErroDeNegocio('CLI_TELEFONE_SO_SEPARADOR', 'RN-02-006', { campo: 'telefone' });
  }
  return { telefone, normalizado };
}

function validarObservacao(observacao: string | null): string | null {
  if (observacao !== null) exigirFormato('observacao', observacao);
  return observacao;
}

function montarDados(campos: {
  nome: string | null | undefined;
  leitura: string | null;
  telefone: string | null;
  observacao: string | null;
}): DadosDoCliente {
  const nome = validarNome(campos.nome);
  const leitura = validarLeitura(campos.leitura);
  const telefone = validarTelefone(campos.telefone);
  return {
    nome: nome.nome,
    nomeNormalizado: nome.normalizado,
    leitura: leitura?.leitura ?? null,
    leituraNormalizada: leitura?.normalizada ?? null,
    telefone: telefone?.telefone ?? null,
    telefoneNormalizado: telefone?.normalizado ?? null,
    observacao: validarObservacao(campos.observacao),
  };
}

/**
 * RN-02-004a: a forma normalizada de um termo, ou `undefined` quando ela fica vazia — vazio, só
 * espaço, só separadores. `undefined` é "busca ausente": o repositório não filtra por ela, e o
 * aviso de duplicata não a procura. Termo vazio nunca segue adiante.
 */
function formaDoTermo(
  termo: string | undefined,
  normalizar: (texto: string) => string,
): string | undefined {
  if (termo === undefined) return undefined;
  const forma = normalizar(termo);
  // O espaço já saiu na normalização: o que sobra de controle não é termo de busca.
  if (CONTROLE.test(forma)) throw new BadRequestException();
  return forma === '' ? undefined : forma;
}

const naoEncontrado = (): ErroDeNegocio =>
  new ErroDeNegocio('CLI_NAO_ENCONTRADO', 'RN-02-001', { status: HttpStatus.NOT_FOUND });

/** Identificador que não é UUID não é de cliente nenhum: a resposta é a mesma, sem ir ao banco. */
function exigirId(id: unknown): asserts id is string {
  if (typeof id !== 'string' || !UUID.test(id)) throw naoEncontrado();
}

const CAMPOS_EDITAVEIS = ['nome', 'leitura', 'telefone', 'observacao'] as const;

@Injectable()
export class ClienteService {
  constructor(
    @Inject(UnidadeDeTrabalho) private readonly unidade: UnidadeDeTrabalho,
    @Inject(ClienteRepositorio) private readonly repositorio: ClienteRepositorio,
  ) {}

  /** RN-02-010: dono e mecânico cadastram. */
  criar(contexto: ContextoDeEmpresa, entrada: EntradaDeCliente): Promise<FichaDoCliente> {
    const dados = montarDados({
      nome: limpar(entrada.nome),
      leitura: limpar(entrada.leitura) ?? null,
      telefone: limpar(entrada.telefone) ?? null,
      observacao: limpar(entrada.observacao) ?? null,
    });
    return this.unidade.emTransacao(contexto, async (conexao, transacao) => {
      const id = await this.repositorio.inserir(conexao, transacao.empresaId, dados);
      await transacao.auditar({
        entidade: ENTIDADE,
        entidadeId: id,
        acao: 'CRIAR',
        requisito: 'RN-02-010',
        depois: { arquivado: false },
      });
      return this.ficha(conexao, transacao.empresaId, id);
    });
  }

  /**
   * RN-02-010: dono e mecânico editam. Campo ausente fica como está; nulo ou só espaço limpa o
   * campo, menos o nome, que é obrigatório. O resultado inteiro passa pelas regras do cadastro.
   */
  editar(
    contexto: ContextoDeEmpresa,
    id: string,
    entrada: EntradaDeCliente,
  ): Promise<FichaDoCliente> {
    exigirId(id);
    return this.unidade.emTransacao(contexto, async (conexao, transacao) => {
      const gravado = await this.repositorio.travar(conexao, transacao.empresaId, id);
      if (gravado === null) throw naoEncontrado();
      // RN-02-013: antes de validar o corpo, para a resposta não depender do que foi mandado.
      if (gravado.arquivado && !(await this.autorEhDono(conexao, transacao.autorId))) {
        throw naoEncontrado();
      }
      const pedido = {
        nome: limpar(entrada.nome),
        leitura: limpar(entrada.leitura),
        telefone: limpar(entrada.telefone),
        observacao: limpar(entrada.observacao),
      };
      const novo = {
        // Nome informado e vazio continua vazio, para a regra recusar; só o ausente herda.
        nome: entrada.nome === undefined ? gravado.nome : pedido.nome,
        leitura: pedido.leitura === undefined ? gravado.leitura : pedido.leitura,
        telefone: pedido.telefone === undefined ? gravado.telefone : pedido.telefone,
        observacao: pedido.observacao === undefined ? gravado.observacao : pedido.observacao,
      };
      const dados = montarDados(novo);
      const alterados = CAMPOS_EDITAVEIS.filter((campo) => dados[campo] !== gravado[campo]);
      if (alterados.length > 0) {
        await this.repositorio.atualizar(conexao, transacao.empresaId, id, dados);
        await transacao.auditar({
          entidade: ENTIDADE,
          entidadeId: id,
          acao: 'EDITAR',
          requisito: 'RN-02-010',
          // Quais campos, nunca o conteúdo (LACUNA-001).
          depois: { campos: alterados },
        });
      }
      return this.ficha(conexao, transacao.empresaId, id);
    });
  }

  /**
   * A ficha pelo identificador. Cliente de outra oficina não é achado; cliente arquivado só é
   * achado pelo dono (RN-02-013).
   */
  abrir(contexto: ContextoDeEmpresa, id: string): Promise<FichaDoCliente> {
    exigirId(id);
    return this.unidade.emTransacao(contexto, async (conexao, transacao) => {
      const ficha = await this.ficha(conexao, transacao.empresaId, id);
      if (ficha.arquivado && !(await this.autorEhDono(conexao, transacao.autorId))) {
        throw naoEncontrado();
      }
      return ficha;
    });
  }

  /**
   * A lista do balcão. Com `busca`, só quem tem o termo no nome, na leitura (RN-02-004) ou no
   * telefone (RN-02-006), pela forma normalizada. Termo cuja forma fica vazia é busca ausente
   * (RN-02-004a), e isso é decidido forma a forma: `()` é texto e não é telefone, então procura só
   * no nome e na leitura.
   *
   * RN-02-012: no máximo `LIMITE_DA_LISTA`, com a notícia de corte.
   *
   * RN-02-013 [INVIOLÁVEL]: `pedeArquivados` é só o pedido. Quem decide é o papel do autor, lido no
   * banco nesta transação: pedido de quem não é dono vale o mesmo que não pedir.
   */
  listar(
    contexto: ContextoDeEmpresa,
    busca?: string,
    pedeArquivados = false,
  ): Promise<ListaDeClientes> {
    const filtro: FiltroDeBusca = {
      texto: formaDoTermo(busca, normalizarTexto),
      telefone: formaDoTermo(busca, normalizarTelefone),
    };
    return this.unidade.emTransacao(contexto, async (conexao, transacao) => {
      const incluirArquivados =
        pedeArquivados === true && (await this.autorEhDono(conexao, transacao.autorId));
      return comTeto(
        await this.repositorio.listar(conexao, transacao.empresaId, filtro, {
          incluirArquivados,
          limite: LIMITE_DA_LISTA + 1,
        }),
      );
    });
  }

  /**
   * RN-02-011: quem já existe e parece ser a mesma pessoa que está sendo cadastrada. É aviso: não
   * impede cadastro nenhum. Campo cuja forma normalizada fica vazia não é procurado; sem nenhum,
   * ninguém é mostrado (RN-02-004a). Arquivado não entra, para papel nenhum.
   */
  parecidos(contexto: ContextoDeEmpresa, digitado: Digitado): Promise<ListaDeClientes> {
    const formas: FormasDigitadas = {
      nome: formaDoTermo(digitado.nome, normalizarTexto),
      leitura: formaDoTermo(digitado.leitura, normalizarTexto),
      telefone: formaDoTermo(digitado.telefone, normalizarTelefone),
    };
    if (
      formas.nome === undefined &&
      formas.leitura === undefined &&
      formas.telefone === undefined
    ) {
      return Promise.resolve(comTeto([]));
    }
    return this.unidade.emTransacao(contexto, async (conexao, transacao) =>
      comTeto(
        await this.repositorio.parecidos(conexao, transacao.empresaId, formas, LIMITE_DA_LISTA + 1),
      ),
    );
  }

  /** RN-02-008 e RN-02-009 [INVIOLÁVEL]. A rota que chama exige dono. */
  arquivar(contexto: ContextoDeEmpresa, id: string): Promise<FichaDoCliente> {
    return this.mudarArquivado(contexto, id, true);
  }

  /** RN-02-009 [INVIOLÁVEL]. A rota que chama exige dono. */
  desarquivar(contexto: ContextoDeEmpresa, id: string): Promise<FichaDoCliente> {
    return this.mudarArquivado(contexto, id, false);
  }

  /** Quem já está no estado pedido fica como está, sem segunda linha de auditoria. */
  private mudarArquivado(
    contexto: ContextoDeEmpresa,
    id: string,
    arquivado: boolean,
  ): Promise<FichaDoCliente> {
    exigirId(id);
    return this.unidade.emTransacao(contexto, async (conexao, transacao) => {
      const gravado: ClienteGravado | null = await this.repositorio.travar(
        conexao,
        transacao.empresaId,
        id,
      );
      if (gravado === null) throw naoEncontrado();
      if (gravado.arquivado !== arquivado) {
        await this.repositorio.marcarArquivado(conexao, transacao.empresaId, id, arquivado);
        await transacao.auditar({
          entidade: ENTIDADE,
          entidadeId: id,
          acao: arquivado ? 'ARQUIVAR' : 'DESARQUIVAR',
          requisito: 'RN-02-009',
          antes: { arquivado: gravado.arquivado },
          depois: { arquivado },
        });
      }
      return this.ficha(conexao, transacao.empresaId, id);
    });
  }

  /**
   * RN-02-013 [INVIOLÁVEL]: o autor é dono? Lido no banco, nesta transação, como texto e debaixo
   * do contexto de oficina — usuário de outra oficina não é achado. Nega por omissão: autor que é
   * o sistema, usuário que não existe e valor que não é papel não são dono. Consulta que falha é
   * falha, e segue como falha.
   */
  private async autorEhDono(conexao: Conexao, autorId: string | null): Promise<boolean> {
    if (autorId === null) return false;
    const { rows } = await conexao.query<{ papel: unknown }>(
      `select u.papel from plataforma.usuario u where u.id = $1`,
      [autorId],
    );
    const papel = rows[0]?.papel;
    return ehPapel(papel) && papelSatisfaz(papel, 'dono');
  }

  private async ficha(conexao: Conexao, empresaId: string, id: string): Promise<FichaDoCliente> {
    const ficha = await this.repositorio.buscar(conexao, empresaId, id);
    if (ficha === null) throw naoEncontrado();
    return ficha;
  }
}
