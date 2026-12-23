/**
 * Guarda global: aplica a declaração de acesso de cada rota. Copiado do chassi (ADR-0012), sem
 * filial e sem sessão, que aqui não existem.
 *
 * RG-016 [INVIOLÁVEL]. Nega por omissão: rota sem declaração nunca é atendida. Em rota
 * autenticada, resolve o acesso a partir do token e o põe na requisição; é dele que sai o contexto
 * de oficina (RG-001).
 *
 * ADR-0020: em toda rota autenticada a guarda lê o papel do usuário NO BANCO, a cada pedido. O
 * papel nunca vem do token: papel dentro do token ficaria velho, e tirar o acesso de alguém só
 * valeria quando o token vencesse. A leitura sustenta RN-02-009 e RN-03-011 [INVIOLÁVEL].
 *
 * O que a leitura decide:
 * - usuário que não está na oficina do token (registro removido, ou escondido pela RLS): 401, o
 *   mesmo de um token inválido, em toda rota autenticada, exija ela papel ou não;
 * - papel que não alcança o mínimo que a rota exige, ou valor que não é papel: 403;
 * - consulta que falha: a falha segue como falha (500). Nunca vira permissão, e nunca vira "sem
 *   papel" — erro lido como ausência seria recusa silenciosa escondendo um defeito.
 *
 * De onde o token vem (ADR-0021): do cookie de sessão, e de mais lugar nenhum. O cabeçalho de
 * autorização não é lido. Token aceito no cabeçalho poderia ser usado de qualquer origem, sem
 * cookie e sem `SameSite` no caminho, e nada em produção o manda assim.
 *
 * Origem do pedido. Com a sessão em cookie, o navegador manda a credencial sozinho, inclusive em
 * pedido disparado por outra página. Por isso, antes de qualquer outra coisa — antes de ler a
 * declaração, o token ou o banco —, pedido que traz `Origin` diferente da origem do sistema é
 * recusado, em TODA rota, pública ou não. Rota nova já nasce coberta; não há o que lembrar.
 * - Pedido sem `Origin` passa: navegador manda `Origin` em todo POST que sai de outra origem, e o
 *   cookie é `SameSite=Strict`. Quem não manda `Origin` não é página de terceiro.
 * - A API não é chamada pelo navegador, e sim pelo servidor do frontend, que confere a origem
 *   primeiro e repassa o cabeçalho. Esta conferência é a segunda, para o dia em que a primeira
 *   falhar ou alguém expuser a API direto.
 * - Isto NÃO é freio de tentativas. Quem monta o pedido fora do navegador escreve o `Origin` que
 *   quiser, ou nenhum. A LACUNA-014 continua aberta.
 *
 * A marca da sessão (ADR-0026). Em rota autenticada, pedido que GRAVA — todo método que não é
 * `GET` nem `HEAD` — tem de trazer no cabeçalho a marca da sessão de que a página acha que é, e
 * ela tem de ser a do cookie que veio junto. Sem cabeçalho, ou com marca de outra sessão: 401
 * `SEG_SESSAO_NAO_CONFERE`, e o corpo da rota não roda. É o que impede a aba esquecida de gravar,
 * com o cookie de quem entrou depois, o que foi digitado na sessão de antes — o furo é entre
 * oficinas, e a RLS não o vê, porque o pedido chega com credencial válida.
 * - A marca e o acesso saem de UMA leitura do mesmo cookie. Não há janela entre conferir e
 *   gravar: a decisão é deste pedido, sobre o cookie deste pedido.
 * - A marca só recusa. Não autoriza nada: é conferida DEPOIS de o token valer, e o papel é lido no
 *   banco em seguida, como sempre. Não há caminho em que ela dispense cookie ou papel.
 * - É 401 e não outro número de propósito: para a página é "a sessão desta aba acabou", e toda
 *   tela já trata 401 mostrando a entrada sem perder o que foi digitado. Código próprio, para o
 *   registro distinguir de cookie inválido.
 * - Rota pública não tem sessão, logo não tem marca a conferir.
 *
 * [DEBITO: revogação de token — sessão de endurecimento da entrada. A guarda consulta o banco, mas
 *  só o papel: token emitido segue valendo, e sendo renovável até o teto da sessão, para usuário
 *  que continua cadastrado, e oficina inadimplente não é bloqueada aqui. É a metade aberta da
 *  LACUNA-017; revogação e bloqueio na hora usam este mesmo caminho — antes da ASS-1]
 */
import { CanActivate, ExecutionContext, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { UnidadeDeTrabalho, VARIAVEL_DE_EMPRESA } from '../banco/unidade-de-trabalho';
import { ErroDeNegocio } from '../comum/erro';
import { CONFIGURACAO, Configuracao } from '../config/configuracao';
import { lerCookieDeSessao } from './cookie-de-sessao';
import {
  contextoDoAcesso,
  declaracaoDeAcesso,
  ehPapel,
  papelSatisfaz,
  RequisicaoComAcesso,
} from './declaracoes';
import {
  CABECALHO_DA_MARCA_DE_SESSAO,
  exigeMarcaDeSessao,
  marcaConfere,
  marcaDaSessao,
} from './marca-de-sessao';
import { Acesso, lerSessaoDoToken } from './token';

/**
 * RG-016 [INVIOLÁVEL]: declaração de acesso por rota, papel lido do banco a cada pedido, consulta
 * que falha é falha. Toda recusa daqui é dela. RG-001, o isolamento entre oficinas, é outra regra:
 * é a que faz a leitura do papel rodar debaixo do contexto.
 */
const REQUISITO = 'RG-016';

/**
 * [PREMISSA: a recusa pela marca da sessão cita RG-001. O DOC-00 não tem ID para o ADR-0026; o que
 *  a marca protege é a atribuição do trabalho à oficina certa, que é o assunto da RG-001. Mesma
 *  saída da LACUNA-015 para os erros da entrada. O ID só aparece no registro de execução]
 */
const REQUISITO_DA_MARCA = 'RG-001';

/**
 * Uma linha sempre, com ou sem usuário: o contexto em que a consulta rodou e, debaixo da RLS, o
 * papel do usuário (usuário de outra oficina não é achado).
 *
 * O que cada parte segura, medido em guarda-de-acesso.spec.ts — nenhuma promete mais que isto:
 * - A política RLS da tabela faz a consulta falhar sem contexto. É a defesa principal (RG-001).
 * - A primeira coluna lê a variável na forma estrita, sem o segundo argumento (`missing_ok`).
 *   Numa conexão que NUNCA recebeu contexto ela faz a consulta falhar no banco mesmo sem a RLS.
 *   Só isso: numa conexão que já teve contexto, a variável volta como texto vazio, sem erro.
 * - Esse caso, e o de contexto de outra oficina, quem pega é a conferência em `lerPapel`, que
 *   compara a coluna com a oficina do token e lança. A coluna existe para alimentar a conferência.
 *
 * RG-016: nas três a saída é falha (500), nunca recusa. Com `missing_ok` a primeira deixaria de
 * ser falha do banco.
 */
const LER_PAPEL = `select current_setting('${VARIAVEL_DE_EMPRESA}') as empresa_do_contexto,
        (select u.papel from plataforma.usuario u where u.id = $1) as papel`;

/**
 * O token do pedido, ou texto vazio — que nenhuma leitura de token aceita. Só o cookie de sessão;
 * repetido, não vale nenhum (ver `lerCookieDeSessao`).
 */
function tokenDoPedido(requisicao: RequisicaoComAcesso): string {
  return lerCookieDeSessao(requisicao.headers.cookie) ?? '';
}

@Injectable()
export class GuardaDeAcesso implements CanActivate {
  constructor(
    @Inject(CONFIGURACAO) private readonly config: Configuracao,
    @Inject(UnidadeDeTrabalho) private readonly unidade: UnidadeDeTrabalho,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const requisicao = contexto.switchToHttp().getRequest<RequisicaoComAcesso>();
    // Primeiro de tudo. Comparação exata com a origem da configuração: sem lista, sem curinga,
    // sem "termina com". O valor recebido não vai para o erro nem para o registro.
    const origem = requisicao.headers.origin;
    if (origem !== undefined && origem !== this.config.origemPublica) {
      throw new ErroDeNegocio('SEG_ORIGEM_RECUSADA', REQUISITO, { status: HttpStatus.FORBIDDEN });
    }

    // Só vale declaração que nasceu em @Autenticada ou @Publica; metadado posto por outro caminho
    // é rota sem declaração.
    const declaracao = declaracaoDeAcesso(contexto.getHandler());
    if (declaracao === undefined) {
      throw new ErroDeNegocio('SEG_SEM_PERMISSAO', REQUISITO, { status: HttpStatus.FORBIDDEN });
    }
    if (declaracao.tipo === 'PUBLICA') return true;

    // Uma leitura só: o acesso e o início da sessão saem do mesmo token (ADR-0026).
    const sessao = lerSessaoDoToken(tokenDoPedido(requisicao), this.config.segredoDoToken);
    if (sessao === null) {
      throw new ErroDeNegocio('SEG_NAO_AUTENTICADO', REQUISITO, {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    const { acesso } = sessao;

    // ADR-0026. Negar por omissão: quem grava diz de que sessão é, e tem de ser a deste cookie.
    // O valor recebido não vai para o erro nem para o registro.
    if (
      exigeMarcaDeSessao(requisicao.method) &&
      !marcaConfere(
        requisicao.headers[CABECALHO_DA_MARCA_DE_SESSAO],
        marcaDaSessao(sessao, this.config.segredoDoToken),
      )
    ) {
      throw new ErroDeNegocio('SEG_SESSAO_NAO_CONFERE', REQUISITO_DA_MARCA, {
        status: HttpStatus.UNAUTHORIZED,
      });
    }

    // Sem try/catch de propósito: consulta que falha rejeita a guarda e o pedido não é atendido.
    const papel = await this.lerPapel(acesso);
    if (papel === null) {
      throw new ErroDeNegocio('SEG_NAO_AUTENTICADO', REQUISITO, {
        status: HttpStatus.UNAUTHORIZED,
      });
    }
    // Valor que não é papel não passa nem em rota sem exigência: a restrição do banco não deixa
    // gravá-lo, e a guarda não depende dela.
    if (!ehPapel(papel)) {
      throw new ErroDeNegocio('SEG_SEM_PERMISSAO', REQUISITO, { status: HttpStatus.FORBIDDEN });
    }
    // Papel mínimo: o dono satisfaz qualquer exigência (ADR-0020).
    if (declaracao.exigePapel !== undefined && !papelSatisfaz(papel, declaracao.exigePapel)) {
      throw new ErroDeNegocio('SEG_SEM_PERMISSAO', REQUISITO, { status: HttpStatus.FORBIDDEN });
    }
    requisicao.acesso = acesso;
    return true;
  }

  /**
   * O papel gravado, ou null se o usuário não está na oficina do token.
   *
   * Dentro da unidade de trabalho, com o contexto do próprio token, e como texto, sem nome de
   * instrução preparada (proibição 13 do DOC-00 §7 [INVIOLÁVEL]): instrução nomeada guarda o plano
   * na conexão e, reexecutada sem contexto, pode devolver zero linhas sem erro.
   */
  private lerPapel(acesso: Acesso): Promise<unknown> {
    return this.unidade.emTransacao(contextoDoAcesso(acesso), async (cliente) => {
      const { rows } = await cliente.query<{ empresa_do_contexto: string; papel: unknown }>(
        LER_PAPEL,
        [acesso.usuarioId],
      );
      const linha = rows[0];
      // Defeito, não recusa: papel lido debaixo de outro contexto não é o papel deste usuário.
      if (linha === undefined || linha.empresa_do_contexto !== acesso.empresaId) {
        throw new Error('A leitura do papel rodou fora do contexto de oficina do token');
      }
      return linha.papel;
    });
  }
}
