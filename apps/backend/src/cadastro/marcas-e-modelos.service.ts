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
 * Adoção é definida pelo servidor como "a forma normalizada do nome existe na base, naquele
 * nível": a API não tem como saber se o balcão clicou na sugestão ou digitou.
 * ADR-0033 (Aceita): a primeira grafia cadastrada é a que vale, e a adoção é silenciosa — "toyota"
 * digitado onde a base tem "Toyota" nasce "Toyota". RN-10-003 e RN-10-006 ganham essa ressalva.
 *
 * RN-10-005 e RN-10-010 [INVIOLÁVEL]: quem garante que o nome não se repete é o índice único.
 * `acharOuCriar` lê antes de gravar, mas a leitura é ATALHO: a gravação é `on conflict do
 * nothing`, e quem não gravou relê e usa a linha que achar, num laço com teto. A transação da
 * unidade de trabalho é READ COMMITTED, e a releitura enxerga o que já foi confirmado — o teste de
 * integração afirma o nível, e as corridas, contra o PostgreSQL.
 *
 * RN-10-011 [INVIOLÁVEL]: a sugestão é feita das linhas DESTA oficina e das linhas da base, e de
 * mais nada. A exclusão "a oficina já tem esse nome" usa a lista da própria oficina.
 *
 * RN-10-019 [INVIOLÁVEL]: quem digita o nome exato de linha arquivada é ligado a ela, e ela
 * continua arquivada. Nada aqui desarquiva.
 *
 * A sugestão não depende de papel: arquivado não é sugerido a ninguém, nem ao dono, e `sugerir`
 * não lê o papel. Quem lê é a tela do dono, mais abaixo.
 *
 * RN-10-035, LACUNA-001: a auditoria diz que a linha foi criada, nunca o nome digitado.
 *
 * A TELA DO DONO (DOC-10 §6): listar, abrir modelo, renomear, arquivar e desarquivar.
 *
 * RN-10-017 [INVIOLÁVEL]: quem cobra que só o dono renomeie, arquive e desarquive é a guarda, pela
 * declaração da rota, com o papel lido no banco. As duas leituras são de todos, e o que muda com o
 * papel é a CONSULTA: `arquivados=incluir` é pedido, não permissão (ADR-0028). O papel é lido no
 * banco, nesta transação (`autorEhDono`), e só o dono que pede recebe o arquivado. O mecânico
 * recebe o mesmo com ou sem o pedido, sem recusa que confirme que há algo arquivado.
 * `[PREMISSA do plano: o mecânico não abre modelo arquivado nem pelo identificador, e a contagem
 * não soma veículo arquivado para ninguém.]`
 * `[PREMISSA: modelo ATIVO de marca arquivada também não abre para o mecânico pelo identificador
 * — ele já não o recebe na lista nem na sugestão; estende-se para negar. O dono abre os dois sem
 * pedir, porque chega neles pela lista em que pediu; as motorizações arquivadas dentro do modelo
 * só vêm se ele pedir, e por isso a rota do modelo aceita o mesmo `arquivados=incluir`.]`
 *
 * RN-10-018: renomear grava o nome — e a forma normalizada, quando ela muda — e NÃO confere antes
 * se o nome existe. A recusa é do índice único daquele nível; o `23505` dele, e só o dele, vira
 * `MMO_NOME_REPETIDO`. Nome de linha arquivada continua ocupado (RN-10-005), e aí a recusa é
 * `MMO_NOME_DE_ARQUIVADO`, com o identificador da dona do nome: o dono precisa achá-la para
 * desarquivar (o padrão do ADR-0028, como `VEI_PLACA_DE_ARQUIVADO`). Quem está arquivada é lido
 * DEPOIS da recusa do índice, noutra transação — a que recebeu o `23505` está abortada —, e é só
 * para escolher o código: quem recusa continua sendo o índice.
 * O nome gravado é o que o dono digitou: renomear não adota a grafia da base (ADR-0033: mudar a
 * grafia cadastrada é o renomear).
 *
 * ADR-0035, correção de 24/12/2026 (decisão do dono): LINHA ARQUIVADA NÃO É RENOMEADA —
 * `MMO_LINHA_ARQUIVADA`. Era por renomear a arquivada que um nome arquivado voltava pela base,
 * contra a RN-10-012. Para corrigir o nome, o dono desarquiva, renomeia e arquiva de novo. A
 * conferência é feita na linha TRAVADA: arquivar e renomear a mesma linha ao mesmo tempo se
 * enfileiram na trava, e o renomear que chega depois lê `arquivado` já confirmado.
 * `[PREMISSA: vale nos três níveis. O brief diz "marca e modelo", que é onde a base alcança; a
 * motorização não volta pela base (P2), mas a rota é uma só e "linha arquivada não se renomeia"
 * sem exceção por nível é a regra que o ADR escreve. Modelo ATIVO de marca arquivada continua
 * renomeável: dentro de marca arquivada nada é sugerido, e por ali nenhum nome volta.]`
 *
 * RENOMEAR E A BASE (o caso que o ADR-0033 deixou para esta tarefa). A linha da oficina não guarda
 * vínculo com a linha da base (DOC-10 P1): a ponte é a forma normalizada, lida a cada pedido.
 * Renomear muda a forma, e o que o código faz a partir daí é o que a forma nova disser:
 * - marca cuja forma deixa de existir na base não recebe mais sugestão de modelo da base, e
 *   modelo digitado nela nasce como foi digitado, sem a grafia da base;
 * - o nome antigo fica livre na oficina, e a base volta a sugeri-lo naquele nível. Quem o
 *   escolher cria uma SEGUNDA linha, com a grafia da base; os veículos continuam na renomeada;
 * - marca cuja forma passa a existir na base (corrigir "Suzuky" para "Suzuki") passa a receber
 *   os modelos da base, e fica com a grafia que o dono digitou.
 * Modelos, motorizações e veículos já ligados não mudam: são linhas da oficina, ligadas por
 * identificador.
 *
 * ADR-0035 (Aceita): renomear continua livre, e a resposta AVISA. O aviso não impede nada: a
 * gravação já aconteceu quando ele é devolvido, e ele vai em `avisos`, como os do veículo. São
 * dois, e cada um diz um fato medido — a forma, antiga ou nova, existe na base naquele nível:
 * - `MMO_NOME_ANTIGO_NA_BASE` (marca e modelo): a forma que a linha DEIXOU existe na base. O
 *   nome antigo volta a ser sugerido, e quem o escolher cria uma segunda linha; numa marca, os
 *   modelos da base deixam de ser sugeridos dentro dela;
 * - `MMO_NOME_NOVO_NA_BASE` (marca): a forma NOVA existe na base. A marca passa a receber os
 *   modelos da base, e fica com a grafia que o dono digitou.
 * `[CONFLITO: ADR-0035 §Decisão vs ADR-0035 §Contexto, e o brief da correção.]` A decisão manda
 * avisar "quando o nome NOVO existe na base" e dizer que "os modelos de lá deixarão de aparecer
 * dentro dele". As duas metades não são do mesmo caso: os modelos da base deixam de aparecer
 * quando é o nome ANTIGO que existe na base (`Suzuki` → `Suzuki Motors`, a linha que o próprio
 * ADR diz que pesa); quando é o novo (`Suzuky` → `suzuki`), eles PASSAM a aparecer. As duas
 * coisas estão travadas em teste desde a Task 6. Por isso a resposta leva os dois fatos, cada um
 * com o seu código, e nenhum texto diz o que o banco desmente. Qual deles a tela mostra é do
 * dono; tirar um é apagar o código e o texto dele.
 * `[PREMISSA: modelo renomeado PARA um nome da base não recebe aviso — nada muda no que o balcão
 * vê. Motorização nunca recebe: a base não tem motorização (P2). Só a grafia mudando, ou nome
 * igual ao gravado, não recebe: a forma é a mesma.]`
 *
 * RN-10-019 [INVIOLÁVEL]: arquivar não toca filho nem veículo — o modelo de marca arquivada
 * continua com `arquivado` falso, e é a consulta que o esconde junto. Desarquivar a marca devolve
 * tudo como estava.
 */
import { BadRequestException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ContextoDeEmpresa, Transacao, UnidadeDeTrabalho } from '../banco/unidade-de-trabalho';
import { ErroDeNegocio } from '../comum/erro';
import { normalizarMotorizacao, normalizarTexto } from '../comum/forma-normalizada';
import type { Conexao } from './cliente.repositorio';
import { autorEhDono, CONTROLE, formaDoTermo, limpar, UUID } from './cliente.service';
import {
  INDICES_DE_NOME,
  LinhaDoCatalogo,
  MarcaDaLista,
  MarcasEModelosRepositorio,
  ModeloAberto,
  ModeloDaLista,
  Nivel,
  NomeSugerido,
} from './marcas-e-modelos.repositorio';

export type { LinhaDoCatalogo, MarcaDaLista, ModeloAberto, ModeloDaLista, Nivel };

/** ADR-0035: o que o renomear diz sobre a base. Informa; nunca impede. */
export type AvisoDoRenomear = 'MMO_NOME_ANTIGO_NA_BASE' | 'MMO_NOME_NOVO_NA_BASE';

/** A linha renomeada. `avisos` vem sempre, vazio quando não há o que dizer. */
export interface LinhaRenomeada extends LinhaDoCatalogo {
  readonly avisos: AvisoDoRenomear[];
}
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

/**
 * Teto do laço de `acharOuCriar`. Há outra volta quando a gravação é recusada; se ela não acha a
 * linha nem consegue gravar até o teto, o laço lança, para a falha ser barulhenta.
 */
export const TENTATIVAS_DE_ACHAR_OU_CRIAR = 5;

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

/**
 * Teto da lista da tela do dono, em LINHAS da consulta: uma por modelo, e uma por marca sem
 * modelo à vista. Acima dele a resposta vem cortada, e diz que foi.
 */
export const LIMITE_DA_LISTA_DE_MODELOS = 500;

export interface ListaDeMarcas {
  readonly marcas: readonly MarcaDaLista[];
  readonly cortada: boolean;
}

/** Como o nível aparece no endereço das rotas da tela do dono. */
const NIVEL_DA_ROTA: Readonly<Record<string, Nivel>> = {
  marcas: 'marca',
  modelos: 'modelo',
  motorizacoes: 'motorizacao',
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
export function validarNomeDoCatalogo(
  nivel: 'marca' | 'modelo',
  texto: string | null,
): NomeValidado;
export function validarNomeDoCatalogo(nivel: Nivel, texto: string | null): NomeValidado | null;
export function validarNomeDoCatalogo(nivel: Nivel, texto: string | null): NomeValidado | null {
  if (texto === null) {
    if (nivel === 'motorizacao') return null;
    throw new ErroDeNegocio(OBRIGATORIO[nivel], 'RN-10-014', { campo: nivel });
  }
  return validarNomePreenchido(nivel, texto, nivel);
}

/**
 * O nome novo de quem renomeia: as mesmas regras do nome que nasce com o veículo (RN-10-007), com
 * duas diferenças — o campo da recusa é `nome`, que é o do corpo do pedido, e nome ausente é
 * recusado nos três níveis: renomear motorização para "nada" não a tira de lugar nenhum.
 */
export function validarNovoNome(nivel: Nivel, texto: string | null): NomeValidado {
  if (texto === null) {
    throw new ErroDeNegocio('MMO_NOME_OBRIGATORIO', 'RN-10-007', { campo: 'nome' });
  }
  return validarNomePreenchido(nivel, texto, 'nome');
}

function validarNomePreenchido(nivel: Nivel, texto: string, campo: string): NomeValidado {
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
    throw new ErroDeNegocio('MMO_NOME_SO_SEPARADOR', 'RN-10-007', { campo });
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

/**
 * Linha que não existe, linha de outra oficina, identificador fora do formato e nível que não
 * existe: a mesma resposta, para a recusa não dizer qual dos quatro foi (RN-10-011).
 */
const naoEncontrado = (): ErroDeNegocio =>
  new ErroDeNegocio('MMO_NAO_ENCONTRADO', 'RN-10-001', { status: HttpStatus.NOT_FOUND });

function nivelDaRota(valor: unknown): Nivel {
  if (typeof valor !== 'string' || !Object.hasOwn(NIVEL_DA_ROTA, valor)) throw naoEncontrado();
  return NIVEL_DA_ROTA[valor]!;
}

function exigirId(id: unknown): asserts id is string {
  if (typeof id !== 'string' || !UUID.test(id)) throw naoEncontrado();
}

/** A recusa do índice único DESTE nível, e só ela. Qualquer outro erro sobe como está. */
function ehNomeRepetido(erro: unknown, nivel: Nivel): boolean {
  if (typeof erro !== 'object' || erro === null) return false;
  const { code, constraint } = erro as { code?: unknown; constraint?: unknown };
  return code === '23505' && constraint === INDICES_DE_NOME[nivel];
}

/** As linhas da consulta, já na ordem, agrupadas por marca. */
function agrupar(
  linhas: readonly { marca: LinhaDoCatalogo; modelo: ModeloDaLista | null }[],
): MarcaDaLista[] {
  const marcas: { id: string; nome: string; arquivado: boolean; modelos: ModeloDaLista[] }[] = [];
  for (const { marca, modelo } of linhas) {
    let atual = marcas.at(-1);
    if (atual?.id !== marca.id) {
      atual = { ...marca, modelos: [] };
      marcas.push(atual);
    }
    if (modelo !== null) atual.modelos.push(modelo);
  }
  return marcas;
}

@Injectable()
export class MarcasEModelosService {
  constructor(
    @Inject(UnidadeDeTrabalho) private readonly unidade: UnidadeDeTrabalho,
    @Inject(MarcasEModelosRepositorio) private readonly repositorio: MarcasEModelosRepositorio,
  ) {}

  /**
   * As marcas da oficina com os modelos de cada uma e a quantidade de veículos de cada modelo.
   * `pedeArquivados` é só o pedido: quem decide é o papel, lido no banco nesta transação.
   */
  listar(contexto: ContextoDeEmpresa, pedeArquivados: boolean): Promise<ListaDeMarcas> {
    return this.unidade.emTransacao(contexto, async (conexao, transacao) => {
      const incluirArquivados =
        pedeArquivados === true && (await autorEhDono(conexao, transacao.autorId));
      const linhas = await this.repositorio.listar(conexao, transacao.empresaId, {
        incluirArquivados,
        limite: LIMITE_DA_LISTA_DE_MODELOS + 1,
      });
      return {
        marcas: agrupar(linhas.slice(0, LIMITE_DA_LISTA_DE_MODELOS)),
        cortada: linhas.length > LIMITE_DA_LISTA_DE_MODELOS,
      };
    });
  }

  /**
   * Um modelo pelo identificador, com a marca e as motorizações. O dono abre modelo arquivado e
   * modelo de marca arquivada; quem não é dono recebe o mesmo "não encontrado" do modelo que não
   * existe. Motorização arquivada só vem para o dono que pede.
   *
   * As motorizações vêm com o teto de `LIMITE_DA_LISTA_DE_MODELOS`, e a resposta não tem como
   * dizer que cortou: `ModeloAberto` não leva `cortada`.
   */
  abrirModelo(
    contexto: ContextoDeEmpresa,
    id: string,
    pedeArquivados: boolean,
  ): Promise<ModeloAberto> {
    exigirId(id);
    return this.unidade.emTransacao(contexto, async (conexao, transacao) => {
      const dono = await autorEhDono(conexao, transacao.autorId);
      const modelo = await this.repositorio.abrirModelo(conexao, transacao.empresaId, id, {
        acharArquivado: dono,
        incluirMotorizacoesArquivadas: dono && pedeArquivados === true,
        limite: LIMITE_DA_LISTA_DE_MODELOS,
      });
      if (modelo === null) throw naoEncontrado();
      return modelo;
    });
  }

  /**
   * RN-10-017 [INVIOLÁVEL] e RN-10-018. A rota que chama exige dono. `nivel` é o trecho do
   * endereço (`marcas`, `modelos`, `motorizacoes`).
   *
   * Trava a linha; recusa a arquivada (ADR-0035); grava o nome — e a forma, quando ela muda —,
   * audita QUE o nome mudou — nunca o nome, nem o antigo nem o novo (RN-10-035) — e devolve a
   * linha, com os avisos sobre a base. Nome igual ao gravado não grava nem audita. Só a grafia
   * mudando (a mesma forma) é a mesma linha no índice, e passa.
   */
  async renomear(
    contexto: ContextoDeEmpresa,
    nivel: string,
    id: string,
    nome: string | null | undefined,
  ): Promise<LinhaRenomeada> {
    const doNivel = nivelDaRota(nivel);
    exigirId(id);
    const novo = validarNovoNome(doNivel, limpar(nome) ?? null);
    // O nível de cima da linha, lido com ela travada. Fica aqui fora porque quem precisa dele
    // depois da recusa do índice é OUTRA transação.
    let paiId: string | null = null;
    try {
      return await this.unidade.emTransacao(contexto, async (conexao, transacao) => {
        const { empresaId } = transacao;
        const gravada = await this.repositorio.travar(conexao, empresaId, doNivel, id);
        if (gravada === null) throw naoEncontrado();
        // Antes de qualquer outra coisa, e sem exceção: nem só a grafia, nem o mesmo nome.
        if (gravada.arquivado) {
          throw new ErroDeNegocio('MMO_LINHA_ARQUIVADA', 'RN-10-012', {
            status: HttpStatus.CONFLICT,
            detalhes: { nivel: doNivel },
          });
        }
        paiId = gravada.paiId;
        const mudaForma = gravada.nomeNormalizado !== novo.normalizado;
        if (gravada.nome !== novo.nome || mudaForma) {
          await this.repositorio.renomear(
            conexao,
            empresaId,
            doNivel,
            id,
            novo.nome,
            // Nulo: a forma é a mesma, e a coluna não entra na gravação (ver o repositório).
            mudaForma ? novo.normalizado : null,
          );
          await transacao.auditar({
            entidade: ENTIDADES[doNivel],
            entidadeId: id,
            acao: 'EDITAR',
            requisito: 'RN-10-017',
            depois: { campos: ['nome'] },
          });
        }
        // Depois de gravar: o aviso não tem como impedir nada, e a recusa do índice não espera
        // por ele.
        const avisos = mudaForma
          ? await this.avisosDaBase(conexao, empresaId, doNivel, gravada, novo.normalizado)
          : [];
        return { id: gravada.id, nome: novo.nome, arquivado: gravada.arquivado, avisos };
      });
    } catch (erro) {
      if (!ehNomeRepetido(erro, doNivel)) throw erro;
      // Outra transação: a que falhou já foi desfeita pela unidade de trabalho, e a dona do nome
      // já está confirmada — foi por ela que o índice recusou. Se entre a recusa e esta leitura
      // ela mudou de nome, não há dona a apontar, e a recusa é a de nome repetido.
      const dona = await this.unidade.emTransacao(contexto, (conexao, transacao) =>
        this.repositorio.acharPelaForma(
          conexao,
          transacao.empresaId,
          doNivel,
          paiId,
          novo.normalizado,
        ),
      );
      if (dona?.arquivado === true) {
        // O identificador é para a tela levar o dono à linha, e de lá desarquivar; não é texto
        // (RG-010). Só o dono chega aqui, e a linha é da oficina dele.
        throw new ErroDeNegocio('MMO_NOME_DE_ARQUIVADO', 'RN-10-018', {
          status: HttpStatus.CONFLICT,
          campo: 'nome',
          detalhes: { nivel: doNivel, linha: dona.id },
        });
      }
      // A recusa diz o nível, e não diz qual linha ocupa o nome.
      throw new ErroDeNegocio('MMO_NOME_REPETIDO', 'RN-10-018', {
        status: HttpStatus.CONFLICT,
        campo: 'nome',
        detalhes: { nivel: doNivel },
      });
    }
  }

  /**
   * ADR-0035: o que a mudança de forma faz com a ponte entre a linha e a base. Só leitura, pelas
   * funções da base; a base não tem motorização (P2). O modelo é procurado dentro da marca DELE,
   * pela forma dela, como na adoção.
   */
  private async avisosDaBase(
    conexao: Conexao,
    empresaId: string,
    nivel: Nivel,
    gravada: { readonly nomeNormalizado: string; readonly paiId: string | null },
    formaNova: string,
  ): Promise<AvisoDoRenomear[]> {
    if (nivel === 'motorizacao') return [];
    let naBase: (forma: string) => Promise<boolean>;
    if (nivel === 'marca') {
      naBase = async (forma) =>
        (await this.repositorio.sugerirMarcaDaBase(conexao, forma, [], 1))[0]?.nomeNormalizado ===
        forma;
    } else {
      if (gravada.paiId === null) throw new Error('Modelo travado sem a marca dele');
      const marca = await this.repositorio.formaDaMarca(conexao, empresaId, gravada.paiId);
      if (marca === null) throw new Error('Modelo travado cuja marca não é vista');
      naBase = async (forma) =>
        (await this.repositorio.sugerirModeloDaBase(conexao, marca, forma, [], 1))[0]
          ?.nomeNormalizado === forma;
    }
    const avisos: AvisoDoRenomear[] = [];
    if (await naBase(gravada.nomeNormalizado)) avisos.push('MMO_NOME_ANTIGO_NA_BASE');
    if (nivel === 'marca' && (await naBase(formaNova))) avisos.push('MMO_NOME_NOVO_NA_BASE');
    return avisos;
  }

  /** RN-10-017 e RN-10-019 [INVIOLÁVEL]. A rota que chama exige dono. */
  arquivar(contexto: ContextoDeEmpresa, nivel: string, id: string): Promise<LinhaDoCatalogo> {
    return this.mudarArquivado(contexto, nivel, id, true);
  }

  /** RN-10-017 e RN-10-019 [INVIOLÁVEL]. A rota que chama exige dono. */
  desarquivar(contexto: ContextoDeEmpresa, nivel: string, id: string): Promise<LinhaDoCatalogo> {
    return this.mudarArquivado(contexto, nivel, id, false);
  }

  /** Repetir o pedido não grava nem audita de novo. Filho e veículo não são tocados. */
  private mudarArquivado(
    contexto: ContextoDeEmpresa,
    nivel: string,
    id: string,
    arquivado: boolean,
  ): Promise<LinhaDoCatalogo> {
    const doNivel = nivelDaRota(nivel);
    exigirId(id);
    return this.unidade.emTransacao(contexto, async (conexao, transacao) => {
      const { empresaId } = transacao;
      const gravada = await this.repositorio.travar(conexao, empresaId, doNivel, id);
      if (gravada === null) throw naoEncontrado();
      if (gravada.arquivado !== arquivado) {
        await this.repositorio.marcarArquivado(conexao, empresaId, doNivel, id, arquivado);
        await transacao.auditar({
          entidade: ENTIDADES[doNivel],
          entidadeId: id,
          acao: arquivado ? 'ARQUIVAR' : 'DESARQUIVAR',
          requisito: 'RN-10-019',
          antes: { arquivado: gravada.arquivado },
          depois: { arquivado },
        });
      }
      return { id: gravada.id, nome: gravada.nome, arquivado };
    });
  }

  /**
   * Dentro da transação de quem chama (o veículo). Acha ou cria, nível a nível, de cima para
   * baixo. Devolve só identificador de linha da oficina (RN-10-003 [INVIOLÁVEL]).
   *
   * A ordem é sempre marca, modelo, motorização. Quem chama resolve UM trio por transação: é a
   * ordem igual em todas as gravações que evita duas se esperarem em cruz, e um segundo trio na
   * mesma transação a quebraria.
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
   * Um laço de até `TENTATIVAS_DE_ACHAR_OU_CRIAR` voltas. Cada volta:
   * 1. lê a linha pela forma normalizada, arquivada ou não. Achou: devolve a dela (RN-10-009,
   *    RN-10-019);
   * 2. não achou: grava com `on conflict do nothing`. Voltou linha: audita a criação e devolve a
   *    criada;
   * 3. não voltou linha — o índice único tinha o nome na hora da gravação (RN-10-010): começa
   *    outra volta, que relê.
   * O nome gravado é a grafia da base, se a base tem essa forma naquele nível; senão, o digitado.
   * A base é consultada uma vez, na primeira volta que precisar gravar.
   *
   * Se a releitura não acha linha com a forma, a volta seguinte tenta gravar de novo. Esgotadas
   * as voltas, LANÇA: a gravação de quem chamou falha inteira, e nenhum identificador nulo sai
   * daqui.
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
    let nome: string | undefined;
    for (let volta = 0; volta < TENTATIVAS_DE_ACHAR_OU_CRIAR; volta += 1) {
      const existente = await this.repositorio.acharPelaForma(
        conexao,
        empresaId,
        nivel,
        paiId,
        forma,
      );
      if (existente !== null) return existente.id;

      if (nome === undefined) {
        // A função da base põe o nome idêntico primeiro; com limite 1, ou vem ele ou vem um que
        // só contém o termo — e este não é adoção.
        const daBase = naBase === null ? undefined : (await naBase())[0];
        nome = daBase?.nomeNormalizado === forma ? daBase.nome : digitado.nome;
      }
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
    }
    throw new Error(
      `${nivel}: em ${TENTATIVAS_DE_ACHAR_OU_CRIAR} voltas o índice único recusou a gravação e a ` +
        'releitura não achou a linha',
    );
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
