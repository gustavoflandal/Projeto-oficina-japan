/**
 * Classes das telas de cliente. ADR-0023: o balcão primeiro — tela grande, teclado, colunas. As
 * classes sem prefixo são o que sobra no celular, que funciona sem ter sido otimizado.
 *
 * Alvo de clique de pelo menos 48 px, texto grande, foco visível.
 *
 * [PREMISSA: o produto ainda não tem paleta nem tipografia (LACUNA-010); são as cores do chassi]
 */
export const PAGINA = 'min-h-dvh bg-nevoa px-4 py-6 sm:py-10';
export const COLUNA = 'mx-auto w-full max-w-2xl';
export const CARTAO = 'rounded-xl bg-white p-5 shadow-sm lg:p-8';
export const TITULO = 'text-3xl font-semibold text-petroleo';

export const ROTULO = 'block text-base font-medium text-tinta';
export const CAMPO =
  'mt-2 block min-h-12 w-full rounded-lg border-2 border-tinta/30 bg-white px-4 text-lg ' +
  'text-tinta focus:border-petroleo focus:outline-none focus:ring-2 focus:ring-petroleo/40';
export const CAMPO_COM_ERRO =
  'mt-2 block min-h-12 w-full rounded-lg border-2 border-alerta bg-white px-4 text-lg ' +
  'text-tinta focus:border-alerta focus:outline-none focus:ring-2 focus:ring-alerta/40';
export const AREA_DE_TEXTO = 'py-3 leading-relaxed';
export const ERRO_DO_CAMPO = 'mt-2 text-base font-medium text-alerta';

export const BOTAO_PRINCIPAL =
  'flex min-h-12 w-full items-center justify-center whitespace-nowrap rounded-lg bg-petroleo ' +
  'px-6 text-lg font-semibold text-white hover:bg-petroleo/90 focus:outline-none focus:ring-4 ' +
  'focus:ring-ambar disabled:opacity-70 sm:w-auto';
export const BOTAO_SECUNDARIO =
  'flex min-h-12 w-full items-center justify-center whitespace-nowrap rounded-lg border-2 ' +
  'border-petroleo bg-white px-6 text-lg font-semibold text-petroleo hover:bg-nevoa ' +
  'focus:outline-none focus:ring-4 focus:ring-ambar disabled:opacity-70 sm:w-auto';

/** Aviso que não é erro: fundo âmbar, e sempre com o texto dizendo o que é (RG-011). */
export const AVISO =
  'rounded-lg border-l-4 border-ambar bg-ambar/15 px-4 py-3 text-base text-tinta';
export const ALERTA =
  'rounded-lg border-l-4 border-alerta bg-alerta/10 px-4 py-3 text-base font-medium text-alerta';
/** Marca de estado em texto, com borda: lê-se sem depender de cor (RG-011). */
export const MARCA =
  'inline-block rounded border-2 border-tinta/50 px-2 py-0.5 text-sm font-semibold text-tinta';

/** As três colunas da lista no balcão: nome, telefone e veículos. */
export const COLUNAS_DA_LISTA = 'md:grid md:grid-cols-[minmax(0,1fr)_14rem_10rem] md:gap-6';
