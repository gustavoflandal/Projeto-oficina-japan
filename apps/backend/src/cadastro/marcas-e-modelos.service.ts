/**
 * Regras do catálogo de marcas, modelos e motorizações (DOC-10): validar o nome, achar ou criar a
 * linha da oficina — com a adoção da grafia da base — e sugerir.
 *
 * RN-10-008 [INVIOLÁVEL]: a lista sugere e nunca bloqueia. Nome que não existe é criado na hora,
 * na gravação do veículo, por qualquer papel (RN-10-016). Não existe resposta "modelo não
 * cadastrado", e não se acrescenta uma.
 *
 * RN-10-003 [INVIOLÁVEL]: o que o veículo recebe daqui é SEMPRE identificador de linha da oficina.
 * Nome que casa com a base, pela forma normalizada, nasce na oficina com a grafia da base (adoção);
 * a base não é alterada e nenhum identificador dela sai do banco.
 * `[PREMISSA do plano: adoção é definida pelo servidor como "a forma normalizada do nome existe na
 * base, naquele nível". A API não tem como saber se o balcão clicou na sugestão ou digitou; com
 * esta definição, "toyota" digitado às pressas nasce "Toyota". O DOC-10 RN-10-003 fala em
 * "escolher uma sugestão".]`
 *
 * RN-10-005 e RN-10-010 [INVIOLÁVEL]: quem garante que o nome não se repete é o índice único.
 * `acharOuCriar` lê antes de gravar, mas a leitura é ATALHO: a gravação é `on conflict do
 * nothing`, e quem perde a corrida relê e usa a linha de quem ganhou. Isso depende de a unidade
 * de trabalho abrir a transação em READ COMMITTED — cada instrução enxerga o que foi confirmado
 * antes dela. Não troque o nível de isolamento.
 *
 * RN-10-011 [INVIOLÁVEL]: a sugestão é feita das linhas DESTA oficina e das linhas da base, e de
 * mais nada. A exclusão "a oficina já tem esse nome" usa a lista da própria oficina.
 *
 * RN-10-019 [INVIOLÁVEL]: quem digita o nome exato de linha arquivada é ligado a ela, e ela
 * continua arquivada. Nada aqui desarquiva.
 *
 * A sugestão não depende de papel: arquivado não é sugerido a ninguém, nem ao dono. Por isso não
 * há leitura de papel aqui (a tela em que o dono vê arquivados é outra rota, da Task 6).
 *
 * RN-10-035, LACUNA-001: a auditoria diz que a linha foi criada, nunca o nome digitado.
 */
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ContextoDeEmpresa, Transacao, UnidadeDeTrabalho } from '../banco/unidade-de-trabalho';
import { ErroDeNegocio } from '../comum/erro';
import { normalizarMotorizacao, normalizarTexto } from '../comum/forma-normalizada';
import type { Conexao } from './cliente.repositorio';
import { CONTROLE, formaDoTermo } from './cliente.service';
import { MarcasEModelosRepositorio, Nivel, NomeSugerido } from './marcas-e-modelos.repositorio';

export type { Nivel };
export const NIVEIS: readonly Nivel[] = ['marca', 'modelo', 'motorizacao'];

/** RN-10-007: teto do nome, em caracteres. */
export const LIMITES_DE_NOME = { marca: 60, modelo: 60, motorizacao: 40 } as const;
/** RN-10-012: a sugestão traz no máximo este tanto, e diz quando houve corte. */
export const TETO_DE_SUGESTOES = 20;

/**
 * Teto da lista de formas da oficina que vai à função da base como exclusão. Se a oficina tiver
 * MAIS do que isto casando o termo naquele nível, a base não é consultada: com a lista incompleta,
 * a base poderia devolver nome que a oficina já tem — inclusive o que o dono arquivou.
 * `[PREMISSA: acima do teto a sugestão fica só com as linhas da oficina; estende-se para negar]`
 */
export const TETO_DA_EXCLUSAO = 1000;

/** A forma normalizada pode ser mais longa que o nome (o NFKC expande); até o dobro, como no cliente. */
const FOLGA_DA_FORMA_NORMALIZADA = 2;

const NORMALIZAR: Record<Nivel, (texto: string) => string> = {
  marca: normalizarTexto,
  modelo: normalizarTexto,
  motorizacao: normalizarMotorizacao,
};

const ENTIDADES: Record<Nivel, string> = {
  marca: 'oficina.marca',
  modelo: 'oficina.modelo',
  motorizacao: 'oficina.motorizacao',
};

/** RN-10-014: marca e modelo são obrigatórios; motorização não. */
const OBRIGATORIO = {
  marca: 'MMO_MARCA_OBRIGATORIA',
  modelo: 'MMO_MODELO_OBRIGATORIO',
} as const;

export interface NomeValidado {
  readonly nome: string;
  readonly normalizado: string;
}

/**
 * `texto` já aparado. Nulo em marca ou modelo LANÇA o código de obrigatório; nulo em motorização
 * devolve null, que é "sem motorização". Fora disso, devolve o nome validado ou lança.
 *
 * Acima do teto ou com caractere de controle é dado fora do formato, sem regra de negócio: 400, e
 * a resposta não repete o valor. Forma normalizada vazia — "-", "・・" — não nomeia nada e entraria
 * no índice único como texto vazio (RN-10-007).
 */
export function validarNomeDoCatalogo(nivel: Nivel, texto: string | null): NomeValidado | null {
  if (texto === null) {
    if (nivel === 'motorizacao') return null;
    throw new ErroDeNegocio(OBRIGATORIO[nivel], 'RN-10-014', { campo: nivel });
  }
  const normalizado = NORMALIZAR[nivel](texto);
  const maximo = LIMITES_DE_NOME[nivel];
  if (
    texto.length > maximo ||
    CONTROLE.test(texto) ||
    normalizado.length > maximo * FOLGA_DA_FORMA_NORMALIZADA
  ) {
    throw new BadRequestException();
  }
  if (normalizado === '') {
    throw new ErroDeNegocio('MMO_NOME_SO_SEPARADOR', 'RN-10-007', { campo: nivel });
  }
  return { nome: texto, normalizado };
}

export interface TrioValidado {
  readonly marca: NomeValidado;
  readonly modelo: NomeValidado;
  readonly motorizacao: NomeValidado | null;
}

export interface TrioResolvido {
  readonly marcaId: string;
  readonly modeloId: string;
  readonly motorizacaoId: string | null;
}

/**
 * Só o nome. Sem identificador e sem dizer de onde veio: a tela não distingue base de oficina
 * (DOC-10 §6), e identificador de linha da base nunca sai do banco.
 */
export interface Sugestoes {
  readonly sugestoes: readonly { readonly nome: string }[];
  readonly cortada: boolean;
}

export interface PedidoDeSugestao {
  readonly nivel: Nivel;
  readonly marca?: string;
  readonly modelo?: string;
  readonly termo?: string;
}

const NENHUMA: Sugestoes = { sugestoes: [], cortada: false };

/** Consulta um a mais que o teto: a sobra é a notícia de que houve corte. */
function comTeto(linhas: readonly NomeSugerido[]): Sugestoes {
  return {
    sugestoes: linhas.slice(0, TETO_DE_SUGESTOES).map(({ nome }) => ({ nome })),
    cortada: linhas.length > TETO_DE_SUGESTOES,
  };
}

/** Forma que nenhum nome gravado alcança: não há o que procurar, e não se vai ao banco. */
const longaDemais = (nivel: Nivel, forma: string): boolean =>
  forma.length > LIMITES_DE_NOME[nivel] * FOLGA_DA_FORMA_NORMALIZADA;

/**
 * A forma normalizada do nível de cima, na sugestão. Nulo: não nomeia nada (só separador) ou é
 * mais longa do que qualquer nome gravado — a sugestão é vazia, e não recusa: quem está digitando
 * o modelo não é travado pelo que escreveu na marca (RN-10-008).
 */
function formaDoPai(nivel: 'marca' | 'modelo', valor: string): string | null {
  const forma = normalizarTexto(valor);
  // O espaço já saiu na normalização: o que sobra de controle não é nome.
  if (CONTROLE.test(forma)) throw new BadRequestException();
  return forma === '' || longaDemais(nivel, forma) ? null : forma;
}

@Injectable()
export class MarcasEModelosService {
  constructor(
    @Inject(UnidadeDeTrabalho) private readonly unidade: UnidadeDeTrabalho,
    @Inject(MarcasEModelosRepositorio) private readonly repositorio: MarcasEModelosRepositorio,
  ) {}

  /**
   * Dentro da transação de quem chama (o veículo). Acha ou cria, nível a nível, de cima para
   * baixo. Devolve só identificador de linha da oficina (RN-10-003 [INVIOLÁVEL]).
   *
   * A ordem é sempre marca, modelo, motorização: duas gravações simultâneas esperam uma pela outra
   * na mesma ordem, e não há como uma segurar o que a outra quer enquanto espera o que ela tem.
   */
  async resolverTrio(
    conexao: Conexao,
    transacao: Transacao,
    trio: TrioValidado,
  ): Promise<TrioResolvido> {
    const marcaId = await this.acharOuCriar(conexao, transacao, 'marca', null, trio.marca, () =>
      this.repositorio.sugerirMarcaDaBase(conexao, trio.marca.normalizado, [], 1),
    );
    // O modelo da base é adotado DENTRO DA MARCA DELE: "jimny" numa marca que não é a Suzuki
    // nasce como foi digitado.
    const modeloId = await this.acharOuCriar(
      conexao,
      transacao,
      'modelo',
      marcaId,
      trio.modelo,
      () =>
        this.repositorio.sugerirModeloDaBase(
          conexao,
          trio.marca.normalizado,
          trio.modelo.normalizado,
          [],
          1,
        ),
    );
    // A base não tem motorização (DOC-10 P2).
    const motorizacaoId =
      trio.motorizacao === null
        ? null
        : await this.acharOuCriar(
            conexao,
            transacao,
            'motorizacao',
            modeloId,
            trio.motorizacao,
            null,
          );
    return { marcaId, modeloId, motorizacaoId };
  }

  /**
   * 1. Lê a linha pela forma normalizada, arquivada ou não. Achou: usa (RN-10-009, RN-10-019).
   *    É atalho de leitura, não é a garantia.
   * 2. Não achou: o nome a gravar é a grafia da base, se a base tem essa forma naquele nível;
   *    senão, o digitado.
   * 3. Grava com `on conflict do nothing`. Voltou linha: criou, e audita.
   * 4. Não voltou: outra gravação ocupou o nome entre o passo 1 e o 3 (RN-10-010). Relê — em
   *    READ COMMITTED a linha de quem ganhou já é visível — e usa a dela.
   */
  private async acharOuCriar(
    conexao: Conexao,
    transacao: Transacao,
    nivel: Nivel,
    paiId: string | null,
    digitado: NomeValidado,
    naBase: (() => Promise<NomeSugerido[]>) | null,
  ): Promise<string> {
    const { empresaId } = transacao;
    const forma = digitado.normalizado;
    const existente = await this.repositorio.acharPelaForma(
      conexao,
      empresaId,
      nivel,
      paiId,
      forma,
    );
    if (existente !== null) return existente.id;

    // A função da base põe o nome idêntico primeiro; com limite 1, ou vem ele ou vem um que só
    // contém o termo — e este não é adoção.
    const daBase = naBase === null ? undefined : (await naBase())[0];
    const nome = daBase?.nomeNormalizado === forma ? daBase.nome : digitado.nome;

    const criado = await this.repositorio.criarSeNaoExistir(
      conexao,
      empresaId,
      nivel,
      paiId,
      nome,
      forma,
    );
    if (criado !== null) {
      await transacao.auditar({
        entidade: ENTIDADES[nivel],
        entidadeId: criado,
        acao: 'CRIAR',
        requisito: 'RN-10-008',
        depois: { arquivado: false },
      });
      return criado;
    }

    const deQuemGanhou = await this.repositorio.acharPelaForma(
      conexao,
      empresaId,
      nivel,
      paiId,
      forma,
    );
    if (deQuemGanhou === null) {
      // Não há apagar (RN-10-019): linha que ocupou o índice não some. Chegar aqui é a transação
      // não estar em READ COMMITTED, e seguir seria gravar veículo sem modelo.
      throw new Error(`O índice único recusou ${nivel} e a linha que o ocupa não foi achada`);
    }
    return deQuemGanhou.id;
  }

  /**
   * RN-10-012 e RN-10-013. As linhas não arquivadas da oficina primeiro; depois as da base cujo
   * nome normalizado a oficina ainda não tem, arquivado ou não. Modelo só dentro da marca pedida;
   * motorização só dentro do modelo, e só da oficina.
   *
   * `marca` e `modelo` do pedido são NOMES, como estão na tela — a sugestão não leva identificador.
   *
   * `[PREMISSA do plano: dentro de marca arquivada não se sugere modelo, e dentro de modelo
   * arquivado não se sugere motorização, para nenhum papel. O DOC-10 diz que o arquivado sai da
   * sugestão e não fala dos filhos dele; estende-se para negar.]`
   */
  async sugerir(contexto: ContextoDeEmpresa, pedido: PedidoDeSugestao): Promise<Sugestoes> {
    const { nivel } = pedido;
    if (!NIVEIS.includes(nivel)) throw new BadRequestException();
    // O que o nível exige vem; o que ele não usa não vem. Parâmetro a mais é recusado, e não
    // ignorado, como nas outras rotas.
    const exigeMarca = nivel !== 'marca';
    const exigeModelo = nivel === 'motorizacao';
    if ((pedido.marca !== undefined) !== exigeMarca) throw new BadRequestException();
    if ((pedido.modelo !== undefined) !== exigeModelo) throw new BadRequestException();

    const marca = pedido.marca === undefined ? undefined : formaDoPai('marca', pedido.marca);
    const modelo = pedido.modelo === undefined ? undefined : formaDoPai('modelo', pedido.modelo);
    // RN-10-013: termo ausente, vazio ou só de separador lista as primeiras, com teto.
    const termo = formaDoTermo(pedido.termo, NORMALIZAR[nivel]) ?? '';
    if (marca === null || modelo === null || longaDemais(nivel, termo)) return NENHUMA;

    return this.unidade.emTransacao(contexto, async (conexao, transacao) => {
      const { empresaId } = transacao;
      let paiId: string | null = null;
      if (marca !== undefined) {
        const daOficina = await this.repositorio.acharPelaForma(
          conexao,
          empresaId,
          'marca',
          null,
          marca,
        );
        if (daOficina?.arquivado === true) return NENHUMA;
        if (daOficina === null) {
          // Motorização é só da oficina, e a oficina não tem esta marca.
          if (nivel !== 'modelo') return NENHUMA;
          // O primeiro carro desta marca no balcão: a oficina não tem linha nenhuma, e os modelos
          // vêm da base.
          return comTeto(
            await this.repositorio.sugerirModeloDaBase(
              conexao,
              marca,
              termo,
              [],
              TETO_DE_SUGESTOES + 1,
            ),
          );
        }
        paiId = daOficina.id;
      }
      if (modelo !== undefined) {
        const daOficina = await this.repositorio.acharPelaForma(
          conexao,
          empresaId,
          'modelo',
          paiId,
          modelo,
        );
        if (daOficina === null || daOficina.arquivado) return NENHUMA;
        paiId = daOficina.id;
      }

      const daOficina = await this.repositorio.sugerirDaOficina(
        conexao,
        empresaId,
        nivel,
        paiId,
        termo,
        TETO_DE_SUGESTOES + 1,
      );
      // A base não tem motorização (DOC-10 P2).
      if (nivel === 'motorizacao') return comTeto(daOficina);
      const falta = TETO_DE_SUGESTOES + 1 - daOficina.length;
      if (falta <= 0) return comTeto(daOficina);

      const excluir = await this.repositorio.formasDaOficina(
        conexao,
        empresaId,
        nivel,
        paiId,
        termo,
        TETO_DA_EXCLUSAO + 1,
      );
      if (excluir.length > TETO_DA_EXCLUSAO) return comTeto(daOficina);
      const daBase =
        marca === undefined
          ? await this.repositorio.sugerirMarcaDaBase(conexao, termo, excluir, falta)
          : await this.repositorio.sugerirModeloDaBase(conexao, marca, termo, excluir, falta);
      return comTeto([...daOficina, ...daBase]);
    });
  }
}
