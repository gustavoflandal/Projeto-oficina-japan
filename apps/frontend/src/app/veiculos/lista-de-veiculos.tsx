/**
 * O desenho da lista de veículos (DOC-03 §6). Não guarda estado nem fala com a API.
 *
 * Mostra placa como foi digitada (RN-03-004), modelo, cliente e a data do vencimento do shaken,
 * com "Vencido" em texto (RG-011). Quem apura o vencido é a API. A janela de 90, 60 e 30 dias é do
 * DOC-06 e não está aqui. Não há identificador na marcação (RG-010) nem botão de apagar
 * (RN-03-010 [INVIOLÁVEL]).
 *
 * ADR-0028: o dono liga "mostrar também os veículos arquivados"; eles vêm marcados em texto
 * (RG-011). A opção não existe para o mecânico.
 */
import type { FormEvent, ReactElement } from 'react';
import type { FalhaDaTela } from '../../clientes/estado-do-painel';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import type { Papel } from '../../sessao/ler-sessao';
import { textoDeVencimento } from '../../veiculos/textos-de-veiculo';
import type { VeiculoDaLista } from '../../veiculos/veiculos';
import { AvisoDeFalha } from '../clientes/aviso-de-falha';
import {
  AVISO,
  BOTAO_PRINCIPAL,
  BOTAO_SECUNDARIO,
  CAMPO,
  CARTAO,
  MARCA,
  ROTULO,
  TITULO,
} from '../clientes/estilos';
import { NomeDoCliente } from './cliente-do-veiculo';

const TAMANHO_MAXIMO_DA_BUSCA = 200;

const COLUNAS = 'md:grid md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,1fr)_11rem] md:gap-6';
const ITEM =
  `${COLUNAS} w-full items-center px-3 py-3 text-left hover:bg-nevoa ` +
  'focus:outline-none focus:ring-4 focus:ring-ambar md:px-4';

export interface PropriedadesDaListaDeVeiculos {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly papel: Papel;
  /** Nulo: a lista ainda não chegou. */
  readonly veiculos: readonly VeiculoDaLista[] | null;
  readonly cortada: boolean;
  readonly busca: string;
  readonly buscaAplicada: string;
  readonly incluirClienteArquivado: boolean;
  readonly incluirArquivados: boolean;
  readonly falha: FalhaDaTela | null;
  readonly aoMudarBusca: (texto: string) => void;
  readonly aoProcurar: (evento: FormEvent<HTMLFormElement>) => void;
  readonly aoVerTodos: () => void;
  readonly aoTentarDeNovo: () => void;
  readonly aoMudarClienteArquivado: (incluir: boolean) => void;
  readonly aoMudarArquivados: (incluir: boolean) => void;
  readonly aoAbrir: (veiculo: VeiculoDaLista) => void;
  readonly aoCadastrar: () => void;
}

/** As linhas de veículo, usadas pela lista e pela ficha do cliente. */
export function LinhasDeVeiculo({
  textos,
  veiculos,
  comCliente,
  aoAbrir,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly veiculos: readonly VeiculoDaLista[];
  /** Na ficha do cliente o dono do carro é o da ficha. */
  readonly comCliente: boolean;
  readonly aoAbrir: (veiculo: VeiculoDaLista) => void;
}): ReactElement {
  return (
    <ul>
      {veiculos.map((veiculo) => (
        <li key={veiculo.id} className="border-t border-tinta/15">
          <button type="button" className={ITEM} onClick={() => aoAbrir(veiculo)}>
            <span className="block min-w-0 break-words text-lg font-semibold text-tinta">
              {veiculo.placa}{' '}
              {veiculo.arquivado ? (
                <span className={MARCA}>{textos('veiculos.arquivado')}</span>
              ) : null}
            </span>
            <span className="block min-w-0 break-words text-base text-tinta/80">
              {veiculo.modelo}
            </span>
            <span className="block min-w-0 text-base text-tinta/80">
              {comCliente ? <NomeDoCliente textos={textos} cliente={veiculo.cliente} /> : null}
            </span>
            <span className="block text-base text-tinta/80">
              {textoDeVencimento(textos, veiculo.vencimentoShaken)}{' '}
              {veiculo.vencido ? <span className={MARCA}>{textos('veiculos.vencido')}</span> : null}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ListaDeVeiculos({
  textos,
  papel,
  veiculos,
  cortada,
  busca,
  buscaAplicada,
  incluirClienteArquivado,
  incluirArquivados,
  falha,
  aoMudarBusca,
  aoProcurar,
  aoVerTodos,
  aoTentarDeNovo,
  aoMudarClienteArquivado,
  aoMudarArquivados,
  aoAbrir,
  aoCadastrar,
}: PropriedadesDaListaDeVeiculos): ReactElement {
  const comBusca = buscaAplicada !== '';
  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className={TITULO}>{textos('veiculos.titulo')}</h1>
        <button type="button" className={BOTAO_PRINCIPAL} onClick={aoCadastrar}>
          {textos('veiculos.cadastrar')}
        </button>
      </div>

      <form role="search" className={`${CARTAO} mt-6`} noValidate onSubmit={aoProcurar}>
        <label htmlFor="busca" className={ROTULO}>
          {textos('veiculos.busca.rotulo')}
        </label>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <input
            id="busca"
            name="busca"
            type="search"
            maxLength={TAMANHO_MAXIMO_DA_BUSCA}
            value={busca}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            className={`${CAMPO} sm:flex-1`}
            onChange={(evento) => aoMudarBusca(evento.target.value)}
          />
          <button type="submit" className={BOTAO_PRINCIPAL}>
            {textos('clientes.busca.procurar')}
          </button>
          {comBusca ? (
            <button type="button" className={BOTAO_SECUNDARIO} onClick={aoVerTodos}>
              {textos('clientes.busca.ver-todos')}
            </button>
          ) : null}
        </div>
        {papel === 'dono' ? (
          <label className="mt-4 flex min-h-12 w-fit items-center gap-3 text-base text-tinta">
            <input
              type="checkbox"
              name="arquivados"
              className="h-6 w-6 accent-petroleo"
              checked={incluirArquivados}
              onChange={(evento) => aoMudarArquivados(evento.target.checked)}
            />
            <span>{textos('veiculos.arquivados.incluir')}</span>
          </label>
        ) : null}
        {papel === 'dono' ? (
          <label className="mt-4 flex min-h-12 w-fit items-center gap-3 text-base text-tinta">
            <input
              type="checkbox"
              name="cliente-arquivado"
              className="h-6 w-6 accent-petroleo"
              checked={incluirClienteArquivado}
              onChange={(evento) => aoMudarClienteArquivado(evento.target.checked)}
            />
            <span>{textos('veiculos.cliente-arquivado.incluir')}</span>
          </label>
        ) : null}
      </form>

      <div className="mt-6 space-y-4">
        {falha === null ? null : <AvisoDeFalha textos={textos} falha={falha} />}
        {cortada ? (
          <p role="status" className={AVISO}>
            {textos('veiculos.cortada')}
          </p>
        ) : null}
        {veiculos === null && falha !== null ? (
          <button type="button" className={BOTAO_PRINCIPAL} onClick={aoTentarDeNovo}>
            {textos('falha.tentar-de-novo')}
          </button>
        ) : (
          <section className="overflow-hidden rounded-xl bg-white shadow-sm">
            {veiculos === null ? (
              <p className="p-5 text-lg text-tinta/80">{textos('veiculos.carregando')}</p>
            ) : veiculos.length === 0 ? (
              <p className="p-5 text-lg text-tinta/80">
                {textos(comBusca ? 'veiculos.vazia.busca' : 'veiculos.vazia')}
              </p>
            ) : (
              <div>
                <div
                  aria-hidden="true"
                  className={`${COLUNAS} hidden bg-nevoa/60 px-4 py-3 text-sm font-semibold uppercase tracking-wide text-tinta/70`}
                >
                  <span>{textos('veiculo.placa')}</span>
                  <span>{textos('veiculo.modelo')}</span>
                  <span>{textos('veiculo.cliente')}</span>
                  <span>{textos('veiculo.vencimento')}</span>
                </div>
                <LinhasDeVeiculo textos={textos} veiculos={veiculos} comCliente aoAbrir={aoAbrir} />
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
