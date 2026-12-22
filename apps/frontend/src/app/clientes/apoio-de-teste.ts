/** Apoio dos testes das telas de cliente. Não é tela: só os testes importam. */
import type { Cliente, FichaDoCliente } from '../../clientes/clientes';
import { dicionarioPt } from '../../i18n/dicionario-pt';

export const ID_DA_YAMADA = '0c000000-0000-4000-8000-0000000000a1';
export const ID_DO_GUSTAVO = '0c000000-0000-4000-8000-0000000000b2';

export const yamada: Cliente = {
  id: ID_DA_YAMADA,
  nome: '山田太郎',
  leitura: 'ヤマダタロウ',
  telefone: '090-1234-5678',
  veiculos: 2,
  arquivado: false,
};

export const gustavo: Cliente = {
  id: ID_DO_GUSTAVO,
  nome: 'Gustavo Silva',
  leitura: null,
  telefone: null,
  veiculos: 0,
  arquivado: false,
};

export const fichaDaYamada: FichaDoCliente = { ...yamada, observacao: 'Prefere ligação à tarde' };

/** O texto que o usuário lê, sem as marcas. */
export function textoVisivel(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Os botões da marcação, pelo texto de cada um. */
export function botoes(html: string): string[] {
  return [...html.matchAll(/<button[^>]*>(.*?)<\/button>/gs)].map((achado) =>
    textoVisivel(achado[1] ?? ''),
  );
}

/**
 * RG-010 e RG-008: nada de identificador interno, chave de dicionário ou código de erro na
 * marcação — nem em atributo, nem em `data-*`.
 */
export function semInternos(html: string): void {
  if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(html)) {
    throw new Error('identificador interno na marcação');
  }
  if (/data-/.test(html)) throw new Error('atributo data- na marcação');
  if (/[A-Z]{2,4}_[A-Z0-9_]{3,}/.test(html)) throw new Error('código de erro na marcação');
  for (const chave of Object.keys(dicionarioPt)) {
    if (html.includes(chave)) throw new Error(`chave de dicionário na marcação: ${chave}`);
  }
}

/** Nenhum controle e nenhum texto de apagar (RN-02-007). */
export function semApagar(html: string): void {
  const texto = textoVisivel(html);
  if (/apagar|excluir|remover|deletar|eliminar|削除/i.test(texto)) {
    throw new Error(`a tela fala em apagar: ${texto}`);
  }
}
