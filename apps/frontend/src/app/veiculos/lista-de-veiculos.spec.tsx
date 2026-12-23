import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { dicionarioPt } from '../../i18n/dicionario-pt';
import { t } from '../../i18n/textos';
import { corolla, fichaDoCorolla } from '../../veiculos/apoio-de-teste';
import type { VeiculoDaLista } from '../../veiculos/veiculos';
import { botoes, semApagar, semInternos, textoVisivel } from '../clientes/apoio-de-teste';
import { FichaDoVeiculo } from './ficha-do-veiculo';
import { ListaDeVeiculos, type PropriedadesDaListaDeVeiculos } from './lista-de-veiculos';
import { VeiculosDoCliente } from './veiculos-do-cliente';

const nada = (): void => undefined;
const lista = (parte: Partial<PropriedadesDaListaDeVeiculos> = {}): string =>
  renderToStaticMarkup(
    <ListaDeVeiculos
      textos={t}
      papel="dono"
      veiculos={[corolla]}
      cortada={false}
      busca=""
      buscaAplicada=""
      incluirClienteArquivado={false}
      incluirArquivados={false}
      falha={null}
      aoMudarBusca={nada}
      aoProcurar={nada}
      aoVerTodos={nada}
      aoTentarDeNovo={nada}
      aoMudarClienteArquivado={nada}
      aoMudarArquivados={nada}
      aoAbrir={nada}
      aoCadastrar={nada}
      {...parte}
    />,
  );

const vencido: VeiculoDaLista = { ...corolla, vencimentoShaken: '2026-01-15', vencido: true };
const doArquivadoParaODono: VeiculoDaLista = {
  ...corolla,
  cliente: { id: fichaDoCorolla.cliente.id, nome: '山田太郎', arquivado: true },
};
const doArquivadoParaOMecanico: VeiculoDaLista = {
  ...corolla,
  cliente: { id: null, nome: null, arquivado: true },
};

describe('a lista de veículos (DOC-03 §6)', () => {
  test('mostra a placa como foi digitada, modelo, cliente e a data do shaken', () => {
    const texto = textoVisivel(lista());
    for (const parte of ['品川 300 あ 12-34', 'Toyota Corolla', '山田太郎', '31/03/2027']) {
      expect(texto).toContain(parte);
    }
    expect(texto).not.toContain(dicionarioPt['veiculos.vencido']);
    expect(() => semInternos(lista())).not.toThrow();
    expect(() => semApagar(lista())).not.toThrow();
  });

  test('"Vencido" sai em TEXTO (RG-011)', () => {
    expect(textoVisivel(lista({ veiculos: [vencido] }))).toContain('15/01/2026 Vencido');
  });

  test('não há janela de 90, 60 ou 30 dias: é do DOC-06', () => {
    expect(textoVisivel(lista({ veiculos: [vencido, corolla] }))).not.toMatch(
      /\b(90|60|30) dias|vence em/i,
    );
  });

  test('ADR-0027, mecânico: "Cliente arquivado" em texto, sem nome', () => {
    const texto = textoVisivel(lista({ papel: 'mecanico', veiculos: [doArquivadoParaOMecanico] }));
    expect(texto).toContain('Cliente arquivado');
    expect(texto).not.toContain('山田太郎');
  });

  test('ADR-0027, dono: o nome, marcado como arquivado em texto', () => {
    expect(textoVisivel(lista({ veiculos: [doArquivadoParaODono] }))).toContain(
      '山田太郎 Arquivado',
    );
  });

  test('a opção de procurar por cliente arquivado é só do dono', () => {
    expect(lista()).toMatch(/type="checkbox"/);
    expect(lista({ papel: 'mecanico' })).not.toMatch(/type="checkbox"|arquivad/i);
  });

  test('ADR-0028: o dono tem o filtro de veículos arquivados; o mecânico não', () => {
    expect(textoVisivel(lista())).toContain(dicionarioPt['veiculos.arquivados.incluir']);
    expect(lista()).toMatch(/name="arquivados"/);
    expect(lista({ papel: 'mecanico' })).not.toMatch(/name="arquivados"/);
  });

  test('ADR-0028: o veículo arquivado vem marcado em TEXTO (RG-011), e só ele', () => {
    const guardado = { ...corolla, arquivado: true };
    expect(textoVisivel(lista({ veiculos: [guardado] }))).toContain(
      '品川 300 あ 12-34 Veículo arquivado',
    );
    expect(textoVisivel(lista({ veiculos: [corolla] }))).not.toContain(
      dicionarioPt['veiculos.arquivado'],
    );
  });

  test('lista que falhou tem como tentar de novo, sem cartão vazio', () => {
    const html = lista({ veiculos: null, falha: { chave: 'erro.indisponivel' } });
    expect(botoes(html)).toContain(dicionarioPt['falha.tentar-de-novo']);
    expect(html).not.toContain('<section');
  });

  test('carregando, vazia e cortada dizem em texto', () => {
    expect(textoVisivel(lista({ veiculos: null }))).toContain(dicionarioPt['veiculos.carregando']);
    expect(textoVisivel(lista({ veiculos: [] }))).toContain(dicionarioPt['veiculos.vazia']);
    expect(textoVisivel(lista({ cortada: true }))).toContain(dicionarioPt['veiculos.cortada']);
  });
});

describe('a ficha do veículo', () => {
  const ficha = (parte: Partial<Parameters<typeof FichaDoVeiculo>[0]> = {}): string =>
    renderToStaticMarkup(
      <FichaDoVeiculo
        textos={t}
        papel="dono"
        ficha={fichaDoCorolla}
        avisos={[]}
        ocupada={false}
        falha={null}
        aoEditar={nada}
        aoArquivar={nada}
        aoDesarquivar={nada}
        aoVoltar={nada}
        {...parte}
      />,
    );
  const doArquivado = {
    ...fichaDoCorolla,
    cliente: { ...fichaDoCorolla.cliente, arquivado: true },
  };

  test.each(['dono', 'mecanico'] as const)(
    'ADR-0027: ao abrir, o %s vê o nome do cliente arquivado, marcado',
    (papel) => {
      expect(textoVisivel(ficha({ papel, ficha: doArquivado }))).toContain('山田太郎 Arquivado');
    },
  );

  test('quilometragem com separador de milhar, e vencido em texto', () => {
    const html = ficha({ ficha: { ...fichaDoCorolla, vencido: true } });
    expect(textoVisivel(html)).toContain('82.000 km');
    expect(textoVisivel(html)).toContain('31/03/2027 Vencido');
    expect(() => semInternos(html)).not.toThrow();
    expect(() => semApagar(html)).not.toThrow();
  });

  test('os avisos saem em texto', () => {
    const html = ficha({ avisos: ['VEI_PLACA_NAO_PARECE_JAPONESA', 'VEI_QUILOMETRAGEM_MENOR'] });
    expect(textoVisivel(html)).toContain(dicionarioPt['aviso.veiculo.placa-nao-parece-japonesa']);
    expect(textoVisivel(html)).toContain(dicionarioPt['aviso.veiculo.quilometragem-menor']);
    expect(() => semInternos(html)).not.toThrow();
  });

  test('RN-03-011: o mecânico não vê arquivar nem desarquivar', () => {
    expect(botoes(ficha({ papel: 'mecanico' }))).toEqual(['Editar', 'Voltar']);
    const arquivado = { ...fichaDoCorolla, arquivado: true };
    expect(botoes(ficha({ papel: 'mecanico', ficha: arquivado }))).toEqual(['Editar', 'Voltar']);
    expect(botoes(ficha())).toEqual(['Editar', 'Arquivar', 'Voltar']);
    expect(botoes(ficha({ ficha: arquivado }))).toEqual(['Editar', 'Desarquivar', 'Voltar']);
  });
});

describe('os veículos dentro da ficha do cliente', () => {
  const desenhar = (parte: Partial<Parameters<typeof VeiculosDoCliente>[0]> = {}): string =>
    renderToStaticMarkup(
      <VeiculosDoCliente
        textos={t}
        clienteArquivado={false}
        carregado={{ lista: { veiculos: [corolla], cortada: false } }}
        aoAbrir={nada}
        aoCadastrar={nada}
        aoTentarDeNovo={nada}
        {...parte}
      />,
    );

  test('lista os veículos e oferece cadastrar', () => {
    expect(textoVisivel(desenhar())).toContain('品川 300 あ 12-34');
    expect(botoes(desenhar())).toContain('Cadastrar veículo');
    expect(() => semInternos(desenhar())).not.toThrow();
  });

  test('cliente arquivado não recebe veículo', () => {
    expect(botoes(desenhar({ clienteArquivado: true }))).not.toContain('Cadastrar veículo');
  });

  test('falha: diz em texto e oferece tentar de novo', () => {
    const html = desenhar({ carregado: { lista: null } });
    expect(textoVisivel(html)).toContain(dicionarioPt['veiculos.do-cliente.falha']);
    expect(botoes(html)).toContain('Tentar de novo');
  });
});
