/**
 * As entradas da barra lateral (ADR-0023, `telas-e-navegacao.md`).
 *
 * O mapa de telas lista Início, OS, Clientes, Veículos, Catálogo, Shaken e Configuração. AQUI SÓ
 * ENTRA O QUE TEM TELA. Entrada visível e desabilitada para módulo que não existe seria a barra
 * prometendo, todo dia, o que o balcão não pode abrir — e obrigaria a decidir agora, para tela que
 * ainda não foi desenhada, quais delas o mecânico vê (ADR-0020). Cada sessão que entregar uma
 * tela acrescenta a linha dela aqui, na ordem do mapa; `barra-lateral.spec.tsx` reprova entrada
 * que aponte para página inexistente.
 */
import type { ChaveDeTexto } from '../i18n/dicionario-pt';

export interface EntradaDaBarra {
  readonly chave: ChaveDeTexto;
  /** O endereço da tela. Tem de existir como página. */
  readonly destino: string;
}

/** O endereço da tela de clientes: a entrada da barra e a própria tela usam o mesmo. */
export const TELA_DE_CLIENTES = '/clientes';

export const TELA_DE_VEICULOS = '/veiculos';

export const ENTRADAS_DA_BARRA: readonly EntradaDaBarra[] = [
  { chave: 'navegacao.clientes', destino: TELA_DE_CLIENTES },
  { chave: 'navegacao.veiculos', destino: TELA_DE_VEICULOS },
];
