/**
 * Código de erro da API → chave de texto do dicionário (RG-008).
 *
 * A API não manda texto: manda um código estável, e a interface o traduz. Código que a tela não
 * conhece cai num texto genérico — o código cru nunca aparece no balcão (RG-010).
 *
 * `texto-do-codigo.spec.ts` lê o backend e reprova código de segurança, de cliente ou genérico que
 * exista lá e não esteja aqui, e código daqui que lá não exista mais. Módulo novo com tela nova acrescenta o prefixo dele naquele teste.
 */
import type { ChaveDeTexto } from '../i18n/dicionario-pt';

export const CHAVE_DE_CODIGO_DESCONHECIDO = 'erro.desconhecido' satisfies ChaveDeTexto;

const CHAVES = {
  // Cadastro de cliente (DOC-02).
  CLI_NOME_OBRIGATORIO: 'erro.cliente.nome-obrigatorio',
  CLI_NOME_SO_SEPARADOR: 'erro.cliente.nome-so-separador',
  CLI_TELEFONE_SO_SEPARADOR: 'erro.cliente.telefone-so-separador',
  CLI_NAO_ENCONTRADO: 'erro.cliente.nao-encontrado',
  // Guarda de acesso (RG-016) e cadastro de usuário.
  SEG_SEM_PERMISSAO: 'erro.sem-permissao',
  SEG_NAO_AUTENTICADO: 'erro.sessao-encerrada',
  // ADR-0026: a sessão do navegador não é mais a da aba. Para quem lê, a sessão terminou.
  SEG_SESSAO_NAO_CONFERE: 'erro.sessao-encerrada',
  SEG_PAPEL_INVALIDO: 'erro.papel-invalido',
  SEG_ORIGEM_RECUSADA: 'erro.origem-recusada',
  SEG_CREDENCIAIS_INVALIDAS: 'entrar.erro.recusada',
  SEG_SENHA_CURTA: 'erro.senha-curta',
  SEG_CADASTRO_RECUSADO: 'erro.cadastro-recusado',
  // Genéricos, pela situação da resposta.
  API_DADO_INVALIDO: 'erro.dado-invalido',
  API_NAO_AUTENTICADO: 'erro.sessao-encerrada',
  API_SEM_PERMISSAO: 'erro.sem-permissao',
  API_NAO_ENCONTRADO: 'erro.nao-encontrado',
  API_CONFLITO: 'erro.conflito',
  API_CORPO_GRANDE_DEMAIS: 'erro.grande-demais',
  API_TIPO_NAO_ACEITO: 'erro.requisicao-recusada',
  API_REGRA_VIOLADA: 'erro.requisicao-recusada',
  API_LIMITE_DE_REQUISICOES: 'erro.muitos-pedidos',
  API_REQUISICAO_RECUSADA: 'erro.requisicao-recusada',
  API_ERRO_INTERNO: 'erro.indisponivel',
} as const satisfies Record<string, ChaveDeTexto>;

export const CODIGOS_COM_TEXTO: readonly string[] = Object.keys(CHAVES);

/** A chave do texto de um código. `hasOwn`: `toString` e `constructor` não são código. */
export function chaveDoCodigo(codigo: string): ChaveDeTexto {
  return Object.hasOwn(CHAVES, codigo)
    ? CHAVES[codigo as keyof typeof CHAVES]
    : CHAVE_DE_CODIGO_DESCONHECIDO;
}
