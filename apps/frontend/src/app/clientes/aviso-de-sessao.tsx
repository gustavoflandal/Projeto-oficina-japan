/**
 * O aviso de que a sessão vai terminar (ADR-0021: teto de 12 horas contado da entrada). Aparece
 * ANTES, com os minutos em texto, e manda gravar: depois do teto é preciso entrar de novo, e a
 * sessão nova começa com o formulário limpo (`clientes/estado-do-painel.ts`).
 *
 * Não oferece "entrar de novo agora": entrar de novo é sessão nova, e apagaria justamente o que
 * o aviso manda gravar.
 */
import type { ReactElement } from 'react';
import { textoDeSessaoTerminando } from '../../clientes/textos-de-contagem';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import { AVISO } from './estilos';

export function AvisoDeSessao({
  textos,
  minutos,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  /** Inteiro, de 1 para cima. */
  readonly minutos: number;
}): ReactElement {
  return (
    <div role="status" className={AVISO}>
      <p className="text-lg font-semibold">{textoDeSessaoTerminando(textos, minutos)}</p>
      <p className="mt-1">{textos('sessao.terminando.o-que-fazer')}</p>
    </div>
  );
}
