/**
 * Regras do cadastro de veículo (DOC-03). Valida, normaliza e grava, sempre dentro da unidade de
 * trabalho, com o contexto de oficina que veio da sessão (RN-03-001 [INVIOLÁVEL]).
 *
 * RN-03-003 [INVIOLÁVEL]: a placa repetida é recusada pelo índice único do banco, e não por
 * consulta antes de gravar. A recusa chega como erro `23505`, a transação é desfeita, e só então
 * se pergunta quem ocupa a placa, para a mensagem dizer se é veículo arquivado.
 *
 * RN-03-011 [INVIOLÁVEL]: quem cobra que só o dono arquive é a guarda, pela declaração da rota.
 *
 * Cliente arquivado não RECEBE veículo, nem no cadastro nem na troca de dono. O veículo que já é
 * dele continua editável, e a resposta o marca (RN-02-014).
 * `[PREMISSA: a recusa do vínculo novo com cliente arquivado não está no DOC-02 nem no DOC-03]`
 *
 * Veículo arquivado abre e é editado por qualquer papel pelo identificador, e continua arquivado.
 * `[PREMISSA: o DOC-03 não diz; segue a RN-02-014, do cliente]`
 *
 * LACUNA-001: a auditoria diz que campos mudaram, nunca o conteúdo — sem placa, sem observação.
 */
import { BadRequestException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ContextoDeEmpresa, Transacao, UnidadeDeTrabalho } from '../banco/unidade-de-trabalho';
import { ehData, hojeEmJst } from '../comum/data-jst';
import { ErroDeNegocio } from '../comum/erro';
import { normalizarPlaca, normalizarTexto, parecePlacaJaponesa } from '../comum/forma-normalizada';
import { ClienteRepositorio, Conexao } from './cliente.repositorio';
import {
  autorEhDono,
  CONTROLE,
  CONTROLE_FORA_QUEBRA_DE_LINHA,
  formaDoTermo,
  limpar,
  UUID,
} from './cliente.service';
import {
  DadosDoVeiculo,
  FichaDoVeiculo,
  INDICE_DA_PLACA,
  VeiculoDaLista,
  VeiculoGravado,
  VeiculoRepositorio,
} from './veiculo.repositorio';

/**
 * O que vem da tela. Ausente: fica como está. Nulo ou só espaço: sem valor. Ano, quilometragem e
 * vencimento chegam sem tipo: quem os confere é o serviço, que responde com o código da regra.
 */
export interface EntradaDeVeiculo {
  readonly placa?: string | null;
  readonly clienteId?: string | null;
  readonly modelo?: string | null;
  readonly ano?: unknown;
  readonly quilometragem?: unknown;
  readonly vencimentoShaken?: unknown;
  readonly observacao?: string | null;
}

/** Aviso nunca bloqueia (RN-03-005 [INVIOLÁVEL], RN-03-009). O texto é da interface (RG-008). */
export type Aviso = 'VEI_PLACA_NAO_PARECE_JAPONESA' | 'VEI_QUILOMETRAGEM_MENOR';

export interface VeiculoComAvisos extends FichaDoVeiculo {
  readonly avisos: Aviso[];
}

export interface ListaDeVeiculos {
  readonly veiculos: VeiculoDaLista[];
  readonly cortada: boolean;
}

/** O que a rota repassa da consulta. `pedeClienteArquivado` é só o pedido: quem decide é o papel. */
export interface PedidoDeLista {
  readonly busca?: string;
  readonly clienteId?: string;
  readonly pedeClienteArquivado: boolean;
  /** Veículos arquivados junto (ADR-0028). */
  readonly pedeArquivados: boolean;
}

/** `[PREMISSA: o DOC-03 não diz teto; o mesmo da lista de clientes, RN-02-012]` */
export const LIMITE_DA_LISTA_DE_VEICULOS = 200;

/**
 * Teto de cada texto, em caracteres, e das formas normalizadas o dobro, como no cliente.
 * `[PREMISSA: os números não estão no DOC-03]`
 */
const LIMITES = { placa: 50, modelo: 200, observacao: 2000 } as const;

/**
 * RN-03-006 [INVIOLÁVEL]: inteiros. As faixas só impedem o que o tipo do banco recusaria ou o que
 * não é medida. `[PREMISSA: ano de 1 a 9999; quilometragem até 9 999 999]`
 */
const FAIXAS = {
  ano: { minimo: 1, maximo: 9999, codigo: 'VEI_ANO_INVALIDO' },
  quilometragem: { minimo: 0, maximo: 9_999_999, codigo: 'VEI_QUILOMETRAGEM_INVALIDA' },
} as const;

const ENTIDADE = 'oficina.veiculo';

const CAMPOS = [
  'placa',
  'clienteId',
  'modelo',
  'ano',
  'quilometragem',
  'vencimentoShaken',
  'observacao',
] as const;

const recusa = (codigo: string, requisito: string, campo: string): ErroDeNegocio =>
  new ErroDeNegocio(codigo, requisito, { campo });

const naoEncontrado = (): ErroDeNegocio =>
  new ErroDeNegocio('VEI_NAO_ENCONTRADO', 'RN-03-001', { status: HttpStatus.NOT_FOUND });

function exigirId(id: unknown): asserts id is string {
  if (typeof id !== 'string' || !UUID.test(id)) throw naoEncontrado();
}

function exigirFormato(valor: string, maximo: number, controle: RegExp, forma = ''): void {
  if (valor.length > maximo || controle.test(valor) || forma.length > maximo * 2) {
    throw new BadRequestException();
  }
}

/** RN-03-002. */
function validarPlaca(placa: string | null): { placa: string; normalizada: string } {
  if (placa === null) throw recusa('VEI_PLACA_OBRIGATORIA', 'RN-03-002', 'placa');
  const normalizada = normalizarPlaca(placa);
  exigirFormato(placa, LIMITES.placa, CONTROLE, normalizada);
  if (normalizada === '') throw recusa('VEI_PLACA_SO_SEPARADOR', 'RN-03-002', 'placa');
  return { placa, normalizada };
}

function validarModelo(modelo: string | null): { modelo: string; normalizado: string } {
  if (modelo === null) throw recusa('VEI_MODELO_OBRIGATORIO', 'RN-03-002', 'modelo');
  const normalizado = normalizarTexto(modelo);
  exigirFormato(modelo, LIMITES.modelo, CONTROLE, normalizado);
  return { modelo, normalizado };
}

/** O identificador em minúsculas, como o banco o devolve, para comparar com o gravado. */
function validarCliente(clienteId: string | null): string {
  if (clienteId === null) throw recusa('VEI_CLIENTE_OBRIGATORIO', 'RN-03-002', 'clienteId');
  if (!UUID.test(clienteId)) {
    throw recusa('VEI_CLIENTE_NAO_ENCONTRADO', 'RN-03-002', 'clienteId');
  }
  return clienteId.toLowerCase();
}

/** Recusa fração, texto e tudo que não seja inteiro na faixa. Nunca arredonda. */
function validarInteiro(valor: unknown, campo: keyof typeof FAIXAS): number | null {
  if (valor === null) return null;
  const { minimo, maximo, codigo } = FAIXAS[campo];
  if (typeof valor !== 'number' || !Number.isInteger(valor) || valor < minimo || valor > maximo) {
    throw recusa(codigo, 'RN-03-006', campo);
  }
  return valor;
}

/** RN-03-007. */
function validarVencimento(valor: unknown): string | null {
  if (valor === null) return null;
  if (!ehData(valor)) throw recusa('VEI_VENCIMENTO_INVALIDO', 'RN-03-007', 'vencimentoShaken');
  return valor;
}

interface Campos {
  readonly placa: string | null;
  readonly clienteId: string | null;
  readonly modelo: string | null;
  readonly ano: unknown;
  readonly quilometragem: unknown;
  readonly vencimentoShaken: unknown;
  readonly observacao: string | null;
}

function montarDados(campos: Campos): DadosDoVeiculo {
  const placa = validarPlaca(campos.placa);
  const clienteId = validarCliente(campos.clienteId);
  const modelo = validarModelo(campos.modelo);
  if (campos.observacao !== null) {
    exigirFormato(campos.observacao, LIMITES.observacao, CONTROLE_FORA_QUEBRA_DE_LINHA);
  }
  return {
    clienteId,
    placa: placa.placa,
    placaNormalizada: placa.normalizada,
    modelo: modelo.modelo,
    modeloNormalizado: modelo.normalizado,
    ano: validarInteiro(campos.ano, 'ano'),
    quilometragem: validarInteiro(campos.quilometragem, 'quilometragem'),
    vencimentoShaken: validarVencimento(campos.vencimentoShaken),
    observacao: campos.observacao,
  };
}

/** Texto aparado nas pontas; nulo, ausente e só espaço viram nulo. */
const texto = (valor: string | null | undefined): string | null => limpar(valor) ?? null;

/** A violação do índice da placa, e só ela. */
function ehPlacaRepetida(erro: unknown): boolean {
  if (typeof erro !== 'object' || erro === null) return false;
  const { code, constraint } = erro as { code?: unknown; constraint?: unknown };
  return code === '23505' && constraint === INDICE_DA_PLACA;
}

@Injectable()
export class VeiculoService {
  constructor(
    @Inject(UnidadeDeTrabalho) private readonly unidade: UnidadeDeTrabalho,
    @Inject(VeiculoRepositorio) private readonly repositorio: VeiculoRepositorio,
    @Inject(ClienteRepositorio) private readonly clientes: ClienteRepositorio,
  ) {}

  /** RN-03-012: dono e mecânico cadastram. */
  async criar(contexto: ContextoDeEmpresa, entrada: EntradaDeVeiculo): Promise<VeiculoComAvisos> {
    const dados = montarDados({
      placa: texto(entrada.placa),
      clienteId: texto(entrada.clienteId),
      modelo: texto(entrada.modelo),
      ano: entrada.ano ?? null,
      quilometragem: entrada.quilometragem ?? null,
      vencimentoShaken: entrada.vencimentoShaken ?? null,
      observacao: texto(entrada.observacao),
    });
    return this.gravando(contexto, dados.placaNormalizada, async (conexao, transacao) => {
      await this.exigirClienteAtivo(conexao, transacao.empresaId, dados.clienteId);
      const id = await this.repositorio.inserir(conexao, transacao.empresaId, dados);
      await transacao.auditar({
        entidade: ENTIDADE,
        entidadeId: id,
        acao: 'CRIAR',
        requisito: 'RN-03-012',
        depois: { arquivado: false },
      });
      return this.comAvisos(conexao, transacao.empresaId, id, this.avisoDePlaca(dados.placa));
    });
  }

  /** RN-03-012: dono e mecânico editam, inclusive trocar o cliente (RN-03-013). */
  async editar(
    contexto: ContextoDeEmpresa,
    id: string,
    entrada: EntradaDeVeiculo,
  ): Promise<VeiculoComAvisos> {
    exigirId(id);
    // A placa pedida, para descrever a recusa se o índice a negar. Só ela pode colidir: a
    // gravada já é deste veículo.
    const placaPedida = normalizarPlaca(texto(entrada.placa) ?? '');
    return this.gravando(contexto, placaPedida, async (conexao, transacao) => {
      const gravado = await this.repositorio.travar(conexao, transacao.empresaId, id);
      if (gravado === null) throw naoEncontrado();
      const herdar = <T>(pedido: unknown, novo: T, atual: T): T =>
        pedido === undefined ? atual : novo;
      const dados = montarDados({
        placa: herdar(entrada.placa, texto(entrada.placa), gravado.placa),
        clienteId: herdar(entrada.clienteId, texto(entrada.clienteId), gravado.clienteId),
        modelo: herdar(entrada.modelo, texto(entrada.modelo), gravado.modelo),
        ano: herdar(entrada.ano, entrada.ano, gravado.ano),
        quilometragem: herdar(entrada.quilometragem, entrada.quilometragem, gravado.quilometragem),
        vencimentoShaken: herdar(
          entrada.vencimentoShaken,
          entrada.vencimentoShaken,
          gravado.vencimentoShaken,
        ),
        observacao: herdar(entrada.observacao, texto(entrada.observacao), gravado.observacao),
      });
      const alterados = CAMPOS.filter((campo) => dados[campo] !== gravado[campo]);
      if (alterados.includes('clienteId')) {
        await this.exigirClienteAtivo(conexao, transacao.empresaId, dados.clienteId);
      }
      if (alterados.length > 0) {
        await this.repositorio.atualizar(conexao, transacao.empresaId, id, dados);
        await transacao.auditar({
          entidade: ENTIDADE,
          entidadeId: id,
          acao: 'EDITAR',
          requisito: 'RN-03-012',
          depois: { campos: alterados.map((c) => (c === 'clienteId' ? 'cliente' : c)) },
        });
      }
      return this.comAvisos(conexao, transacao.empresaId, id, [
        // Só quando a placa muda: regravar a ficha não repete o aviso a cada vez.
        // `[PREMISSA: o DOC-03 não diz se o aviso se repete na edição]`
        ...(alterados.includes('placa') ? this.avisoDePlaca(dados.placa) : []),
        ...this.avisoDeQuilometragem(gravado, dados),
      ]);
    });
  }

  /** A ficha pelo identificador, arquivada ou não. */
  abrir(contexto: ContextoDeEmpresa, id: string): Promise<FichaDoVeiculo> {
    exigirId(id);
    return this.unidade.emTransacao(contexto, (conexao, transacao) =>
      this.ficha(conexao, transacao.empresaId, id),
    );
  }

  /**
   * Por placa, modelo ou cliente (DOC-03 §6), pela forma normalizada, e opcionalmente só os
   * veículos de um cliente.
   *
   * RN-02-013 [INVIOLÁVEL] e ADR-0027: o papel é lido no banco nesta transação, em todo pedido de
   * lista. Só o dono recebe o nome de cliente arquivado, e só o dono que pede tem a busca casando
   * esse nome. ADR-0028: só o dono que pede recebe veículo arquivado.
   */
  listar(contexto: ContextoDeEmpresa, pedido: PedidoDeLista): Promise<ListaDeVeiculos> {
    const { busca, clienteId } = pedido;
    if (clienteId !== undefined && !UUID.test(clienteId)) throw new BadRequestException();
    const filtro = {
      placa: formaDoTermo(busca, normalizarPlaca),
      texto: formaDoTermo(busca, normalizarTexto),
      clienteId,
    };
    return this.unidade.emTransacao(contexto, async (conexao, transacao) => {
      const dono = await autorEhDono(conexao, transacao.autorId);
      const linhas = await this.repositorio.listar(conexao, transacao.empresaId, filtro, {
        hoje: hojeEmJst(),
        limite: LIMITE_DA_LISTA_DE_VEICULOS + 1,
        incluirClientesArquivados: dono && pedido.pedeClienteArquivado === true,
        mostrarClienteArquivado: dono,
        incluirArquivados: dono && pedido.pedeArquivados === true,
      });
      return {
        veiculos: linhas.slice(0, LIMITE_DA_LISTA_DE_VEICULOS),
        cortada: linhas.length > LIMITE_DA_LISTA_DE_VEICULOS,
      };
    });
  }

  /** RN-03-010 e RN-03-011 [INVIOLÁVEL]. A rota que chama exige dono. */
  arquivar(contexto: ContextoDeEmpresa, id: string): Promise<FichaDoVeiculo> {
    return this.mudarArquivado(contexto, id, true);
  }

  /** RN-03-011 [INVIOLÁVEL]. A rota que chama exige dono. */
  desarquivar(contexto: ContextoDeEmpresa, id: string): Promise<FichaDoVeiculo> {
    return this.mudarArquivado(contexto, id, false);
  }

  private mudarArquivado(
    contexto: ContextoDeEmpresa,
    id: string,
    arquivado: boolean,
  ): Promise<FichaDoVeiculo> {
    exigirId(id);
    return this.unidade.emTransacao(contexto, async (conexao, transacao) => {
      const gravado = await this.repositorio.travar(conexao, transacao.empresaId, id);
      if (gravado === null) throw naoEncontrado();
      if (gravado.arquivado !== arquivado) {
        await this.repositorio.marcarArquivado(conexao, transacao.empresaId, id, arquivado);
        await transacao.auditar({
          entidade: ENTIDADE,
          entidadeId: id,
          acao: arquivado ? 'ARQUIVAR' : 'DESARQUIVAR',
          requisito: 'RN-03-011',
          antes: { arquivado: gravado.arquivado },
          depois: { arquivado },
        });
      }
      return this.ficha(conexao, transacao.empresaId, id);
    });
  }

  /** A gravação, com a recusa do índice da placa traduzida (RN-03-003 [INVIOLÁVEL]). */
  private async gravando<T>(
    contexto: ContextoDeEmpresa,
    placaNormalizada: string,
    trabalho: (conexao: Conexao, transacao: Transacao) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.unidade.emTransacao(contexto, trabalho);
    } catch (erro) {
      if (!ehPlacaRepetida(erro)) throw erro;
      // Outra transação: a que falhou já foi desfeita, e a dona da placa já está gravada.
      const dono = await this.unidade.emTransacao(contexto, (conexao, transacao) =>
        this.repositorio.donoDaPlaca(conexao, transacao.empresaId, placaNormalizada),
      );
      throw new ErroDeNegocio(
        dono?.arquivado === true ? 'VEI_PLACA_DE_ARQUIVADO' : 'VEI_PLACA_REPETIDA',
        'RN-03-003',
        {
          status: HttpStatus.CONFLICT,
          campo: 'placa',
          // O identificador é para a tela levar à ficha, e de lá desarquivar; não é texto (RG-010).
          ...(dono === null ? {} : { detalhes: { veiculo: dono.id } }),
        },
      );
    }
  }

  private async exigirClienteAtivo(
    conexao: Conexao,
    empresaId: string,
    clienteId: string,
  ): Promise<void> {
    const cliente = await this.clientes.travarParaVinculo(conexao, empresaId, clienteId);
    if (cliente === null) {
      throw recusa('VEI_CLIENTE_NAO_ENCONTRADO', 'RN-03-002', 'clienteId');
    }
    if (cliente.arquivado) throw recusa('VEI_CLIENTE_ARQUIVADO', 'RN-02-008', 'clienteId');
  }

  /** RN-03-005 [INVIOLÁVEL]: avisa, nunca bloqueia. */
  private avisoDePlaca(placa: string): Aviso[] {
    return parecePlacaJaponesa(placa) ? [] : ['VEI_PLACA_NAO_PARECE_JAPONESA'];
  }

  /** RN-03-009. */
  private avisoDeQuilometragem(gravado: VeiculoGravado, dados: DadosDoVeiculo): Aviso[] {
    const { quilometragem: antes } = gravado;
    const { quilometragem: depois } = dados;
    return antes !== null && depois !== null && depois < antes ? ['VEI_QUILOMETRAGEM_MENOR'] : [];
  }

  private async comAvisos(
    conexao: Conexao,
    empresaId: string,
    id: string,
    avisos: Aviso[],
  ): Promise<VeiculoComAvisos> {
    return { ...(await this.ficha(conexao, empresaId, id)), avisos };
  }

  private async ficha(conexao: Conexao, empresaId: string, id: string): Promise<FichaDoVeiculo> {
    const ficha = await this.repositorio.buscar(conexao, empresaId, id, hojeEmJst());
    if (ficha === null) throw naoEncontrado();
    return ficha;
  }
}
