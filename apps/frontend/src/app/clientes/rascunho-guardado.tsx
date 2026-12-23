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
import {
  CAMPOS_DE_TEXTO,
  type CampoDeTexto,
  type RascunhoDeVeiculo,
} from '../../veiculos/rascunho';

const ROTULO_DO_CAMPO = {
  nome: 'cliente.nome',
  telefone: 'cliente.telefone',
  observacao: 'cliente.observacao',
} as const satisfies Record<CampoDoCliente, ChaveDeTexto>;

const ROTULO_DO_VEICULO = {
  placa: 'veiculo.placa',
  modelo: 'veiculo.modelo',
  ano: 'veiculo.ano',
  quilometragem: 'veiculo.quilometragem',
  vencimentoShaken: 'veiculo.vencimento',
  observacao: 'veiculo.observacao',
} as const satisfies Record<CampoDeTexto, ChaveDeTexto>;

interface Item {
  readonly rotulo: ChaveDeTexto;
  readonly valor: string;
}

function Guardado({
  textos,
  itens,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly itens: readonly Item[];
}): ReactElement {
  return (
    <section className="mt-6 border-t border-tinta/15 pt-5">
      <h2 className="text-lg font-semibold text-tinta">{textos('sessao.rascunho.titulo')}</h2>
      <dl className="mt-3 space-y-3">
        {itens.map((item) => (
          <div key={item.rotulo}>
            <dt className="text-sm font-medium text-tinta/70">{textos(item.rotulo)}</dt>
            <dd className="mt-1 select-all whitespace-pre-wrap break-words text-base text-tinta">
              {item.valor}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function RascunhoGuardado({
  textos,
  rascunho,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly rascunho: Rascunho;
}): ReactElement {
  const itens = CAMPOS_DO_CLIENTE.filter((campo) => rascunho[campo] !== '').map((campo) => ({
    rotulo: ROTULO_DO_CAMPO[campo],
    valor: rascunho[campo],
  }));
  return <Guardado textos={textos} itens={itens} />;
}

/** O mesmo, para o veículo. O cliente vai pelo nome; identificador não aparece (RG-010). */
export function RascunhoDeVeiculoGuardado({
  textos,
  rascunho,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly rascunho: RascunhoDeVeiculo;
}): ReactElement {
  const itens: Item[] = CAMPOS_DE_TEXTO.filter((campo) => rascunho[campo] !== '').map((campo) => ({
    rotulo: ROTULO_DO_VEICULO[campo],
    valor: rascunho[campo],
  }));
  if (rascunho.cliente !== null) {
    itens.unshift({ rotulo: 'veiculo.cliente', valor: rascunho.cliente.nome });
  }
  return <Guardado textos={textos} itens={itens} />;
}
