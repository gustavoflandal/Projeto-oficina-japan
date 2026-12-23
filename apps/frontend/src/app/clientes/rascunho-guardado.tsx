/**
 * O que estava digitado quando a sessão caiu, mostrado junto da entrada COMO TEXTO, para copiar.
 *
 * Não é formulário, de propósito: daqui nada se grava. Quem entrar começa com o formulário limpo
 * (`clientes/estado-do-painel.ts`, item 2) — pode ser outra pessoa, de outra oficina, e o cadastro
 * pela metade de uma não pode ficar a um toque de ser gravado na outra. Quem foi deslogado copia o
 * que precisar e digita de novo.
 */
import type { ReactElement } from 'react';
import { CAMPOS_DO_CLIENTE, type CampoDoCliente } from '../../clientes/clientes';
import type { Rascunho } from '../../clientes/estado-do-painel';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';

const ROTULO_DO_CAMPO = {
  nome: 'cliente.nome',
  telefone: 'cliente.telefone',
  observacao: 'cliente.observacao',
} as const satisfies Record<CampoDoCliente, ChaveDeTexto>;

export function RascunhoGuardado({
  textos,
  rascunho,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly rascunho: Rascunho;
}): ReactElement {
  const preenchidos = CAMPOS_DO_CLIENTE.filter((campo) => rascunho[campo] !== '');
  return (
    <section className="mt-6 border-t border-tinta/15 pt-5">
      <h2 className="text-lg font-semibold text-tinta">{textos('sessao.rascunho.titulo')}</h2>
      <dl className="mt-3 space-y-3">
        {preenchidos.map((campo) => (
          <div key={campo}>
            <dt className="text-sm font-medium text-tinta/70">{textos(ROTULO_DO_CAMPO[campo])}</dt>
            <dd className="mt-1 select-all whitespace-pre-wrap break-words text-base text-tinta">
              {rascunho[campo]}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
