/**
 * Configuração do servidor, lida das variáveis de ambiente.
 *
 * Configuração ausente ou inválida derruba a subida. Não há valor padrão silencioso: toda
 * variável é obrigatória. A mensagem de erro nomeia a variável e nunca repete o valor recebido,
 * que pode ser uma credencial.
 *
 * Há duas cargas, por privilégio mínimo: a da API e a do migrador. Só a do migrador conhece a
 * credencial do papel dono e as senhas dos papéis. Não as junte.
 */
import { z } from 'zod';

export const AMBIENTES = ['local', 'producao'] as const;
export type Ambiente = (typeof AMBIENTES)[number];

export interface Configuracao {
  /** Conexão do papel da aplicação (oficina_app). */
  readonly bancoUrl: string;
  readonly porta: number;
  /** Segredo que assina o token de acesso. Mínimo de 32 caracteres. */
  readonly segredoDoToken: string;
  readonly ambiente: Ambiente;
  /**
   * A origem em que o navegador vê o sistema — o endereço do frontend —, escrita como o navegador
   * a manda no cabeçalho `Origin`. Pedido que traz outra origem é recusado pela guarda.
   */
  readonly origemPublica: string;
  /**
   * Se o cookie de sessão sai com `Secure`. Só o ambiente `local`, que roda em http, o tira. É
   * daqui que a decisão sai: o código que escreve o cookie não lê ambiente nenhum.
   */
  readonly cookieSeguro: boolean;
  /**
   * Teto absoluto da sessão, em segundos, contado da entrada (ADR-0021). Passado dele a renovação
   * é recusada e o usuário entra de novo. Vem de OFICINA_SESSAO_TETO_HORAS.
   */
  readonly tetoDaSessaoSegundos: number;
}

export interface ConfiguracaoDeMigracao {
  /** Conexão do papel dono do banco. */
  readonly bancoUrlMigracao: string;
  /** Senha que o migrador dá ao papel oficina_app. */
  readonly appSenha: string;
  /** Senha que o migrador dá ao papel oficina_worker. */
  readonly workerSenha: string;
}

export const CONFIGURACAO = Symbol('CONFIGURACAO');

export class ErroDeConfiguracao extends Error {
  constructor(readonly problemas: readonly string[]) {
    super(`Configuração inválida: ${problemas.join('; ')}`);
    this.name = 'ErroDeConfiguracao';
  }
}

/** Mensagem de uma variável: "ausente" quando não veio, senão o que se esperava dela. */
const exige = (esperado: string) => ({
  error: (problema: { input?: unknown }) => (problema.input === undefined ? 'ausente' : esperado),
});

function ehEnderecoPostgres(valor: string): boolean {
  return URL.canParse(valor) && ['postgres:', 'postgresql:'].includes(new URL(valor).protocol);
}

function ehPorta(valor: string): boolean {
  return /^\d+$/.test(valor) && Number(valor) >= 1 && Number(valor) <= 65535;
}

const enderecoPostgres = () => {
  const regra = exige('deve ser um endereço postgres: ou postgresql:');
  return z.string(regra).refine(ehEnderecoPostgres, regra);
};

const regraDaPorta = exige('deve ser um número inteiro entre 1 e 65535');
const regraDoSegredo = exige('deve ter ao menos 32 caracteres');

const senhaDePapel = () => z.string(exige('deve ser um texto'));

const regraDoTeto = exige('deve ser um número inteiro de horas entre 1 e 24');

/** Só dígitos, sem sinal, sem zero à esquerda: `012`, `1e1` e `0x0c` não são horas. */
function ehTetoEmHoras(valor: string): boolean {
  return /^[1-9]\d?$/.test(valor) && Number(valor) <= 24;
}

const regraDaOrigem = exige('deve ser só a origem do sistema, como https://oficina.example');

/** A origem como o navegador a escreve, ou null se o valor traz mais que uma origem. */
function origemDe(valor: string): string | null {
  if (!URL.canParse(valor)) return null;
  const url = new URL(valor);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '') return null;
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') return null;
  if (/[?#,\s]/.test(valor)) return null;
  return url.origin;
}

/** Vale para as duas cargas. RG-004 [INVIOLÁVEL]: JST também fora do compose e dos testes. */
const comum = z.object({
  TZ: z.literal('Asia/Tokyo', exige('deve ser Asia/Tokyo')),
});

const esquemaDaApi = comum.extend({
  OFICINA_AMBIENTE: z.enum(AMBIENTES, exige(`deve ser um de: ${AMBIENTES.join(', ')}`)),
  OFICINA_PORTA: z.string(regraDaPorta).refine(ehPorta, regraDaPorta).transform(Number),
  BANCO_URL: enderecoPostgres(),
  SEGREDO_DO_TOKEN: z.string(regraDoSegredo).min(32, regraDoSegredo),
  OFICINA_ORIGEM_PUBLICA: z
    .string(regraDaOrigem)
    .refine((valor) => origemDe(valor) !== null, regraDaOrigem),
  OFICINA_SESSAO_TETO_HORAS: z
    .string(regraDoTeto)
    .refine(ehTetoEmHoras, regraDoTeto)
    .transform(Number),
});

const esquemaDeMigracao = comum.extend({
  BANCO_URL_MIGRACAO: enderecoPostgres(),
  OFICINA_APP_SENHA: senhaDePapel(),
  OFICINA_WORKER_SENHA: senhaDePapel(),
});

/**
 * O TZ não é aparado porque o Node lê a variável como ela está, e um fuso com espaço sobrando
 * não é Asia/Tokyo. Senha não é aparada porque o espaço pode fazer parte dela.
 */
const SEM_APARAR = ['TZ', 'OFICINA_APP_SENHA', 'OFICINA_WORKER_SENHA'];

/** Valor em branco conta como ausente. */
function semBrancos(fonte: NodeJS.ProcessEnv): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(fonte).map(([nome, valor]) => {
      const aparado = valor?.trim();
      if (!aparado) return [nome, undefined];
      return [nome, SEM_APARAR.includes(nome) ? valor : aparado];
    }),
  );
}

function validar<T extends z.ZodType>(esquema: T, fonte: NodeJS.ProcessEnv): z.output<T> {
  const lido = esquema.safeParse(semBrancos(fonte));
  if (!lido.success) {
    throw new ErroDeConfiguracao(
      lido.error.issues.map((problema) => `${String(problema.path[0])} ${problema.message}`),
    );
  }
  return lido.data;
}

/** Configuração da API. */
export function carregarConfiguracao(fonte: NodeJS.ProcessEnv): Configuracao {
  const lido = validar(esquemaDaApi, fonte);
  const origemPublica = origemDe(lido.OFICINA_ORIGEM_PUBLICA);
  if (origemPublica === null) throw new Error('A origem pública passou da validação sem origem');
  const cookieSeguro = lido.OFICINA_AMBIENTE !== 'local';
  // Cookie com Secure não é aceito pelo navegador numa página http. A API subiria, a entrada
  // responderia 200 e ninguém ficaria dentro, sem nenhuma pista. Cai aqui, na subida.
  if (cookieSeguro && !origemPublica.startsWith('https://')) {
    throw new ErroDeConfiguracao([
      `OFICINA_ORIGEM_PUBLICA deve ser https quando OFICINA_AMBIENTE é ${lido.OFICINA_AMBIENTE}`,
    ]);
  }
  return Object.freeze({
    bancoUrl: lido.BANCO_URL,
    porta: lido.OFICINA_PORTA,
    segredoDoToken: lido.SEGREDO_DO_TOKEN,
    ambiente: lido.OFICINA_AMBIENTE,
    origemPublica,
    cookieSeguro,
    tetoDaSessaoSegundos: lido.OFICINA_SESSAO_TETO_HORAS * 60 * 60,
  });
}

/** Configuração do migrador, e só dele. */
export function carregarConfiguracaoDeMigracao(fonte: NodeJS.ProcessEnv): ConfiguracaoDeMigracao {
  const lido = validar(esquemaDeMigracao, fonte);
  return Object.freeze({
    bancoUrlMigracao: lido.BANCO_URL_MIGRACAO,
    appSenha: lido.OFICINA_APP_SENHA,
    workerSenha: lido.OFICINA_WORKER_SENHA,
  });
}

/**
 * Os valores do processo que não podem aparecer em log em hipótese alguma (RG-015): o segredo do
 * token e a senha do endereço do banco, como veio e decodificada.
 */
export function segredosDa(configuracao: Configuracao): string[] {
  const senhaDoBanco = new URL(configuracao.bancoUrl).password;
  return [configuracao.segredoDoToken, senhaDoBanco, decodeURIComponent(senhaDoBanco)].filter(
    (segredo) => segredo !== '',
  );
}
