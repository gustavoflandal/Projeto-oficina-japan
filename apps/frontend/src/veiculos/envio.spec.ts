/**
 * A armadilha do RG-002: para a API, nulo APAGA e responde 200. Aqui se prova que só a caixa
 * marcada produz nulo — no corpo que sai daqui, já passado por JSON, como vai na rede.
 */
import { describe, expect, test } from 'vitest';
import { fichaDoCorolla } from './apoio-de-teste';
import { montarEnvio } from './envio';
import { rascunhoDaFicha, RASCUNHO_DE_VEICULO_VAZIO, type RascunhoDeVeiculo } from './rascunho';

const naRede = (valor: unknown): unknown => JSON.parse(JSON.stringify(valor));
const aberto = rascunhoDaFicha(fichaDoCorolla);
const editar = (parte: Partial<RascunhoDeVeiculo>) =>
  montarEnvio({ ...aberto, ...parte }, fichaDoCorolla);

describe('edição: só vai o que mudou', () => {
  test('gravar sem mexer manda um corpo vazio: nada é regravado', () => {
    expect(montarEnvio(aberto, fichaDoCorolla)).toEqual({ ok: true, corpo: {} });
  });

  test('a data aparece como dd/mm/aaaa', () => {
    expect(aberto.vencimentoShaken).toBe('31/03/2027');
  });

  test.each([
    ['quilometragem', '82.000'],
    ['quilometragem', ' 82000 '],
    ['ano', '２０１８'],
    ['vencimentoShaken', '2027-03-31'],
  ] as const)('%s escrito de outro jeito e igual ao gravado não vai', (campo, texto) => {
    expect(editar({ [campo]: texto })).toEqual({ ok: true, corpo: {} });
  });

  test('quilometragem nova vai como número inteiro', () => {
    const envio = editar({ quilometragem: '90.500' });
    expect(naRede(envio)).toEqual({ ok: true, corpo: { quilometragem: 90500 } });
  });

  test('trocar o dono manda o cliente; o resto fica', () => {
    const cliente = { id: '0c000000-0000-4000-8000-0000000000b2', nome: 'G', arquivado: false };
    expect(editar({ cliente })).toEqual({ ok: true, corpo: { clienteId: cliente.id } });
  });
});

describe('a armadilha: nada digitado errado vira nulo (RG-002)', () => {
  test.each([
    ['vírgula decimal', '82000,5', 'erro.veiculo.quilometragem-invalida'],
    ['ponto de milhar com vírgula', '82.000,5', 'erro.veiculo.quilometragem-invalida'],
    ['milhar torto', '82.00', 'erro.veiculo.quilometragem-invalida'],
    ['texto', 'oitenta mil', 'erro.veiculo.quilometragem-invalida'],
    ['unidade junto', '82000 km', 'erro.veiculo.quilometragem-invalida'],
    ['campo vazio', '', 'erro.veiculo.quilometragem-esvaziada'],
    ['só espaço', '   ', 'erro.veiculo.quilometragem-esvaziada'],
    ['espaço de largura total', '　', 'erro.veiculo.quilometragem-esvaziada'],
  ])('%s: recusa no campo, e nenhum pedido é montado', (_caso, texto, chave) => {
    expect(editar({ quilometragem: texto })).toEqual({ ok: false, campo: 'quilometragem', chave });
  });

  test.each(['ano', 'vencimentoShaken'] as const)('%s esvaziado sem marcar é recusado', (campo) => {
    expect(editar({ [campo]: '' })).toMatchObject({ ok: false, campo });
  });

  test.each(['ano', 'vencimentoShaken'] as const)('%s que não se entende é recusado', (campo) => {
    expect(editar({ [campo]: 'x' })).toMatchObject({ ok: false, campo });
  });

  test.each(['82000,5', '82.000,5', 'abc'])('no cadastro, "%s" também é recusado', (texto) => {
    const envio = montarEnvio(
      { ...RASCUNHO_DE_VEICULO_VAZIO, cliente: fichaDoCorolla.cliente, quilometragem: texto },
      null,
    );
    expect(envio).toMatchObject({ ok: false, campo: 'quilometragem' });
  });
});

describe('limpar de propósito é explícito', () => {
  test.each(['ano', 'quilometragem', 'vencimentoShaken'] as const)(
    'a caixa de %s marcada manda nulo, e só dele',
    (campo) => {
      const envio = editar({ limpar: { ...aberto.limpar, [campo]: true } });
      expect(naRede(envio)).toEqual({ ok: true, corpo: { [campo]: null } });
    },
  );

  test('marcada sobre o que já não tinha valor, não manda nada', () => {
    const semKm = { ...fichaDoCorolla, quilometragem: null };
    const rascunho = rascunhoDaFicha(semKm);
    expect(
      montarEnvio({ ...rascunho, limpar: { ...rascunho.limpar, quilometragem: true } }, semKm),
    ).toEqual({ ok: true, corpo: {} });
  });

  test('o que não tinha valor e continua vazio não é recusado nem mandado', () => {
    const semKm = { ...fichaDoCorolla, quilometragem: null };
    expect(montarEnvio(rascunhoDaFicha(semKm), semKm)).toEqual({ ok: true, corpo: {} });
  });
});

describe('cadastro', () => {
  const novo = {
    ...RASCUNHO_DE_VEICULO_VAZIO,
    placa: '品川 300 あ 12-34',
    modelo: 'Corolla',
    cliente: fichaDoCorolla.cliente,
  };

  test('campo de medida vazio não vai: nem nulo, nem zero', () => {
    const envio = montarEnvio(novo, null);
    expect(naRede(envio)).toEqual({
      ok: true,
      corpo: {
        placa: novo.placa,
        clienteId: fichaDoCorolla.cliente.id,
        modelo: 'Corolla',
        observacao: '',
      },
    });
  });

  test('preenchido vai convertido', () => {
    const envio = montarEnvio(
      { ...novo, ano: '2018', quilometragem: '82.000', vencimentoShaken: '31/03/2027' },
      null,
    );
    expect(envio).toMatchObject({
      corpo: { ano: 2018, quilometragem: 82000, vencimentoShaken: '2027-03-31' },
    });
  });

  test('sem cliente escolhido não se monta pedido', () => {
    expect(montarEnvio({ ...novo, cliente: null }, null)).toMatchObject({
      ok: false,
      campo: 'clienteId',
    });
  });
});
