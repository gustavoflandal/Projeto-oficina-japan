/**
 * O desenho da lista de clientes (DOC-02 §6). Não guarda estado nem fala com a API.
 *
 * ADR-0023: desenhada para o balcão — nome, telefone e veículos em três colunas com cabeçalho. No
 * celular as colunas se empilham dentro de cada linha.
 *
 * Mostra nome, telefone e quantos veículos (ADR-0022: sem leitura). Não mostra identificador
 * interno (RG-010): abrir a ficha devolve o próprio cliente a quem chamou, e o identificador nunca
 * vai para a marcação.
 *
 * RN-02-012: lista cortada DIZ que foi cortada, antes da lista. Sem isso o balcão conclui que
 * aqueles são todos os clientes da oficina.
 *
 * RN-02-013 [INVIOLÁVEL]: a opção de incluir arquivados só existe para o dono. A API já não
 * entrega arquivado ao mecânico, nem pedindo; mostrar a opção a ele seria a tela mentindo sobre
 * o que ele pode fazer. Arquivado vem marcado em texto (RG-011).
 *
 * RN-02-007 [INVIOLÁVEL]: não há botão de apagar, e não se acrescenta um.
 */
import type { FormEvent, ReactElement } from 'react';
import type { Cliente } from '../../clientes/clientes';
import type { FalhaDaTela } from '../../clientes/estado-do-painel';
import { textoDeVeiculos } from '../../clientes/textos-de-contagem';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import type { Papel } from '../../sessao/ler-sessao';
import { AvisoDeFalha } from './aviso-de-falha';
import {
  AVISO,
  BOTAO_PRINCIPAL,
  BOTAO_SECUNDARIO,
  CAMPO,
  CARTAO,
  COLUNAS_DA_LISTA,
  MARCA,
  ROTULO,
  TITULO,
} from './estilos';

/** O mesmo teto do nome: termo maior que isso não é nome nem telefone. */
const TAMANHO_MAXIMO_DA_BUSCA = 200;

export interface PropriedadesDaLista {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly papel: Papel;
  /** Nulo: a lista ainda não chegou. */
  readonly clientes: readonly Cliente[] | null;
  readonly cortada: boolean;
  readonly busca: string;
  /** A busca com que esta lista foi pedida. Vazia: a lista é a da oficina inteira. */
  readonly buscaAplicada: string;
  readonly incluirArquivados: boolean;
  readonly falha: FalhaDaTela | null;
  readonly aoMudarBusca: (texto: string) => void;
  readonly aoProcurar: (evento: FormEvent<HTMLFormElement>) => void;
  readonly aoVerTodos: () => void;
  /** A lista não veio: pede de novo a mesma. */
  readonly aoTentarDeNovo: () => void;
  readonly aoMudarArquivados: (incluir: boolean) => void;
  readonly aoAbrir: (cliente: Cliente) => void;
  readonly aoCadastrar: () => void;
}

const ITEM =
  `${COLUNAS_DA_LISTA} w-full items-center px-3 py-3 text-left hover:bg-nevoa ` +
  'focus:outline-none focus:ring-4 focus:ring-ambar md:px-4';

function ItemDaLista({
  textos,
  cliente,
  aoAbrir,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly cliente: Cliente;
  readonly aoAbrir: (cliente: Cliente) => void;
}): ReactElement {
  return (
    <li className="border-t border-tinta/15">
      <button type="button" className={ITEM} onClick={() => aoAbrir(cliente)}>
        <span className="block min-w-0 break-words text-lg font-semibold text-tinta">
          {cliente.nome}{' '}
          {cliente.arquivado ? <span className={MARCA}>{textos('clientes.arquivado')}</span> : null}
        </span>
        <span className="block text-base text-tinta/80">
          {cliente.telefone ?? textos('clientes.sem-telefone')}
        </span>
        <span className="block text-base text-tinta/80">
          {textoDeVeiculos(textos, cliente.veiculos)}
        </span>
      </button>
    </li>
  );
}

export function ListaDeClientes({
  textos,
  papel,
  clientes,
  cortada,
  busca,
  buscaAplicada,
  incluirArquivados,
  falha,
  aoMudarBusca,
  aoProcurar,
  aoVerTodos,
  aoTentarDeNovo,
  aoMudarArquivados,
  aoAbrir,
  aoCadastrar,
}: PropriedadesDaLista): ReactElement {
  // Só o dono. Para qualquer outro papel a opção não existe, esteja o estado como estiver.
  const podeVerArquivados = papel === 'dono';
  const comBusca = buscaAplicada !== '';
  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className={TITULO}>{textos('clientes.titulo')}</h1>
        <button type="button" className={BOTAO_PRINCIPAL} onClick={aoCadastrar}>
          {textos('clientes.cadastrar')}
        </button>
      </div>

      <form role="search" className={`${CARTAO} mt-6`} noValidate onSubmit={aoProcurar}>
        <label htmlFor="busca" className={ROTULO}>
          {textos('clientes.busca.rotulo')}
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
        {podeVerArquivados ? (
          <label className="mt-4 flex min-h-12 w-fit items-center gap-3 text-base text-tinta">
            <input
              type="checkbox"
              name="arquivados"
              className="h-6 w-6 accent-petroleo"
              checked={incluirArquivados}
              onChange={(evento) => aoMudarArquivados(evento.target.checked)}
            />
            <span>{textos('clientes.arquivados.incluir')}</span>
          </label>
        ) : null}
      </form>

      <div className="mt-6 space-y-4">
        {falha === null ? null : <AvisoDeFalha textos={textos} falha={falha} />}
        {cortada ? (
          <p role="status" className={AVISO}>
            {textos('clientes.cortada')}
          </p>
        ) : null}
        {clientes === null && falha !== null ? (
          // A lista não veio. Sem este botão a tela ficaria com a falha e mais nada: a lista só é
          // pedida sozinha quando não há falha na tela.
          <button type="button" className={BOTAO_PRINCIPAL} onClick={aoTentarDeNovo}>
            {textos('falha.tentar-de-novo')}
          </button>
        ) : (
          <section className="overflow-hidden rounded-xl bg-white shadow-sm">
            {clientes === null ? (
              <p className="p-5 text-lg text-tinta/80">{textos('clientes.carregando')}</p>
            ) : clientes.length === 0 ? (
              <p className="p-5 text-lg text-tinta/80">
                {textos(comBusca ? 'clientes.vazia.busca' : 'clientes.vazia')}
              </p>
            ) : (
              <div>
                {/* Cabeçalho das colunas do balcão. Fora da leitura de tela: cada linha já diz o
                  nome, o telefone e "2 veículos" por extenso. */}
                <div
                  aria-hidden="true"
                  className={`${COLUNAS_DA_LISTA} hidden bg-nevoa/60 px-4 py-3 text-sm font-semibold uppercase tracking-wide text-tinta/70`}
                >
                  <span>{textos('cliente.nome')}</span>
                  <span>{textos('cliente.telefone')}</span>
                  <span>{textos('cliente.veiculos')}</span>
                </div>
                <ul>
                  {clientes.map((cliente) => (
                    <ItemDaLista
                      key={cliente.id}
                      textos={textos}
                      cliente={cliente}
                      aoAbrir={aoAbrir}
                    />
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
