/**
 * Código de erro da API → chave de texto do dicionário (RG-008).
 *
 * A API não manda texto: manda um código estável, e a interface o traduz. Código que a tela não
 * conhece cai num texto genérico — o código cru nunca aparece no balcão (RG-010).
 *
 * `texto-do-codigo.spec.ts` lê o backend e reprova código de segurança, de cliente, de veículo, de
 * marcas e modelos ou genérico que exista lá e não esteja aqui, e código daqui que lá não exista
 * mais. Módulo novo acrescenta o prefixo dele naquele teste ANTES de a tela dele existir: é a rede
 * que acusa o texto esquecido.
 */
import type { ChaveDeTexto } from '../i18n/dicionario-pt';

export const CHAVE_DE_CODIGO_DESCONHECIDO = 'erro.desconhecido' satisfies ChaveDeTexto;

const CHAVES = {
  // Cadastro de cliente (DOC-02).
  CLI_NOME_OBRIGATORIO: 'erro.cliente.nome-obrigatorio',
  CLI_NOME_SO_SEPARADOR: 'erro.cliente.nome-so-separador',
  CLI_TELEFONE_SO_SEPARADOR: 'erro.cliente.telefone-so-separador',
  CLI_NAO_ENCONTRADO: 'erro.cliente.nao-encontrado',
  // Cadastro de veículo (DOC-03).
  VEI_PLACA_OBRIGATORIA: 'erro.veiculo.placa-obrigatoria',
  VEI_PLACA_SO_SEPARADOR: 'erro.veiculo.placa-so-separador',
  VEI_PLACA_REPETIDA: 'erro.veiculo.placa-repetida',
  VEI_PLACA_DE_ARQUIVADO: 'erro.veiculo.placa-de-arquivado',
  VEI_MODELO_OBRIGATORIO: 'erro.veiculo.modelo-obrigatorio',
  VEI_CLIENTE_OBRIGATORIO: 'erro.veiculo.cliente-obrigatorio',
  VEI_CLIENTE_NAO_ENCONTRADO: 'erro.veiculo.cliente-nao-encontrado',
  VEI_CLIENTE_ARQUIVADO: 'erro.veiculo.cliente-arquivado',
  VEI_ANO_INVALIDO: 'erro.veiculo.ano-invalido',
  VEI_QUILOMETRAGEM_INVALIDA: 'erro.veiculo.quilometragem-invalida',
  VEI_VENCIMENTO_INVALIDO: 'erro.veiculo.vencimento-invalido',
  VEI_NAO_ENCONTRADO: 'erro.veiculo.nao-encontrado',
  // Avisos, que não bloqueiam (RN-03-005, RN-03-009).
  VEI_PLACA_NAO_PARECE_JAPONESA: 'aviso.veiculo.placa-nao-parece-japonesa',
  VEI_QUILOMETRAGEM_MENOR: 'aviso.veiculo.quilometragem-menor',
  // Marcas, modelos e motorizações (DOC-10).
  MMO_MARCA_OBRIGATORIA: 'erro.catalogo.marca-obrigatoria',
  MMO_MODELO_OBRIGATORIO: 'erro.catalogo.modelo-obrigatorio',
  MMO_NOME_OBRIGATORIO: 'erro.catalogo.nome-obrigatorio',
  MMO_NOME_SO_SEPARADOR: 'erro.catalogo.nome-so-separador',
  MMO_NAO_ENCONTRADO: 'erro.catalogo.nao-encontrado',
  MMO_NOME_REPETIDO: 'erro.catalogo.nome-repetido',
  MMO_NOME_DE_ARQUIVADO: 'erro.catalogo.nome-de-arquivado',
  MMO_LINHA_ARQUIVADA: 'erro.catalogo.linha-arquivada',
  // Avisos do renomear, que não bloqueiam (ADR-0035).
  MMO_NOME_ANTIGO_NA_BASE: 'aviso.catalogo.nome-antigo-na-base',
  MMO_NOME_NOVO_NA_BASE: 'aviso.catalogo.nome-novo-na-base',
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
