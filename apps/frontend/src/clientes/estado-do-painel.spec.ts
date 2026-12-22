import { describe, expect, test } from 'vitest';
import type { Cliente, FichaDoCliente } from './clientes';
import {
  ehRecusaDePermissao,
  ESTADO_INICIAL,
  falhaDe,
  RASCUNHO_VAZIO,
  reduzir,
  temRascunho,
  type EstadoDoPainel,
  type Evento,
} from './estado-do-painel';
import { chaveDoCodigo } from './texto-do-codigo';
import type { SessaoDaTela } from '../sessao/ler-sessao';

const T0 = Date.parse('2027-04-01T08:00:00+09:00');
const doDono: SessaoDaTela = {
  expiraEm: T0 + 900_000,
  terminaEm: T0 + 43_200_000,
  idioma: 'pt',
  papel: 'dono',
};
const doMecanico: SessaoDaTela = { ...doDono, papel: 'mecanico' };

const cliente: Cliente = {
  id: '0c000000-0000-4000-8000-00000000000c',
  nome: '山田太郎',
  leitura: 'ヤマダタロウ',
  telefone: '090-1234-5678',
  veiculos: 1,
  arquivado: false,
};
const ficha: FichaDoCliente = { ...cliente, observacao: null };

const aplicar = (eventos: readonly Evento[], de: EstadoDoPainel = ESTADO_INICIAL): EstadoDoPainel =>
  eventos.reduce(reduzir, de);

const aberto = (sessao: SessaoDaTela = doDono): EstadoDoPainel =>
  aplicar([
    { tipo: 'SESSAO_ABERTA', sessao },
    { tipo: 'LISTA_CHEGOU', clientes: [cliente], cortada: false },
  ]);

/** O balcão às 20h, com um cadastro pela metade. */
const cadastroPelaMetade = (): EstadoDoPainel =>
  aplicar(
    [
      { tipo: 'CADASTRO_ABERTO' },
      { tipo: 'CAMPO_DIGITADO', campo: 'nome', valor: 'Gustavo Silva' },
      { tipo: 'CAMPO_DIGITADO', campo: 'telefone', valor: '090-1234-5678' },
      { tipo: 'CAMPO_DIGITADO', campo: 'observacao', valor: 'Carro chega amanhã cedo' },
      { tipo: 'PARECIDOS_CHEGARAM', clientes: [cliente], cortada: false },
    ],
    aberto(),
  );

describe('a sessão cai no meio do trabalho, e o que foi digitado fica (ADR-0021)', () => {
  test('sessão encerrada no meio do cadastro: a tela pede entrada, e o rascunho continua inteiro', () => {
    const antes = cadastroPelaMetade();
    const depois = reduzir(antes, { tipo: 'SESSAO_ENCERRADA' });
    expect(depois.fase).toBe('ENCERRADA');
    expect(depois.sessao).toBeNull();
    expect(depois.visao).toEqual({ tipo: 'CADASTRO' });
    expect(depois.rascunho).toEqual({
      nome: 'Gustavo Silva',
      leitura: '',
      telefone: '090-1234-5678',
      observacao: 'Carro chega amanhã cedo',
    });
    expect(temRascunho(depois)).toBe(true);
  });

  test('entrando de novo, a tela volta ao MESMO formulário, com tudo o que estava digitado', () => {
    const antes = cadastroPelaMetade();
    const depois = aplicar(
      [{ tipo: 'SESSAO_ENCERRADA' }, { tipo: 'SESSAO_ABERTA', sessao: doDono }],
      antes,
    );
    expect(depois.fase).toBe('ABERTA');
    expect(depois.visao).toEqual(antes.visao);
    expect(depois.rascunho).toEqual(antes.rascunho);
    expect(depois.parecidos).toEqual(antes.parecidos);
  });

  test('o mesmo vale no meio de uma edição: a ficha em edição e o rascunho ficam', () => {
    const editando = aplicar(
      [
        { tipo: 'FICHA_CHEGOU', ficha },
        { tipo: 'EDICAO_ABERTA' },
        { tipo: 'CAMPO_DIGITADO', campo: 'telefone', valor: '080-9999-0000' },
      ],
      aberto(),
    );
    const depois = aplicar(
      [{ tipo: 'SESSAO_ENCERRADA' }, { tipo: 'SESSAO_ABERTA', sessao: doMecanico }],
      editando,
    );
    expect(depois.visao).toEqual({ tipo: 'EDICAO', ficha });
    expect(depois.rascunho.telefone).toBe('080-9999-0000');
    expect(depois.rascunho.nome).toBe('山田太郎');
  });

  test('sessão encerrada durante a gravação: o envio para de girar e nada do rascunho se perde', () => {
    const gravando = reduzir(cadastroPelaMetade(), { tipo: 'OCUPOU' });
    expect(gravando.ocupada).toBe(true);
    const depois = reduzir(gravando, { tipo: 'SESSAO_ENCERRADA' });
    expect(depois.ocupada).toBe(false);
    expect(depois.rascunho.nome).toBe('Gustavo Silva');
  });

  test('a lista some com a sessão: quem entrar depois recebe a lista da sua oficina, pedida de novo', () => {
    const depois = reduzir(aberto(), { tipo: 'SESSAO_ENCERRADA' });
    expect(depois.lista).toBeNull();
  });

  test('renovar o prazo não mexe em mais nada', () => {
    const antes = cadastroPelaMetade();
    const depois = reduzir(antes, { tipo: 'PRAZO_RENOVADO', expiraEm: T0 + 1_800_000 });
    expect(depois).toEqual({ ...antes, sessao: { ...doDono, expiraEm: T0 + 1_800_000 } });
  });

  test('sem nada digitado não há rascunho a guardar', () => {
    expect(temRascunho(aberto())).toBe(false);
    expect(temRascunho(reduzir(aberto(), { tipo: 'CADASTRO_ABERTO' }))).toBe(false);
    expect(
      temRascunho(
        aplicar(
          [
            { tipo: 'CADASTRO_ABERTO' },
            { tipo: 'CAMPO_DIGITADO', campo: 'nome', valor: ' ' },
          ],
          aberto(),
        ),
      ),
    ).toBe(true);
  });

  test('falha ao gravar também não apaga o rascunho', () => {
    const depois = aplicar(
      [{ tipo: 'OCUPOU' }, { tipo: 'FALHOU', falha: { chave: 'erro.indisponivel' } }],
      cadastroPelaMetade(),
    );
    expect(depois.ocupada).toBe(false);
    expect(depois.falha).toEqual({ chave: 'erro.indisponivel' });
    expect(depois.rascunho.nome).toBe('Gustavo Silva');
    expect(depois.visao).toEqual({ tipo: 'CADASTRO' });
  });
});

describe('arquivados: o estado do mecânico nunca pede (RN-02-013 [INVIOLÁVEL])', () => {
  test('o dono marca e a lista é pedida de novo com arquivados', () => {
    const depois = reduzir(aberto(doDono), {
      tipo: 'LISTA_PEDIDA',
      busca: '',
      incluirArquivados: true,
    });
    expect(depois.incluirArquivados).toBe(true);
    expect(depois.lista).toBeNull();
  });

  test('o mecânico não consegue marcar, nem por evento forjado', () => {
    const depois = reduzir(aberto(doMecanico), {
      tipo: 'LISTA_PEDIDA',
      busca: '',
      incluirArquivados: true,
    });
    expect(depois.incluirArquivados).toBe(false);
  });

  test('dono que marcou, saiu, e voltou mecânico: a marca cai, e a lista é pedida de novo', () => {
    const marcado = aplicar(
      [
        { tipo: 'LISTA_PEDIDA', busca: '', incluirArquivados: true },
        { tipo: 'LISTA_CHEGOU', clientes: [{ ...cliente, arquivado: true }], cortada: false },
      ],
      aberto(doDono),
    );
    const depois = aplicar(
      [{ tipo: 'SESSAO_ENCERRADA' }, { tipo: 'SESSAO_ABERTA', sessao: doMecanico }],
      marcado,
    );
    expect(depois.incluirArquivados).toBe(false);
    expect(depois.lista).toBeNull();
  });

  test('papel relido como mecânico com a sessão aberta: a marca cai e a lista com arquivados some', () => {
    const marcado = aplicar(
      [
        { tipo: 'LISTA_PEDIDA', busca: '', incluirArquivados: true },
        { tipo: 'LISTA_CHEGOU', clientes: [{ ...cliente, arquivado: true }], cortada: false },
      ],
      aberto(doDono),
    );
    const depois = reduzir(marcado, { tipo: 'SESSAO_ABERTA', sessao: doMecanico });
    expect(depois.incluirArquivados).toBe(false);
    expect(depois.lista).toBeNull();
  });

  test('sem sessão ninguém marca', () => {
    const depois = reduzir(ESTADO_INICIAL, { tipo: 'LISTA_PEDIDA', busca: '', incluirArquivados: true });
    expect(depois.incluirArquivados).toBe(false);
  });
});

describe('navegação', () => {
  test('começa abrindo, sem sessão e sem lista', () => {
    expect(ESTADO_INICIAL).toMatchObject({
      fase: 'ABRINDO',
      sessao: null,
      lista: null,
      visao: { tipo: 'LISTA' },
      rascunho: RASCUNHO_VAZIO,
      incluirArquivados: false,
    });
  });

  test('a lista guarda a notícia de corte e a busca aplicada', () => {
    const depois = aplicar(
      [
        { tipo: 'BUSCA_DIGITADA', texto: 'やまだ' },
        { tipo: 'LISTA_PEDIDA', busca: 'やまだ', incluirArquivados: false },
        { tipo: 'LISTA_CHEGOU', clientes: [cliente], cortada: true },
      ],
      aberto(),
    );
    expect(depois.busca).toBe('やまだ');
    expect(depois.buscaAplicada).toBe('やまだ');
    expect(depois.lista).toEqual({ clientes: [cliente], cortada: true });
  });

  test('gravou: abre a ficha, limpa o rascunho e marca a lista para ser pedida de novo', () => {
    const depois = aplicar(
      [{ tipo: 'OCUPOU' }, { tipo: 'FICHA_CHEGOU', ficha }],
      cadastroPelaMetade(),
    );
    expect(depois.visao).toEqual({ tipo: 'FICHA', ficha });
    expect(depois.rascunho).toEqual(RASCUNHO_VAZIO);
    expect(depois.parecidos).toEqual({ clientes: [], cortada: false });
    expect(depois.ocupada).toBe(false);
    expect(depois.lista).toBeNull();
  });

  test('só abrir a ficha não joga a lista fora; voltar de uma gravação, sim', () => {
    const aberta = reduzir(aberto(), { tipo: 'FICHA_ABERTA', ficha });
    expect(aberta.visao).toEqual({ tipo: 'FICHA', ficha });
    expect(aberta.lista).toEqual({ clientes: [cliente], cortada: false });
    expect(reduzir(aberto(), { tipo: 'FICHA_CHEGOU', ficha }).lista).toBeNull();
  });

  test('editar parte dos dados gravados, com vazio onde não há valor', () => {
    const depois = aplicar(
      [{ tipo: 'FICHA_CHEGOU', ficha }, { tipo: 'EDICAO_ABERTA' }],
      aberto(),
    );
    expect(depois.visao).toEqual({ tipo: 'EDICAO', ficha });
    expect(depois.rascunho).toEqual({
      nome: '山田太郎',
      leitura: 'ヤマダタロウ',
      telefone: '090-1234-5678',
      observacao: '',
    });
  });

  test('cancelar o cadastro volta à lista; cancelar a edição volta à ficha; os dois descartam o rascunho', () => {
    const doCadastro = reduzir(cadastroPelaMetade(), { tipo: 'VOLTOU' });
    expect(doCadastro.visao).toEqual({ tipo: 'LISTA' });
    expect(doCadastro.rascunho).toEqual(RASCUNHO_VAZIO);
    const daEdicao = aplicar(
      [
        { tipo: 'FICHA_CHEGOU', ficha },
        { tipo: 'EDICAO_ABERTA' },
        { tipo: 'CAMPO_DIGITADO', campo: 'nome', valor: 'x' },
        { tipo: 'VOLTOU' },
      ],
      aberto(),
    );
    expect(daEdicao.visao).toEqual({ tipo: 'FICHA', ficha });
    expect(daEdicao.rascunho).toEqual(RASCUNHO_VAZIO);
    expect(aplicar([{ tipo: 'FICHA_CHEGOU', ficha }, { tipo: 'VOLTOU' }], aberto()).visao).toEqual({
      tipo: 'LISTA',
    });
  });

  test('parecidos que chegam depois de o cadastro fechar são descartados', () => {
    const depois = reduzir(aberto(), {
      tipo: 'PARECIDOS_CHEGARAM',
      clientes: [cliente],
      cortada: false,
    });
    expect(depois.parecidos).toEqual({ clientes: [], cortada: false });
  });

  test('digitar no campo culpado tira a mensagem dele; digitar em outro, não', () => {
    const comErro = reduzir(cadastroPelaMetade(), {
      tipo: 'FALHOU',
      falha: { chave: chaveDoCodigo('CLI_LEITURA_SO_KANA'), campo: 'leitura' },
    });
    expect(
      reduzir(comErro, { tipo: 'CAMPO_DIGITADO', campo: 'nome', valor: 'a' }).falha,
    ).not.toBeNull();
    expect(
      reduzir(comErro, { tipo: 'CAMPO_DIGITADO', campo: 'leitura', valor: 'ヤ' }).falha,
    ).toBeNull();
  });

  test('abertura indisponível, e nova tentativa', () => {
    const indisponivel = reduzir(ESTADO_INICIAL, { tipo: 'SESSAO_INDISPONIVEL' });
    expect(indisponivel.fase).toBe('INDISPONIVEL');
    expect(reduzir(indisponivel, { tipo: 'ABRINDO_DE_NOVO' }).fase).toBe('ABRINDO');
    // Sessão já aberta não é derrubada por uma leitura que falhou.
    expect(reduzir(aberto(), { tipo: 'SESSAO_INDISPONIVEL' }).fase).toBe('ABERTA');
  });
});

describe('falha de um pedido vira o que a tela mostra', () => {
  test('recusa com código conhecido: a chave do texto do código, e o campo', () => {
    expect(falhaDe({ situacao: 'RECUSADO', codigo: 'CLI_LEITURA_SO_KANA', campo: 'leitura' })).toEqual({
      chave: chaveDoCodigo('CLI_LEITURA_SO_KANA'),
      campo: 'leitura',
    });
  });

  test('recusa com código desconhecido: o texto genérico, nunca o código', () => {
    const falha = falhaDe({ situacao: 'RECUSADO', codigo: 'VEI_ALGO_NOVO' });
    expect(falha).toEqual({ chave: 'erro.desconhecido' });
    expect(JSON.stringify(falha)).not.toContain('VEI_ALGO_NOVO');
  });

  test('indisponível: o texto de indisponibilidade e o código para o suporte, se houver', () => {
    expect(falhaDe({ situacao: 'INDISPONIVEL', correlacao: 'abc-12345' })).toEqual({
      chave: 'erro.indisponivel',
      correlacao: 'abc-12345',
    });
    expect(falhaDe({ situacao: 'INDISPONIVEL' })).toEqual({ chave: 'erro.indisponivel' });
  });

  test('só a recusa por permissão manda reler o papel', () => {
    expect(ehRecusaDePermissao({ situacao: 'RECUSADO', codigo: 'SEG_SEM_PERMISSAO' })).toBe(true);
    expect(ehRecusaDePermissao({ situacao: 'RECUSADO', codigo: 'API_SEM_PERMISSAO' })).toBe(true);
    expect(ehRecusaDePermissao({ situacao: 'RECUSADO', codigo: 'CLI_NOME_OBRIGATORIO' })).toBe(false);
    expect(ehRecusaDePermissao({ situacao: 'INDISPONIVEL' })).toBe(false);
    expect(ehRecusaDePermissao({ situacao: 'SESSAO_ENCERRADA' })).toBe(false);
  });
});
