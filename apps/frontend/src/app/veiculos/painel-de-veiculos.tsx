/**
 * Qual tela de veículo desenhar. AQUI NÃO HÁ LÓGICA: estado em `veiculos/estado-de-veiculos.ts`,
 * pedidos em `veiculos/controle-de-veiculos.ts`. A sessão é do painel do balcão, que chama isto.
 */
import type { ReactElement } from 'react';
import type { EstadoDoPainel } from '../../clientes/estado-do-painel';
import type { ChaveDeTexto } from '../../i18n/dicionario-pt';
import type { Papel } from '../../sessao/ler-sessao';
import type { ControleDeVeiculos } from '../../veiculos/controle-de-veiculos';
import { FichaDoVeiculo } from './ficha-do-veiculo';
import { FormularioDeVeiculo } from './formulario-de-veiculo';
import { ListaDeVeiculos } from './lista-de-veiculos';

export function PainelDeVeiculos({
  textos,
  papel,
  estado,
  controle,
}: {
  readonly textos: (chave: ChaveDeTexto) => string;
  readonly papel: Papel;
  readonly estado: EstadoDoPainel;
  readonly controle: ControleDeVeiculos;
}): ReactElement {
  const { veiculos, falha, ocupada } = estado;
  const { visao } = veiculos;
  if (visao.tipo === 'LISTA') {
    return (
      <ListaDeVeiculos
        textos={textos}
        papel={papel}
        veiculos={veiculos.lista === null ? null : veiculos.lista.veiculos}
        cortada={veiculos.lista !== null && veiculos.lista.cortada}
        busca={veiculos.busca}
        buscaAplicada={veiculos.buscaAplicada}
        incluirClienteArquivado={veiculos.incluirClienteArquivado}
        incluirArquivados={veiculos.incluirArquivados}
        falha={falha}
        aoMudarBusca={(texto) => controle.mudarBusca(texto)}
        aoProcurar={(evento) => {
          evento.preventDefault();
          controle.procurar();
        }}
        aoVerTodos={() => controle.verTodos()}
        aoTentarDeNovo={() => controle.tentarListaDeNovo()}
        aoMudarClienteArquivado={(incluir) => controle.mudarClienteArquivado(incluir)}
        aoMudarArquivados={(incluir) => controle.mudarArquivados(incluir)}
        aoAbrir={(veiculo) => controle.abrir(veiculo)}
        aoCadastrar={() => controle.cadastrar()}
      />
    );
  }
  if (visao.tipo === 'FICHA') {
    return (
      <FichaDoVeiculo
        textos={textos}
        papel={papel}
        ficha={visao.ficha}
        avisos={visao.avisos}
        ocupada={ocupada}
        falha={falha}
        aoEditar={() => controle.editar()}
        aoArquivar={() => controle.mudarArquivado(true)}
        aoDesarquivar={() => controle.mudarArquivado(false)}
        aoVoltar={() => controle.voltar()}
      />
    );
  }
  return (
    <FormularioDeVeiculo
      textos={textos}
      modo={visao.tipo}
      rascunho={veiculos.rascunho}
      original={visao.tipo === 'EDICAO' ? visao.ficha : null}
      seletor={veiculos.seletor}
      falha={falha}
      enviando={ocupada}
      aoMudar={(campo, valor) => controle.digitar(campo, valor)}
      aoMarcarLimpar={(campo, limpar) => controle.marcarLimpar(campo, limpar)}
      aoMudarBuscaDeCliente={(texto) => controle.mudarBuscaDeCliente(texto)}
      aoProcurarCliente={() => controle.procurarCliente()}
      aoEscolherCliente={(cliente) => controle.escolherCliente(cliente)}
      aoTrocarCliente={() => controle.trocarCliente()}
      aoEnviar={(evento) => {
        evento.preventDefault();
        controle.enviar();
      }}
      aoCancelar={() => controle.voltar()}
    />
  );
}
