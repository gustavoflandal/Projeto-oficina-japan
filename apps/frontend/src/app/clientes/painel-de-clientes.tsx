'use client';

/**
 * A tela de clientes: liga o estado (`clientes/estado-do-painel.ts`) aos pedidos e ao relógio. As
 * regras moram no estado e nos desenhos; aqui só se pede, se espera e se despacha.
 *
 * Sessão (ADR-0021):
 * - A aba abre a sessão do zero: renova, e lê o idioma, o papel e o fim da sessão. Sem sessão, vai
 *   para a entrada.
 * - O token é renovado sozinho, antes de vencer. Falha do caminho não desloga ninguém: tenta de
 *   novo no próximo passo do relógio.
 * - O teto de 12 horas chega no meio do trabalho. A tela avisa ANTES, em texto, com os minutos; e
 *   quando a sessão cai — pelo teto, ou porque um pedido voltou 401 — a entrada aparece AQUI, no
 *   lugar da tela, sem sair da página: o que foi digitado continua na memória e volta para o
 *   formulário depois de entrar. Ir para a página de entrada apagaria o rascunho.
 *
 * [DEBITO: não existe botão de sair, porque não existe rota de sair na API, e a página não apaga
 *  cookie `HttpOnly`. Num celular que passa de mão em mão no balcão, quem pega o aparelho está
 *  dentro até o teto da sessão. Botão que só trocasse de tela fingiria que saiu — sessão-alvo: a
 *  de endurecimento da entrada, junto com a revogação (LACUNA-017), antes da ASS-1]
 * [DEBITO: o idioma da página (`lang`) e o título da aba continuam os de quem não entrou; só o
 *  texto das telas segue o idioma do usuário — sessão-alvo: a que trouxer o dicionário japonês]
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
} from 'react';
import {
  abrirCliente,
  arquivarCliente,
  clientesParecidos,
  criarCliente,
  desarquivarCliente,
  editarCliente,
  listarClientes,
  type Cliente,
  type Falha,
  type ResultadoDaFicha,
} from '../../clientes/clientes';
import {
  ehRecusaDePermissao,
  ESTADO_INICIAL,
  falhaDe,
  reduzir,
  temRascunho,
} from '../../clientes/estado-do-painel';
import { renovarSessao } from '../../entrada/renovar';
import { t, textosEm } from '../../i18n/textos';
import { abrirSessao, type DependenciasDaSessao } from '../../sessao/ler-sessao';
import { estadoDaSessao, precisaRenovar } from '../../sessao/vigia-da-sessao';
import { FormularioDeEntrada } from '../entrar/formulario-de-entrada';
import { AvisoDeSessao } from './aviso-de-sessao';
import { BOTAO_PRINCIPAL, CARTAO, COLUNA, PAGINA } from './estilos';
import { FichaDoCliente } from './ficha-do-cliente';
import { FormularioDeCliente } from './formulario-de-cliente';
import { ListaDeClientes } from './lista-de-clientes';

/** De quanto em quanto tempo a tela olha o relógio da sessão. */
const PASSO_DO_RELOGIO_MS = 15_000;
const ENTRADA = '/entrar';

export function PainelDeClientes(): ReactElement {
  const [estado, despachar] = useReducer(reduzir, ESTADO_INICIAL);
  /** O instante do último passo do relógio. Nulo até a tela montar: o servidor não tem "agora". */
  const [agora, definirAgora] = useState<number | null>(null);
  /** A entrada foi aceita e a sessão está sendo lida de novo. */
  const [reabrindo, definirReabrindo] = useState(false);

  const dependencias = useMemo<DependenciasDaSessao>(
    () => ({ buscar: (endereco, opcoes) => fetch(endereco, opcoes), agora: () => Date.now() }),
    [],
  );
  // O estado mais novo, para o relógio e para respostas que chegam depois.
  const atual = useRef(estado);
  atual.current = estado;
  const renovando = useRef(false);
  const pedidoDaLista = useRef(0);
  const pedidoDeParecidos = useRef(0);

  /** O que fazer com um pedido que não deu certo. Só o 401 encerra a sessão. */
  const tratar = useCallback(
    (falha: Falha): void => {
      if (falha.situacao === 'SESSAO_ENCERRADA') {
        despachar({ tipo: 'SESSAO_ENCERRADA' });
        return;
      }
      despachar({ tipo: 'FALHOU', falha: falhaDe(falha) });
      // Recusa por permissão diz que o papel que a tela conhece pode estar velho: lê de novo, para
      // parar de oferecer o que o usuário não pode mais fazer.
      if (ehRecusaDePermissao(falha)) {
        void abrirSessao(dependencias).then((aberta) => {
          if (aberta.situacao === 'ABERTA') despachar({ tipo: 'SESSAO_ABERTA', sessao: aberta.sessao });
          if (aberta.situacao === 'ENCERRADA') despachar({ tipo: 'SESSAO_ENCERRADA' });
        });
      }
    },
    [dependencias],
  );

  // Abertura: a aba não sabe nada da sessão até perguntar.
  useEffect(() => {
    if (estado.fase !== 'ABRINDO') return undefined;
    let valendo = true;
    void abrirSessao(dependencias).then((aberta) => {
      if (!valendo) return;
      if (aberta.situacao === 'ABERTA') {
        definirAgora(dependencias.agora());
        despachar({ tipo: 'SESSAO_ABERTA', sessao: aberta.sessao });
      } else if (aberta.situacao === 'ENCERRADA') {
        // Nada foi digitado ainda nesta aba: não há rascunho a guardar.
        window.location.replace(ENTRADA);
      } else {
        despachar({ tipo: 'SESSAO_INDISPONIVEL' });
      }
    });
    return () => {
      valendo = false;
    };
  }, [estado.fase, dependencias]);

  // Relógio da sessão: avisa antes do teto, renova o token, e percebe quando acabou.
  useEffect(() => {
    if (estado.fase !== 'ABERTA') return undefined;
    const passo = (): void => {
      const { sessao } = atual.current;
      if (sessao === null) return;
      const instante = dependencias.agora();
      definirAgora(instante);
      if (estadoDaSessao(sessao, instante).tipo === 'ENCERRADA') {
        despachar({ tipo: 'SESSAO_ENCERRADA' });
        return;
      }
      if (!precisaRenovar(sessao, instante) || renovando.current) return;
      renovando.current = true;
      void renovarSessao(dependencias)
        .then((renovada) => {
          if (renovada.situacao === 'RENOVADA') {
            despachar({ tipo: 'PRAZO_RENOVADO', expiraEm: renovada.expiraEm });
          } else if (renovada.situacao === 'ENCERRADA') {
            despachar({ tipo: 'SESSAO_ENCERRADA' });
          }
          // Indisponível: não desloga. O próximo passo tenta de novo, enquanto o prazo valer.
        })
        .finally(() => {
          renovando.current = false;
        });
    };
    passo();
    const relogio = window.setInterval(passo, PASSO_DO_RELOGIO_MS);
    // A aba que volta do fundo confere na hora: o temporizador pode ter dormido junto.
    document.addEventListener('visibilitychange', passo);
    return () => {
      window.clearInterval(relogio);
      document.removeEventListener('visibilitychange', passo);
    };
  }, [estado.fase, dependencias]);

  // A lista: pedida quando a tela está nela e não há lista em memória.
  const faltaLista =
    estado.fase === 'ABERTA' &&
    estado.visao.tipo === 'LISTA' &&
    estado.lista === null &&
    estado.falha === null;
  const { buscaAplicada, incluirArquivados } = estado;
  useEffect(() => {
    if (!faltaLista) return;
    pedidoDaLista.current += 1;
    const pedido = pedidoDaLista.current;
    void listarClientes({ busca: buscaAplicada, arquivados: incluirArquivados }, dependencias).then(
      (resultado) => {
        // Resposta de um pedido que já foi trocado por outro não é a lista da tela.
        if (pedido !== pedidoDaLista.current) return;
        if (resultado.situacao === 'OK') {
          despachar({
            tipo: 'LISTA_CHEGOU',
            clientes: resultado.clientes,
            cortada: resultado.cortada,
          });
        } else {
          tratar(resultado);
        }
      },
    );
  }, [faltaLista, buscaAplicada, incluirArquivados, dependencias, tratar]);

  const receberFicha = useCallback(
    (resultado: ResultadoDaFicha): void => {
      if (resultado.situacao === 'OK') despachar({ tipo: 'FICHA_CHEGOU', ficha: resultado.ficha });
      else tratar(resultado);
    },
    [tratar],
  );

  function aoProcurar(evento: FormEvent<HTMLFormElement>): void {
    evento.preventDefault();
    despachar({ tipo: 'LISTA_PEDIDA', busca: estado.busca, incluirArquivados });
  }

  function aoVerTodos(): void {
    despachar({ tipo: 'BUSCA_DIGITADA', texto: '' });
    despachar({ tipo: 'LISTA_PEDIDA', busca: '', incluirArquivados });
  }

  function aoAbrir(cliente: Cliente): void {
    void abrirCliente(cliente.id, dependencias).then((resultado) => {
      if (resultado.situacao === 'OK') despachar({ tipo: 'FICHA_ABERTA', ficha: resultado.ficha });
      else tratar(resultado);
    });
  }

  /** RN-02-011: confere quem já existe com o que está digitado. Aviso; nunca impede gravar. */
  function aoSairDoCampo(): void {
    if (atual.current.visao.tipo !== 'CADASTRO') return;
    const { nome, leitura, telefone } = atual.current.rascunho;
    pedidoDeParecidos.current += 1;
    const pedido = pedidoDeParecidos.current;
    if (nome === '' && leitura === '' && telefone === '') {
      despachar({ tipo: 'PARECIDOS_CHEGARAM', clientes: [], cortada: false });
      return;
    }
    void clientesParecidos({ nome, leitura, telefone }, dependencias).then((resultado) => {
      if (pedido !== pedidoDeParecidos.current) return;
      if (resultado.situacao === 'OK') {
        despachar({
          tipo: 'PARECIDOS_CHEGARAM',
          clientes: resultado.clientes,
          cortada: resultado.cortada,
        });
      } else if (resultado.situacao === 'SESSAO_ENCERRADA') {
        despachar({ tipo: 'SESSAO_ENCERRADA' });
      }
      // Outra falha do aviso não vai para a tela: ele é ajuda, e o cadastro segue sem ele.
    });
  }

  function aoEnviar(evento: FormEvent<HTMLFormElement>): void {
    evento.preventDefault();
    if (estado.ocupada) return;
    const { visao, rascunho } = estado;
    if (visao.tipo !== 'CADASTRO' && visao.tipo !== 'EDICAO') return;
    despachar({ tipo: 'OCUPOU' });
    const gravacao =
      visao.tipo === 'CADASTRO'
        ? criarCliente(rascunho, dependencias)
        : editarCliente(visao.ficha.id, rascunho, dependencias);
    void gravacao.then(receberFicha);
  }

  function aoMudarArquivado(arquivar: boolean): void {
    if (estado.ocupada || estado.visao.tipo !== 'FICHA') return;
    const { id } = estado.visao.ficha;
    despachar({ tipo: 'OCUPOU' });
    const gravacao = arquivar
      ? arquivarCliente(id, dependencias)
      : desarquivarCliente(id, dependencias);
    void gravacao.then(receberFicha);
  }

  /** A entrada foi aceita no meio do trabalho: lê a sessão e volta ao que estava na tela. */
  function aoEntrarDeNovo(): void {
    definirReabrindo(true);
    void abrirSessao(dependencias)
      .then((aberta) => {
        if (aberta.situacao !== 'ABERTA') return;
        definirAgora(dependencias.agora());
        despachar({ tipo: 'SESSAO_ABERTA', sessao: aberta.sessao });
        // A ficha que estava aberta é lida de novo: quem entrou pode ser de outra oficina, e a
        // ficha de um cliente que ele não alcança não fica na tela.
        const { visao } = atual.current;
        if (visao.tipo !== 'FICHA') return;
        void abrirCliente(visao.ficha.id, dependencias).then((resultado) => {
          if (resultado.situacao === 'OK') {
            despachar({ tipo: 'FICHA_ABERTA', ficha: resultado.ficha });
          } else {
            despachar({ tipo: 'VOLTOU' });
            if (resultado.situacao === 'SESSAO_ENCERRADA') despachar({ tipo: 'SESSAO_ENCERRADA' });
          }
        });
      })
      .finally(() => definirReabrindo(false));
  }

  if (estado.fase === 'ENCERRADA' && !reabrindo) {
    // Sem sessão não há idioma de usuário: a entrada fala o idioma de quem ainda não entrou.
    return (
      <FormularioDeEntrada
        aviso={t(temRascunho(estado) ? 'sessao.encerrada.com-rascunho' : 'sessao.encerrada')}
        aoEntrar={aoEntrarDeNovo}
      />
    );
  }

  const { sessao } = estado;
  if (estado.fase !== 'ABERTA' || sessao === null) {
    return (
      <main className={PAGINA}>
        <div className={COLUNA}>
          <section className={CARTAO}>
            {estado.fase === 'INDISPONIVEL' ? (
              <div>
                <p role="alert" className="text-lg text-tinta">
                  {t('sessao.indisponivel')}
                </p>
                <button
                  type="button"
                  className={`${BOTAO_PRINCIPAL} mt-5`}
                  onClick={() => despachar({ tipo: 'ABRINDO_DE_NOVO' })}
                >
                  {t('falha.tentar-de-novo')}
                </button>
              </div>
            ) : (
              <p role="status" className="text-lg text-tinta/80">
                {t('sessao.abrindo')}
              </p>
            )}
          </section>
        </div>
      </main>
    );
  }

  const textos = textosEm(sessao.idioma);
  const prazo = agora === null ? null : estadoDaSessao(sessao, agora);
  const { visao } = estado;
  return (
    <main className={PAGINA}>
      <div className={`${COLUNA} space-y-6`}>
        {prazo !== null && prazo.tipo === 'TERMINANDO' ? (
          <AvisoDeSessao
            textos={textos}
            minutos={prazo.minutos}
            aoEntrarDeNovo={() => despachar({ tipo: 'SESSAO_ENCERRADA' })}
          />
        ) : null}
        {visao.tipo === 'LISTA' ? (
          <ListaDeClientes
            textos={textos}
            papel={sessao.papel}
            clientes={estado.lista === null ? null : estado.lista.clientes}
            cortada={estado.lista !== null && estado.lista.cortada}
            busca={estado.busca}
            buscaAplicada={estado.buscaAplicada}
            incluirArquivados={estado.incluirArquivados}
            falha={estado.falha}
            aoMudarBusca={(texto) => despachar({ tipo: 'BUSCA_DIGITADA', texto })}
            aoProcurar={aoProcurar}
            aoVerTodos={aoVerTodos}
            aoMudarArquivados={(incluir) =>
              despachar({
                tipo: 'LISTA_PEDIDA',
                busca: estado.buscaAplicada,
                incluirArquivados: incluir,
              })
            }
            aoAbrir={aoAbrir}
            aoCadastrar={() => despachar({ tipo: 'CADASTRO_ABERTO' })}
          />
        ) : null}
        {visao.tipo === 'FICHA' ? (
          <FichaDoCliente
            textos={textos}
            papel={sessao.papel}
            ficha={visao.ficha}
            ocupada={estado.ocupada}
            falha={estado.falha}
            aoEditar={() => despachar({ tipo: 'EDICAO_ABERTA' })}
            aoArquivar={() => aoMudarArquivado(true)}
            aoDesarquivar={() => aoMudarArquivado(false)}
            aoVoltar={() => despachar({ tipo: 'VOLTOU' })}
          />
        ) : null}
        {visao.tipo === 'CADASTRO' || visao.tipo === 'EDICAO' ? (
          <FormularioDeCliente
            textos={textos}
            modo={visao.tipo}
            rascunho={estado.rascunho}
            arquivado={visao.tipo === 'EDICAO' && visao.ficha.arquivado}
            parecidos={estado.parecidos}
            falha={estado.falha}
            enviando={estado.ocupada}
            aoMudar={(campo, valor) => despachar({ tipo: 'CAMPO_DIGITADO', campo, valor })}
            aoSairDoCampo={aoSairDoCampo}
            aoEnviar={aoEnviar}
            aoCancelar={() => despachar({ tipo: 'VOLTOU' })}
          />
        ) : null}
      </div>
    </main>
  );
}
