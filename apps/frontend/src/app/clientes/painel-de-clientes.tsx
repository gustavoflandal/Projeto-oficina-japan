'use client';

/**
 * O painel do balcão: a tela de clientes e a de veículos, que dividem a sessão. As regras moram no estado (`clientes/estado-do-painel.ts`) e a ordem das
 * coisas — pedidos, relógio, sair — mora no controle (`clientes/controle-do-painel.ts`), os dois
 * com teste. AQUI NÃO HÁ LÓGICA: o componente cria o controle com a rede, o relógio e a navegação
 * de verdade, assina, liga o temporizador e desenha. Regra nova não entra neste arquivo: o que
 * fica aqui não tem teste automático, porque a bateria não tem navegador.
 *
 * ADR-0023: a tela é desenhada para o balcão, dentro da moldura com a barra lateral.
 *
 * Quando a sessão cai, a entrada aparece AQUI, no lugar da tela, sem sair da página, com o que
 * estava digitado logo abaixo, como texto, para copiar. Sessão nova começa limpa. É o mesmo caminho
 * quando a sessão do navegador é trocada por fora desta aba (ADR-0026).
 */
import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { criarControleDoPainel } from '../../clientes/controle-do-painel';
import { temRascunho, TELAS, type Tela } from '../../clientes/estado-do-painel';
import { t, textosEm } from '../../i18n/textos';
import { estadoDaSessao } from '../../sessao/vigia-da-sessao';
import { FormularioDeEntrada } from '../entrar/formulario-de-entrada';
import { MolduraDoBalcao } from '../moldura-do-balcao';
import { TELA_DE_CLIENTES, TELA_DE_VEICULOS } from '../navegacao';
import { PainelDeVeiculos } from '../veiculos/painel-de-veiculos';
import { VeiculosDoCliente } from '../veiculos/veiculos-do-cliente';
import { AvisoDeSessao } from './aviso-de-sessao';
import { BOTAO_PRINCIPAL, CARTAO, COLUNA, PAGINA } from './estilos';
import { FichaDoCliente } from './ficha-do-cliente';
import { FormularioDeCliente } from './formulario-de-cliente';
import { ListaDeClientes } from './lista-de-clientes';
import { RascunhoDeVeiculoGuardado, RascunhoGuardado } from './rascunho-guardado';

/** De quanto em quanto tempo a tela olha o relógio da sessão. */
const PASSO_DO_RELOGIO_MS = 15_000;

export function PainelDeClientes(): ReactElement {
  return <PainelDoBalcao telaInicial={TELAS.clientes} />;
}

export function PainelDoBalcao({ telaInicial }: { readonly telaInicial: Tela }): ReactElement {
  const [controle] = useState(() =>
    criarControleDoPainel({
      buscar: (endereco, opcoes) => fetch(endereco, opcoes),
      agora: () => Date.now(),
      irPara: (destino) => window.location.replace(destino),
      tela: telaInicial,
    }),
  );
  const { estado, agora, reabrindo, saindo, saiu } = useSyncExternalStore(
    controle.assinar,
    controle.ler,
    controle.ler,
  );

  // A aba não sabe nada da sessão até perguntar.
  useEffect(() => {
    controle.iniciar();
  }, [controle]);

  // O relógio da sessão. A aba que volta do fundo confere na hora: o temporizador pode ter
  // dormido junto. E a janela que ganha o foco também (ADR-0026): com duas janelas lado a lado a
  // aba nunca deixa de estar visível, e é ao voltar para ela que a sessão pode já ser de outro.
  useEffect(() => {
    const passo = (): void => controle.passo();
    const relogio = window.setInterval(passo, PASSO_DO_RELOGIO_MS);
    document.addEventListener('visibilitychange', passo);
    window.addEventListener('focus', passo);
    return () => {
      window.clearInterval(relogio);
      document.removeEventListener('visibilitychange', passo);
      window.removeEventListener('focus', passo);
    };
  }, [controle]);

  if (saiu) {
    // A caminho da entrada. Nada da oficina na tela enquanto a página troca.
    return <main className={PAGINA} />;
  }

  if (estado.fase === 'ENCERRADA' && !reabrindo) {
    // Sem sessão não há idioma de usuário: a entrada fala o idioma de quem ainda não entrou.
    const comRascunho = temRascunho(estado);
    return (
      <FormularioDeEntrada
        aviso={t(comRascunho ? 'sessao.encerrada.com-rascunho' : 'sessao.encerrada')}
        abaixo={
          comRascunho ? (
            estado.tela === 'VEICULOS' ? (
              <RascunhoDeVeiculoGuardado textos={t} rascunho={estado.veiculos.rascunho} />
            ) : (
              <RascunhoGuardado textos={t} rascunho={estado.rascunho} />
            )
          ) : null
        }
        aoEntrar={() => controle.entrouDeNovo()}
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
                  onClick={() => controle.tentarAbrirDeNovo()}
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
  const deClientes = estado.tela === 'CLIENTES';
  return (
    <MolduraDoBalcao
      textos={textos}
      atual={deClientes ? TELA_DE_CLIENTES : TELA_DE_VEICULOS}
      saindo={saindo}
      aoSair={() => controle.sair()}
    >
      {prazo !== null && prazo.tipo === 'TERMINANDO' ? (
        <AvisoDeSessao textos={textos} minutos={prazo.minutos} />
      ) : null}
      {deClientes ? null : (
        <PainelDeVeiculos
          textos={textos}
          papel={sessao.papel}
          estado={estado}
          controle={controle.veiculos}
        />
      )}
      {deClientes && visao.tipo === 'LISTA' ? (
        <ListaDeClientes
          textos={textos}
          papel={sessao.papel}
          clientes={estado.lista === null ? null : estado.lista.clientes}
          cortada={estado.lista !== null && estado.lista.cortada}
          busca={estado.busca}
          buscaAplicada={estado.buscaAplicada}
          incluirArquivados={estado.incluirArquivados}
          falha={estado.falha}
          aoMudarBusca={(texto) => controle.mudarBusca(texto)}
          aoProcurar={(evento) => {
            evento.preventDefault();
            controle.procurar();
          }}
          aoVerTodos={() => controle.verTodos()}
          aoTentarDeNovo={() => controle.tentarListaDeNovo()}
          aoMudarArquivados={(incluir) => controle.mudarArquivados(incluir)}
          aoAbrir={(cliente) => controle.abrirFicha(cliente)}
          aoCadastrar={() => controle.cadastrar()}
        />
      ) : null}
      {deClientes && visao.tipo === 'FICHA' ? (
        <FichaDoCliente
          textos={textos}
          papel={sessao.papel}
          ficha={visao.ficha}
          ocupada={estado.ocupada}
          falha={estado.falha}
          aoEditar={() => controle.editar()}
          aoArquivar={() => controle.mudarArquivado(true)}
          aoDesarquivar={() => controle.mudarArquivado(false)}
          aoVoltar={() => controle.voltar()}
          veiculos={
            <VeiculosDoCliente
              textos={textos}
              clienteArquivado={visao.ficha.arquivado}
              carregado={estado.veiculos.doCliente}
              aoAbrir={(veiculo) => controle.veiculos.abrirDoCliente(veiculo)}
              aoCadastrar={() => controle.veiculos.cadastrarParaCliente()}
              aoTentarDeNovo={() => controle.veiculos.tentarDoClienteDeNovo()}
            />
          }
        />
      ) : null}
      {deClientes && (visao.tipo === 'CADASTRO' || visao.tipo === 'EDICAO') ? (
        <FormularioDeCliente
          textos={textos}
          modo={visao.tipo}
          rascunho={estado.rascunho}
          arquivado={visao.tipo === 'EDICAO' && visao.ficha.arquivado}
          parecidos={estado.parecidos}
          falha={estado.falha}
          enviando={estado.ocupada}
          aoMudar={(campo, valor) => controle.digitar(campo, valor)}
          aoSairDoCampo={() => controle.sairDoCampo()}
          aoEnviar={(evento) => {
            evento.preventDefault();
            controle.enviar();
          }}
          aoCancelar={() => controle.voltar()}
        />
      ) : null}
    </MolduraDoBalcao>
  );
}
