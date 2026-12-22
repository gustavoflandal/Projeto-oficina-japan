/**
 * O desenho da lista de clientes (DOC-02 §6). Não guarda estado nem fala com a API.
 *
 * Mostra nome, leitura, telefone e quantos veículos. Não mostra identificador interno (RG-010):
 * abrir a ficha devolve o próprio cliente a quem chamou, e o identificador nunca vai para a
 * marcação.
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
  MARCA,
  ROTULO,
  TITULO,
} from './estilos';

/** O mesmo teto do nome: termo maior que isso não é nome, leitura nem telefone. */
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
  readonly aoMudarArquivados: (incluir: boolean) => void;
  readonly aoAbrir: (cliente: Cliente) => void;
  readonly aoCadastrar: () => void;
}

const ITEM =
  'flex min-h-16 w-full flex-col gap-1 px-1 py-3 text-left focus:outline-none focus:ring-4 ' +
  'focus:ring-ambar sm:flex-row sm:items-center sm:justify-between sm:gap-4';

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
    <li className="border-t border-tinta/15 first:border-t-0">
      <button type="button" className={ITEM} onClick={() => aoAbrir(cliente)}>
        <span className="min-w-0">
          <span className="block break-words text-lg font-semibold text-tinta">
            {cliente.nome}{' '}
            {cliente.arquivado ? (
              <span className={MARCA}>{textos('clientes.arquivado')}</span>
            ) : null}
          </span>
          {cliente.leitura === null ? null : (
            <span className="block break-words text-sm text-tinta/70">{cliente.leitura}</span>
          )}
        </span>
        <span className="shrink-0 text-base text-tinta/80 sm:text-right">
          <span className="block">{cliente.telefone ?? textos('clientes.sem-telefone')}</span>
          <span className="block text-sm">{textoDeVeiculos(textos, cliente.veiculos)}</span>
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

      <form role="search" className="mt-6" noValidate onSubmit={aoProcurar}>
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
            className={CAMPO}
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
          <label className="mt-4 flex min-h-14 items-center gap-3 text-base text-tinta">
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
        <section className={CARTAO}>
          {clientes === null ? (
            falha === null ? (
              <p className="text-lg text-tinta/80">{textos('clientes.carregando')}</p>
            ) : null
          ) : clientes.length === 0 ? (
            <p className="text-lg text-tinta/80">
              {textos(comBusca ? 'clientes.vazia.busca' : 'clientes.vazia')}
            </p>
          ) : (
            <ul>
              {clientes.map((cliente) => (
                <ItemDaLista key={cliente.id} textos={textos} cliente={cliente} aoAbrir={aoAbrir} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
