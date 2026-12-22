/**
 * Configuração do servidor do frontend. Como na API, variável ausente derruba a subida, com
 * mensagem que nomeia a variável; não existe valor padrão.
 */
export interface ConfiguracaoDoServidor {
  /** Origem da API, sem barra final. Só o servidor do frontend a conhece; o navegador, não. */
  readonly apiUrl: string;
}

const VARIAVEL = 'OFICINA_API_URL';

export function carregarConfiguracaoDoServidor(
  fonte: Readonly<Record<string, string | undefined>>,
): ConfiguracaoDoServidor {
  const valor = fonte[VARIAVEL]?.trim();
  if (valor === undefined || valor === '') {
    throw new Error(`Configuração inválida: ${VARIAVEL} ausente`);
  }
  // A mensagem não repete o valor: ele pode trazer usuário e senha.
  const invalida = new Error(
    `Configuração inválida: ${VARIAVEL} precisa ser só a origem da API, como http://127.0.0.1:3100`,
  );
  if (!URL.canParse(valor)) throw invalida;
  const url = new URL(valor);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw invalida;
  if (url.username !== '' || url.password !== '') throw invalida;
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '' || valor.includes('#')) {
    throw invalida;
  }
  return { apiUrl: url.origin };
}
