import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { dicionarioPt } from '../../i18n/dicionario-pt';
import { t } from '../../i18n/textos';
import { fichaDoCorolla } from '../../veiculos/apoio-de-teste';
import { LIMITES_DO_VEICULO } from '../../veiculos/campos-do-formulario';
import { rascunhoDaFicha, RASCUNHO_DE_VEICULO_VAZIO } from '../../veiculos/rascunho';
import { botoes, semApagar, semInternos, textoVisivel } from '../clientes/apoio-de-teste';
import { RascunhoDeVeiculoGuardado } from '../clientes/rascunho-guardado';
import {
  FormularioDeVeiculo,
  type PropriedadesDoFormularioDeVeiculo,
} from './formulario-de-veiculo';
import PaginaDeVeiculos from './page';

const nada = (): void => undefined;
const SELETOR = { busca: '', opcoes: null, cortada: false, procurando: false };
const form = (parte: Partial<PropriedadesDoFormularioDeVeiculo> = {}): string =>
  renderToStaticMarkup(
    <FormularioDeVeiculo
      textos={t}
      modo="CADASTRO"
      rascunho={RASCUNHO_DE_VEICULO_VAZIO}
      original={null}
      seletor={SELETOR}
      falha={null}
      enviando={false}
      aoMudar={nada}
      aoMarcarLimpar={nada}
      aoMudarBuscaDeCliente={nada}
      aoProcurarCliente={nada}
      aoEscolherCliente={nada}
      aoTrocarCliente={nada}
      aoEnviar={nada}
      aoCancelar={nada}
      {...parte}
    />,
  );
const edicao = (parte: Partial<PropriedadesDoFormularioDeVeiculo> = {}): string =>
  form({
    modo: 'EDICAO',
    original: fichaDoCorolla,
    rascunho: rascunhoDaFicha(fichaDoCorolla),
    ...parte,
  });

describe('cadastro e edição de veículo (DOC-03 §6)', () => {
  test('RG-002: ano, quilometragem e data são campos de TEXTO — number e date entregam vazio', () => {
    const html = form();
    for (const id of ['ano', 'quilometragem', 'vencimentoShaken']) {
      const campo = new RegExp(`<input[^>]*id="${id}"[^>]*>`).exec(html)?.[0];
      expect(campo).toContain('type="text"');
    }
    expect(html).not.toMatch(/type="(number|date)"/);
  });

  test('tem os sete campos e não tem chassi, cor, combustível nem apagar', () => {
    const texto = textoVisivel(form());
    for (const rotulo of [
      'Placa',
      'Cliente',
      'Modelo',
      'Ano',
      'Quilometragem',
      'Vencimento',
      'Observação',
    ]) {
      expect(texto).toContain(rotulo);
    }
    expect(texto).not.toMatch(/chassi|\bcor\b|combustível|車検証/i);
    expect(() => semApagar(form())).not.toThrow();
    expect(() => semApagar(edicao())).not.toThrow();
    expect(() => semInternos(edicao())).not.toThrow();
  });

  test('a ajuda da placa fala em kana, que é da chapa japonesa', () => {
    expect(textoVisivel(form())).toContain(dicionarioPt['veiculo.placa.ajuda']);
  });

  test('os limites são os do backend', () => {
    const backend = readFileSync(
      new URL('../../../../backend/src/cadastro/veiculo.service.ts', import.meta.url),
      'utf8',
    );
    const { placa, modelo, observacao } = LIMITES_DO_VEICULO;
    expect(backend).toContain(
      `const LIMITES = { placa: ${placa}, modelo: ${modelo}, observacao: ${observacao} } as const;`,
    );
  });

  test('a caixa de "deixar sem" só existe na edição e onde há valor', () => {
    expect(form()).not.toContain('type="checkbox"');
    expect(edicao().match(/type="checkbox"/g)).toHaveLength(3);
    const semKm = { ...fichaDoCorolla, quilometragem: null };
    const html = edicao({ original: semKm, rascunho: rascunhoDaFicha(semKm) });
    expect(html).not.toContain('limpar-quilometragem');
    expect(html).toContain('limpar-ano');
  });

  test('marcada, o campo fica desabilitado', () => {
    const rascunho = rascunhoDaFicha(fichaDoCorolla);
    const html = edicao({
      rascunho: { ...rascunho, limpar: { ...rascunho.limpar, quilometragem: true } },
    });
    expect(html).toMatch(/<input id="quilometragem"[^>]*disabled=""/);
  });

  test('o seletor mostra só as opções que recebe, sem identificador', () => {
    const html = form({
      seletor: {
        ...SELETOR,
        opcoes: [
          {
            id: fichaDoCorolla.cliente.id,
            nome: '山田太郎',
            telefone: '090',
            veiculos: 1,
            arquivado: false,
          },
        ],
      },
    });
    expect(botoes(html)).toContain('山田太郎 · 090');
    expect(() => semInternos(html)).not.toThrow();
  });

  test('cliente arquivado que JÁ é o dono aparece marcado, com a opção de trocar', () => {
    const rascunho = rascunhoDaFicha({
      ...fichaDoCorolla,
      cliente: { ...fichaDoCorolla.cliente, arquivado: true },
    });
    const html = edicao({ rascunho });
    expect(textoVisivel(html)).toContain('山田太郎 Arquivado');
    expect(botoes(html)).toContain('Trocar de cliente');
  });

  test('a recusa vai junto do campo, que é marcado como inválido', () => {
    const html = edicao({
      falha: { chave: 'erro.veiculo.quilometragem-invalida', campo: 'quilometragem' },
    });
    expect(html).toMatch(/<input id="quilometragem"[^>]*aria-invalid="true"/);
    expect(html).toContain('id="erro-quilometragem"');
  });

  test('o que estava digitado quando a sessão caiu sai como texto, sem identificador', () => {
    const html = renderToStaticMarkup(
      <RascunhoDeVeiculoGuardado textos={t} rascunho={rascunhoDaFicha(fichaDoCorolla)} />,
    );
    expect(textoVisivel(html)).toContain('山田太郎');
    expect(textoVisivel(html)).toContain('82000');
    expect(html).not.toMatch(/<input/);
    expect(() => semInternos(html)).not.toThrow();
  });
});

describe('a página de veículos, e o componente sem lógica', () => {
  test('antes de saber da sessão não mostra nada da oficina', () => {
    expect(textoVisivel(renderToStaticMarkup(<PaginaDeVeiculos />))).toBe(
      dicionarioPt['sessao.abrindo'],
    );
  });

  test.each(['painel-de-veiculos', 'formulario-de-veiculo', 'lista-de-veiculos'])(
    '%s não fala com a rede nem altera o estado',
    (arquivo) => {
      const fonte = readFileSync(new URL(`./${arquivo}.tsx`, import.meta.url), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      expect(fonte).not.toMatch(/\bfetch\(|\.then\(|\bawait\b|\breduzir\b|\bdespachar\b|useState/);
      expect(fonte).not.toMatch(/montarEnvio|lerInteiro|lerData|Number\(|parseInt/);
    },
  );
});
