/**
 * Configuração do servidor, lida das variáveis de ambiente.
 *
 * Configuração ausente ou inválida derruba a subida. Não há valor padrão silencioso: toda
 * variável é obrigatória. A mensagem de erro nomeia a variável e nunca repete o valor recebido,
 * que pode ser uma credencial.
 *
 * OFICINA_APP_SENHA e OFICINA_WORKER_SENHA ficam de fora de propósito: só o migrador usa as
 * senhas dos papéis, e ele as lê direto do ambiente.
 */
import { z } from 'zod';

export const AMBIENTES = ['local', 'producao'] as const;
export type Ambiente = (typeof AMBIENTES)[number];

export interface Configuracao {
  /** Conexão do papel da aplicação (oficina_app). */
  readonly bancoUrl: string;
  /** Conexão do papel dono do banco, usada só pelo migrador. */
  readonly bancoUrlMigracao: string;
  readonly porta: number;
  /** Segredo que assina o token de acesso. Mínimo de 32 caracteres. */
  readonly segredoDoToken: string;
  readonly ambiente: Ambiente;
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

const esquema = z.object({
  // RG-004 [INVIOLÁVEL]: data operacional em JST, também fora do compose e dos testes.
  TZ: z.literal('Asia/Tokyo', exige('deve ser Asia/Tokyo')),
  OFICINA_AMBIENTE: z.enum(AMBIENTES, exige(`deve ser um de: ${AMBIENTES.join(', ')}`)),
  OFICINA_PORTA: z.string(regraDaPorta).refine(ehPorta, regraDaPorta).transform(Number),
  BANCO_URL: enderecoPostgres(),
  BANCO_URL_MIGRACAO: enderecoPostgres(),
  SEGREDO_DO_TOKEN: z.string(regraDoSegredo).min(32, regraDoSegredo),
});

/**
 * Valor em branco conta como ausente. O TZ não é aparado: o Node lê a variável como ela está,
 * e um fuso com espaço sobrando não é Asia/Tokyo.
 */
function semBrancos(fonte: NodeJS.ProcessEnv): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(fonte).map(([nome, valor]) => {
      const aparado = valor?.trim();
      if (!aparado) return [nome, undefined];
      return [nome, nome === 'TZ' ? valor : aparado];
    }),
  );
}

export function carregarConfiguracao(fonte: NodeJS.ProcessEnv): Configuracao {
  const lido = esquema.safeParse(semBrancos(fonte));
  if (!lido.success) {
    throw new ErroDeConfiguracao(
      lido.error.issues.map((problema) => `${String(problema.path[0])} ${problema.message}`),
    );
  }
  return Object.freeze({
    bancoUrl: lido.data.BANCO_URL,
    bancoUrlMigracao: lido.data.BANCO_URL_MIGRACAO,
    porta: lido.data.OFICINA_PORTA,
    segredoDoToken: lido.data.SEGREDO_DO_TOKEN,
    ambiente: lido.data.OFICINA_AMBIENTE,
  });
}
