/**
 * Configuração do servidor do frontend. Como na API, variável ausente derruba a subida, com
 * mensagem que nomeia a variável; não existe valor padrão.
 */
export interface ConfiguracaoDoServidor {
  /** Origem da API, sem barra final. Só o servidor do frontend a conhece; o navegador, não. */
  readonly apiUrl: string;
  /**
   * A origem em que o navegador vê o sistema, escrita como ele a manda no cabeçalho `Origin`. É a
   * única de que o repasse aceita pedido. A API recebe o mesmo valor, na variável de mesmo nome.
   */
  readonly origemPublica: string;
}

const API = 'OFICINA_API_URL';
const ORIGEM = 'OFICINA_ORIGEM_PUBLICA';

/** A origem de um endereço que é só origem. Falha nomeando a variável, sem repetir o valor. */
function lerOrigem(
  fonte: Readonly<Record<string, string | undefined>>,
  variavel: string,
  exemplo: string,
): string {
  const valor = fonte[variavel]?.trim();
  if (valor === undefined || valor === '') {
    throw new Error(`Configuração inválida: ${variavel} ausente`);
  }
  // A mensagem não repete o valor: ele pode trazer usuário e senha.
  const invalida = new Error(`Configuração inválida: ${variavel} precisa ser ${exemplo}`);
  if (!URL.canParse(valor)) throw invalida;
  const url = new URL(valor);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw invalida;
  if (url.username !== '' || url.password !== '') throw invalida;
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '' || /[?#,\s]/.test(valor)) {
    throw invalida;
  }
  return url.origin;
}

export function carregarConfiguracaoDoServidor(
  fonte: Readonly<Record<string, string | undefined>>,
): ConfiguracaoDoServidor {
  return {
    apiUrl: lerOrigem(fonte, API, 'só a origem da API, como http://127.0.0.1:3100'),
    origemPublica: lerOrigem(
      fonte,
      ORIGEM,
      'só a origem em que o navegador vê o sistema, como https://oficina.example',
    ),
  };
}
