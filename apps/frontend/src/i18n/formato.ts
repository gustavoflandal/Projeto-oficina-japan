/**
 * Formatação de iene e de data. Tudo que a tela mostra de dinheiro e de dia passa por aqui.
 *
 * Nada aqui usa o fuso nem a localidade do navegador: o separador sai do idioma do usuário e o
 * dia sai de Tóquio.
 */
import { exigirIdioma, type Idioma } from './idioma';

const SEPARADOR_DE_MILHAR: Readonly<Record<Idioma, string>> = { pt: '.' };

/**
 * RG-002 e RG-003 [INVIOLÁVEL]: iene é inteiro e não tem centavo.
 *
 * Valor não inteiro lança. Não arredonda: um valor quebrado que chega até aqui é erro de quem
 * calculou, e arredondar na tela esconderia a diferença entre o que se mostra e o que se cobra.
 * Inteiro fora da faixa exata do número também lança, porque já perdeu unidades no caminho.
 */
export function formatarIene(valor: number, idioma: Idioma): string {
  const separador = SEPARADOR_DE_MILHAR[exigirIdioma(idioma)];
  if (!Number.isSafeInteger(valor)) {
    throw new Error(`Valor em iene precisa ser inteiro (RG-002, RG-003); veio ${String(valor)}`);
  }
  // Só dígitos: String() de inteiro seguro nunca usa notação científica nem ponto decimal.
  const digitos = String(Math.abs(valor)).replace(/\B(?=(\d{3})+$)/g, separador);
  return `${valor < 0 ? '-' : ''}¥${digitos}`;
}

/** RG-002: inteiro com separador de milhar. Quilometragem, por exemplo. */
export function formatarInteiro(valor: number, idioma: Idioma): string {
  const separador = SEPARADOR_DE_MILHAR[exigirIdioma(idioma)];
  if (!Number.isSafeInteger(valor) || valor < 0) {
    throw new Error(`Medida precisa ser inteiro não negativo (RG-002); veio ${String(valor)}`);
  }
  return String(valor).replace(/\B(?=(\d{3})+$)/g, separador);
}

/**
 * RG-004 [INVIOLÁVEL]: data SEM hora (`AAAA-MM-DD`), como o vencimento do shaken. É só reescrever
 * as partes: passar por `Date` traria hora e fuso, e o dia andaria.
 */
export function formatarDia(dia: string, idioma: Idioma): string {
  const montar = ORDEM_DA_DATA[exigirIdioma(idioma)];
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia);
  if (partes === null) throw new Error('Dia inválido: formatarDia recebe AAAA-MM-DD (RG-004)');
  return montar(partes[3]!, partes[2]!, partes[1]!);
}

const FUSO_DA_OPERACAO = 'Asia/Tokyo';

// A localidade aqui só tira os números das partes; a ordem e o separador são montados abaixo.
const partesEmJst = new Intl.DateTimeFormat('en-US', {
  timeZone: FUSO_DA_OPERACAO,
  calendar: 'gregory',
  numberingSystem: 'latn',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const ORDEM_DA_DATA: Readonly<Record<Idioma, (dia: string, mes: string, ano: string) => string>> = {
  pt: (dia, mes, ano) => `${dia}/${mes}/${ano}`,
};

/**
 * RG-004 [INVIOLÁVEL]: o dia é o de Tóquio. O dono da oficina, o funcionário e o servidor
 * precisam concordar sobre que dia é hoje, esteja o aparelho no fuso que estiver.
 *
 * Recebe um instante. Data sem hora, como o vencimento do shaken, não é instante e não passa
 * por aqui.
 */
export function formatarDataJst(data: Date, idioma: Idioma): string {
  const montar = ORDEM_DA_DATA[exigirIdioma(idioma)];
  if (!(data instanceof Date) || Number.isNaN(data.getTime())) {
    throw new Error('Data inválida: formatarDataJst recebe um instante válido (RG-004)');
  }
  const parte = (tipo: 'day' | 'month' | 'year'): string => {
    const achada = partesEmJst.formatToParts(data).find((p) => p.type === tipo);
    if (achada === undefined) throw new Error(`Data sem a parte ${tipo}`);
    return achada.value;
  };
  return montar(parte('day'), parte('month'), parte('year'));
}
