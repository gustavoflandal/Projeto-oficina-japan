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
  marca: 'A'.repeat(43),
};
const doMecanico: SessaoDaTela = { ...doDono, papel: 'mecanico' };
/** Outra pessoa, que entrou por fora da aba: outra sessão, outra marca (ADR-0026). */
const deQuemEntrou: SessaoDaTela = { ...doDono, papel: 'mecanico', marca: 'B'.repeat(43) };

const cliente: Cliente = {
  id: '0c000000-0000-4000-8000-00000000000c',
  nome: '山田太郎',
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

describe('a sessão cai no meio do trabalho (ADR-0021): o digitado fica à vista, e some com a sessão nova', () => {
  test('sessão encerrada no meio do cadastro: a tela pede entrada, e o rascunho continua inteiro', () => {
    const antes = cadastroPelaMetade();
    const depois = reduzir(antes, { tipo: 'SESSAO_ENCERRADA' });
    expect(depois.fase).toBe('ENCERRADA');
    expect(depois.sessao).toBeNull();
    expect(depois.visao).toEqual({ tipo: 'CADASTRO' });
    expect(depois.rascunho).toEqual({
      nome: 'Gustavo Silva',
      telefone: '090-1234-5678',
      observacao: 'Carro chega amanhã cedo',
    });
    expect(temRascunho(depois)).toBe(true);
  });

  test('SESSÃO NOVA na aba: o rascunho SOME — quem entra não herda o que o anterior digitou', () => {
    const depois = aplicar(
      [{ tipo: 'SESSAO_ENCERRADA' }, { tipo: 'SESSAO_ABERTA', sessao: doDono }],
      cadastroPelaMetade(),
    );
    expect(depois.fase).toBe('ABERTA');
    expect(depois.rascunho).toEqual(RASCUNHO_VAZIO);
    expect(depois.visao).toEqual({ tipo: 'LISTA' });
    expect(depois.parecidos).toEqual({ clientes: [], cortada: false });
    expect(temRascunho(depois)).toBe(false);
    // Nada do que o anterior deixou sobra em lugar nenhum do estado.
    expect(depois).toEqual({ ...ESTADO_INICIAL, fase: 'ABERTA', sessao: doDono });
    expect(JSON.stringify(depois)).not.toMatch(/Gustavo|090-1234|amanhã/);
  });

  test('o mesmo no meio de uma edição: a ficha do cliente e o rascunho somem com a sessão nova', () => {
    const editando = aplicar(
      [
        { tipo: 'FICHA_CHEGOU', ficha },
        { tipo: 'EDICAO_ABERTA' },
        { tipo: 'CAMPO_DIGITADO', campo: 'telefone', valor: '080-9999-0000' },
      ],
      aberto(),
    );
    const encerrada = reduzir(editando, { tipo: 'SESSAO_ENCERRADA' });
    expect(encerrada.rascunho.telefone).toBe('080-9999-0000');
    const depois = reduzir(encerrada, { tipo: 'SESSAO_ABERTA', sessao: doMecanico });
    expect(depois).toEqual({ ...ESTADO_INICIAL, fase: 'ABERTA', sessao: doMecanico });
  });

  test('ficha aberta, busca digitada e falha na tela também somem com a sessão nova', () => {
    const comTudo = aplicar(
      [
        { tipo: 'BUSCA_DIGITADA', texto: 'yamada' },
        { tipo: 'LISTA_PEDIDA', busca: 'yamada', incluirArquivados: true },
        { tipo: 'FICHA_ABERTA', ficha },
        { tipo: 'FALHOU', falha: { chave: 'erro.indisponivel', correlacao: 'abc-12345' } },
        { tipo: 'SESSAO_ENCERRADA' },
        { tipo: 'SESSAO_ABERTA', sessao: doDono },
      ],
      aberto(),
    );
    expect(comTudo).toEqual({ ...ESTADO_INICIAL, fase: 'ABERTA', sessao: doDono });
  });

  test('reler a sessão com ela ABERTA — o papel mudou — não é sessão nova: o rascunho fica', () => {
    const antes = cadastroPelaMetade();
    const depois = reduzir(antes, { tipo: 'SESSAO_ABERTA', sessao: doMecanico });
    expect(depois.rascunho).toEqual(antes.rascunho);
    expect(depois.visao).toEqual({ tipo: 'CADASTRO' });
  });

  test('sessão encerrada durante a gravação: o envio para de girar e o rascunho continua à vista', () => {
    const gravando = reduzir(cadastroPelaMetade(), { tipo: 'OCUPOU' });
    expect(gravando.ocupada).toBe(true);
    const depois = reduzir(gravando, { tipo: 'SESSAO_ENCERRADA' });
    expect(depois.ocupada).toBe(false);
    expect(depois.rascunho.nome).toBe('Gustavo Silva');
  });

  test('a lista some já quando a sessão cai', () => {
    const depois = reduzir(aberto(), { tipo: 'SESSAO_ENCERRADA' });
    expect(depois.lista).toBeNull();
  });

  test('renovar o prazo não mexe em mais nada', () => {
    const antes = cadastroPelaMetade();
    const depois = reduzir(antes, { tipo: 'PRAZO_RENOVADO', expiraEm: T0 + 1_800_000 });
    expect(depois).toEqual({ ...antes, sessao: { ...doDono, expiraEm: T0 + 1_800_000 } });
  });

  test('sem nada digitado não há rascunho a mostrar', () => {
    expect(temRascunho(aberto())).toBe(false);
    expect(temRascunho(reduzir(aberto(), { tipo: 'CADASTRO_ABERTO' }))).toBe(false);
    expect(
      temRascunho(
        aplicar(
          [{ tipo: 'CADASTRO_ABERTO' }, { tipo: 'CAMPO_DIGITADO', campo: 'nome', valor: ' ' }],
          aberto(),
        ),
      ),
    ).toBe(true);
  });

  test('falha ao gravar não apaga o rascunho', () => {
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

describe('sair de propósito: o estado da oficina vai embora inteiro', () => {
  test('saiu no meio de um cadastro: nada fica — nem rascunho, nem lista, nem sessão', () => {
    const depois = reduzir(cadastroPelaMetade(), { tipo: 'SAIU' });
    expect(depois).toEqual({ ...ESTADO_INICIAL, fase: 'ENCERRADA' });
    // Diferente da sessão que caiu: quem saiu de propósito não deixa rascunho à vista.
    expect(temRascunho(depois)).toBe(false);
    expect(JSON.stringify(depois)).not.toMatch(/Gustavo|090-1234|amanhã|山田/);
  });

  test('saiu com ficha aberta, busca digitada e arquivados marcados: nada fica', () => {
    const depois = aplicar(
      [
        { tipo: 'BUSCA_DIGITADA', texto: 'yamada' },
        { tipo: 'LISTA_PEDIDA', busca: 'yamada', incluirArquivados: true },
        { tipo: 'FICHA_ABERTA', ficha },
        { tipo: 'SAIU' },
      ],
      aberto(),
    );
    expect(depois).toEqual({ ...ESTADO_INICIAL, fase: 'ENCERRADA' });
  });

  test('quem entra depois de alguém sair começa do zero', () => {
    const depois = aplicar(
      [{ tipo: 'SAIU' }, { tipo: 'SESSAO_ABERTA', sessao: doMecanico }],
      cadastroPelaMetade(),
    );
    expect(depois).toEqual({ ...ESTADO_INICIAL, fase: 'ABERTA', sessao: doMecanico });
  });

  test('resposta que chega depois de sair não ressuscita nada', () => {
    const saiu = reduzir(aberto(), { tipo: 'SAIU' });
    for (const atrasado of [
      { tipo: 'LISTA_CHEGOU', clientes: [cliente], cortada: false },
      { tipo: 'FICHA_CHEGOU', ficha },
      { tipo: 'FICHA_ABERTA', ficha },
      { tipo: 'PARECIDOS_CHEGARAM', clientes: [cliente], cortada: false },
      { tipo: 'PRAZO_RENOVADO', expiraEm: T0 + 1 },
    ] as const) {
      expect(reduzir(saiu, atrasado), atrasado.tipo).toEqual(saiu);
    }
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
    const depois = reduzir(ESTADO_INICIAL, {
      tipo: 'LISTA_PEDIDA',
      busca: '',
      incluirArquivados: true,
    });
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
        { tipo: 'BUSCA_DIGITADA', texto: 'silva' },
        { tipo: 'LISTA_PEDIDA', busca: 'silva', incluirArquivados: false },
        { tipo: 'LISTA_CHEGOU', clientes: [cliente], cortada: true },
      ],
      aberto(),
    );
    expect(depois.busca).toBe('silva');
    expect(depois.buscaAplicada).toBe('silva');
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
    const depois = aplicar([{ tipo: 'FICHA_CHEGOU', ficha }, { tipo: 'EDICAO_ABERTA' }], aberto());
    expect(depois.visao).toEqual({ tipo: 'EDICAO', ficha });
    expect(depois.rascunho).toEqual({
      nome: '山田太郎',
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
      falha: { chave: chaveDoCodigo('CLI_TELEFONE_SO_SEPARADOR'), campo: 'telefone' },
    });
    expect(
      reduzir(comErro, { tipo: 'CAMPO_DIGITADO', campo: 'nome', valor: 'a' }).falha,
    ).not.toBeNull();
    expect(
      reduzir(comErro, { tipo: 'CAMPO_DIGITADO', campo: 'telefone', valor: '090' }).falha,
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
    expect(
      falhaDe({ situacao: 'RECUSADO', codigo: 'CLI_NOME_OBRIGATORIO', campo: 'nome' }),
    ).toEqual({
      chave: chaveDoCodigo('CLI_NOME_OBRIGATORIO'),
      campo: 'nome',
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
    expect(ehRecusaDePermissao({ situacao: 'RECUSADO', codigo: 'CLI_NOME_OBRIGATORIO' })).toBe(
      false,
    );
    expect(ehRecusaDePermissao({ situacao: 'INDISPONIVEL' })).toBe(false);
    expect(ehRecusaDePermissao({ situacao: 'SESSAO_ENCERRADA' })).toBe(false);
  });
});

describe('a marca da sessão aberta nunca é trocada (ADR-0026)', () => {
  test('sessão relida com OUTRA marca não é adotada: a desta aba acabou, e o rascunho fica guardado para copiar', () => {
    const antes = cadastroPelaMetade();
    const depois = reduzir(antes, { tipo: 'SESSAO_ABERTA', sessao: deQuemEntrou });
    expect(depois.fase).toBe('ENCERRADA');
    expect(depois.sessao).toBeNull();
    expect(depois.lista).toBeNull();
    expect(depois.ocupada).toBe(false);
    expect(depois.rascunho).toEqual(antes.rascunho);
    expect(depois.visao).toEqual(antes.visao);
    expect(temRascunho(depois)).toBe(true);
    // É exatamente o que a sessão que cai faz.
    expect(depois).toEqual(reduzir(antes, { tipo: 'SESSAO_ENCERRADA' }));
  });

  test('vale com qualquer papel de quem entrou, inclusive o mesmo: o que decide é a marca', () => {
    for (const papel of ['dono', 'mecanico'] as const) {
      const depois = reduzir(aberto(), {
        tipo: 'SESSAO_ABERTA',
        sessao: { ...deQuemEntrou, papel },
      });
      expect(depois.fase, papel).toBe('ENCERRADA');
      expect(depois.sessao, papel).toBeNull();
    }
  });

  test('a MESMA marca com outro papel é releitura: a tela fica, e o papel é atualizado', () => {
    const antes = cadastroPelaMetade();
    const depois = reduzir(antes, { tipo: 'SESSAO_ABERTA', sessao: doMecanico });
    expect(depois.fase).toBe('ABERTA');
    expect(depois.sessao).toEqual(doMecanico);
    expect(depois.rascunho).toEqual(antes.rascunho);
  });

  test('em NENHUMA sequência um formulário com rascunho fica debaixo de uma sessão de outra marca', () => {
    // Todo caminho que troca a sessão: por cima, depois de cair, depois de sair.
    const trocas: Evento[][] = [
      [{ tipo: 'SESSAO_ABERTA', sessao: deQuemEntrou }],
      [{ tipo: 'SESSAO_ENCERRADA' }, { tipo: 'SESSAO_ABERTA', sessao: deQuemEntrou }],
      [{ tipo: 'SAIU' }, { tipo: 'SESSAO_ABERTA', sessao: deQuemEntrou }],
      [
        { tipo: 'SESSAO_ABERTA', sessao: deQuemEntrou },
        { tipo: 'SESSAO_ABERTA', sessao: deQuemEntrou },
      ],
    ];
    for (const troca of trocas) {
      const depois = aplicar(troca, cadastroPelaMetade());
      const comFormularioPreenchido = depois.fase === 'ABERTA' && temRascunho(depois);
      expect(comFormularioPreenchido, JSON.stringify(troca)).toBe(false);
      if (depois.sessao !== null) expect(depois.rascunho).toEqual(RASCUNHO_VAZIO);
    }
  });
});
