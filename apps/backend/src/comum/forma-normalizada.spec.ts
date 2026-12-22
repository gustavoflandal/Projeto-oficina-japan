import {
  normalizarPlaca,
  normalizarTelefone,
  normalizarTexto,
  pareceLeitura,
  parecePlacaJaponesa,
} from './forma-normalizada';

describe('normalizarTexto (RN-02-004)', () => {
  it.each([
    ['やまだ', 'ヤマダ'], // hiragana vira katakana
    ['ﾔﾏﾀﾞ', 'ヤマダ'], // kana de meia largura vira largura total
    ['Ｇｕｓｔａｖｏ', 'GUSTAVO'], // latino de largura total vira meia, maiúsculo
    ['gustavo silva', 'GUSTAVOSILVA'], // espaço sai
    ['\u3000山田\u3000', '山田'], // espaço de largura total sai
    ['１２３', '123'],
  ])('normaliza %s em %s', (entrada, esperado) => {
    expect(normalizarTexto(entrada)).toBe(esperado);
  });

  it('converte as pontas do bloco de hiragana, e o ヶ resultante dobra em ケ', () => {
    expect(normalizarTexto('ぁゖ')).toBe('ァケ');
  });

  it('descarta separadores e mantém parênteses, que só o telefone descarta', () => {
    expect(normalizarTexto('(a-b) ユー・リー')).toBe('(AB)ユリ');
  });
});

describe('normalizarTelefone (RN-02-006)', () => {
  it.each([
    ['090-1234-5678', '09012345678'],
    ['(090) 1234-5678', '09012345678'],
    ['（０９０）\u3000１２３４－５６７８', '09012345678'],
    ['+81 90-1234-5678', '+819012345678'],
    ['090−1234−5678', '09012345678'], // U+2212
    ['090‐1234‐5678', '09012345678'], // U+2010
    ['090ー1234ー5678', '09012345678'], // o que o teclado japonês dá ao digitar hífen
    ['090ｰ1234ｰ5678', '09012345678'],
    ['090・1234･5678', '09012345678'],
    ['090–1234–5678', '09012345678'], // U+2013
    ['090—1234—5678', '09012345678'], // U+2014
  ])('normaliza %s em %s', (entrada, esperado) => {
    expect(normalizarTelefone(entrada)).toBe(esperado);
  });
});

describe('normalizarPlaca (RN-03-003)', () => {
  it('iguala as duas grafias da mesma placa', () => {
    expect(normalizarPlaca('品川 300 あ 12-34')).toBe(normalizarPlaca('品川300あ1234'));
  });

  it('NÃO iguala hiragana e katakana, porque na placa o kana é identificador', () => {
    expect(normalizarPlaca('品川300あ1234')).not.toBe(normalizarPlaca('品川300ア1234'));
  });

  it.each([
    ['hífen de largura total', '品川300あ12－34', '品川300あ1234'],
    ['prolongador entre dígitos', '品川300あ12ー34', '品川300あ1234'],
    ['prolongador de meia largura entre dígitos', '品川300あ12ｰ34', '品川300あ1234'],
    ['prolongador entre dígitos e espaços', '品川300あ12 ー 34', '品川300あ1234'],
    ['dígito e letra de largura total', '品川\u3000３ａ０あ１２３４', '品川3A0あ1234'],
    ['kana de meia largura', '品川300ｱ1234', '品川300ア1234'],
    ['sinal de menos U+2212', '品川300あ12−34', '品川300あ1234'],
    ['hífen U+2010', '品川300あ12‐34', '品川300あ1234'],
    ['travessão curto U+2013', '品川300あ12–34', '品川300あ1234'],
    ['travessão U+2014', '品川300あ12—34', '品川300あ1234'],
    ['ponto de preenchimento da chapa', '品川 300 あ ・・12', '品川300あ12'],
    ['três pontos de preenchimento', '品川 300 あ ・・・1', '品川300あ1'],
    ['ponto de meia largura', '品川 300 あ ･･12', '品川300あ12'],
  ])('%s', (_caso, entrada, esperado) => {
    expect(normalizarPlaca(entrada)).toBe(esperado);
  });

  it('descarta o prolongador também quando não separa dígitos', () => {
    expect(normalizarPlaca('品川300あー12')).toBe('品川300あ12');
  });
});

describe('pareceLeitura (RN-02-003)', () => {
  it.each([
    ['ヤマダタロウ', true],
    ['グスタボ・シルバ', true],
    ['ヤマダ タロウ', true],
    ['やまだ\u3000たろう', true],
    ['ﾔﾏﾀﾞ･ﾀﾛｰ', true],
    ['カ\u3099ク', true], // kana com sinal de sonoridade decomposto
    ['みすゞ', true],
    ['山田', false],
    ['ヤマダ太郎', false],
    ['Gustavo', false],
    ['Ｇｕｓｔａｖｏ', false],
    ['ヤマダ1', false],
    ['', false],
    [' \u3000 ', false],
  ])('%s → %s', (entrada, esperado) => {
    expect(pareceLeitura(entrada)).toBe(esperado);
  });

  /**
   * RN-02-003: leitura cuja forma normalizada fica vazia não é leitura de nada. A recusa mora na
   * função: quem a chama não precisa lembrar de uma segunda conferência.
   */
  it.each([
    ['prolongador', 'ー'],
    ['dois pontos do meio', '・・'],
    ['prolongador de meia largura', 'ｰ'],
    ['ponto de meia largura', '･'],
    ['separadores e espaços', ' ー ・\u3000ｰ '],
  ])('recusa leitura só de separadores: %s', (_caso, entrada) => {
    expect(normalizarTexto(entrada)).toBe('');
    expect(pareceLeitura(entrada)).toBe(false);
  });

  it('separador junto de kana continua leitura', () => {
    expect(pareceLeitura('ー・ア')).toBe(true);
    expect(pareceLeitura('ユー')).toBe(true);
  });

  /** A promessa que o chamador recebe: leitura aceita tem forma normalizada para gravar e ordenar. */
  it('toda leitura aceita tem forma normalizada não vazia, caractere a caractere da classe', () => {
    const faixas: [number, number][] = [
      [0x3041, 0x3096],
      [0x3099, 0x309e],
      [0x30a1, 0x30fe],
      [0xff65, 0xff9f],
    ];
    for (const [inicio, fim] of faixas) {
      for (let codigo = inicio; codigo <= fim; codigo += 1) {
        const texto = String.fromCharCode(codigo);
        if (pareceLeitura(texto)) expect(normalizarTexto(texto), texto).not.toBe('');
        else expect(normalizarTexto(texto), texto).toBe('');
      }
    }
  });
});

describe('parecePlacaJaponesa (RN-03-005)', () => {
  it.each([
    ['品川 300 あ 12-34', true],
    ['なにわ 500 た 12-34', true], // região em hiragana
    ['つくば 300 さ 1', true], // número de um dígito
    ['品川 3A0 さ 1234', true], // letra na classificação
    ['品川 3 あ 1234', true], // classificação de um algarismo
    ['品川\u3000３００\u3000あ\u3000１２－３４', true],
    ['品川 300 あ ・・12', true], // número preenchido com ponto
    ['袖ヶ浦 300 さ 12-34', true], // região com katakana no meio
    ['横浜 300 Y 12-34', true], // letra latina no uso
    ['横浜 300 ｙ 12-34', true],
    ['品川 3B0 さ 1234', false], // B não está em ACFHKLMPXY
    ['品川 A00 さ 1234', false], // primeiro caractere da classificação é algarismo
    ['品川 3000 さ 1234', false],
    ['品川 300 お 1234', false],
    ['品川 300 し 1234', false],
    ['品川 300 へ 1234', false],
    ['品川 300 ん 1234', false], // ん não é usado em placa
    ['品川 300 ア 1234', false], // katakana
    ['品川 300 あ 12345', false],
    ['300 あ 1234', false], // sem região
    ['AB 300 あ 1234', false], // letra latina não é região
    ['仮 12345', false],
    ['ABC-1234', false], // placa brasileira
  ])('%s → %s', (entrada, esperado) => {
    expect(parecePlacaJaponesa(entrada)).toBe(esperado);
  });
});

describe('separador é classe: categoria Pd mais −, ・ e ー (DOC-03 §4)', () => {
  const separadores: [string, string][] = [
    ['U+002D', '-'],
    ['U+2010', '\u2010'],
    ['U+2011', '\u2011'],
    ['U+2012', '\u2012'],
    ['U+2013', '\u2013'],
    ['U+2014', '\u2014'],
    ['U+2015', '\u2015'],
    ['U+FF0D', '\uFF0D'],
    ['U+2212', '\u2212'],
    ['U+30FB', '\u30FB'],
    ['U+30FC', '\u30FC'],
    ['U+FF65', '\uFF65'],
    ['U+FF70', '\uFF70'],
  ];

  describe.each([normalizarTexto, normalizarTelefone, normalizarPlaca])('$name', (funcao) => {
    it.each(separadores)('descarta %s', (_codigo, separador) => {
      expect(funcao(`12${separador}34`)).toBe('1234');
    });
  });
});

describe('ヶ dobra em ケ (RN-03-003)', () => {
  it('as duas grafias de 袖ケ浦 são a mesma placa', () => {
    expect(normalizarPlaca('袖ヶ浦 300 さ 12-34')).toBe('袖ケ浦300さ1234');
    expect(normalizarPlaca('袖ケ浦 300 さ 12-34')).toBe('袖ケ浦300さ1234');
  });

  it('as duas grafias são o mesmo texto', () => {
    expect(normalizarTexto('袖ヶ浦')).toBe('袖ケ浦');
    expect(normalizarTexto('袖ケ浦')).toBe('袖ケ浦');
  });

  it('o travessão do teclado japonês não cria placa nova', () => {
    expect(normalizarPlaca('品川300あ12―34')).toBe(normalizarPlaca('品川 300 あ 12-34'));
  });
});

/**
 * Foco de revisão 2. O valor devolvido é o que se afirma: a RN-03-002 e a RN-02-004a dependem da
 * forma vazia.
 */
describe('entrada que o normalizador não previu', () => {
  const longoLatino = 'a'.repeat(10_000);
  const longoKanji = '山'.repeat(10_000);

  it.each([
    // caso, entrada, texto, telefone, placa, parece leitura, parece placa
    ['texto vazio', '', '', '', '', false, false],
    ['só espaço de largura total', '\u3000', '', '', '', false, false],
    ['curinga %', '%', '%', '%', '%', false, false],
    ['curinga _', '_', '_', '_', '_', false, false],
    [
      '10 000 latinos',
      longoLatino,
      'A'.repeat(10_000),
      'A'.repeat(10_000),
      'A'.repeat(10_000),
      false,
      false,
    ],
    ['10 000 kanji', longoKanji, longoKanji, longoKanji, longoKanji, false, false],
    ['só pontos', '・・', '', '', '', false, false],
    ['só hífen', '-', '', '', '', false, false],
    ['só prolongador', 'ー', '', '', '', false, false],
    ['só separadores e espaços', ' \u2015 ・\u3000\u2212 ', '', '', '', false, false],
    ['só parênteses', '()', '()', '', '()', false, false],
  ])('%s', (_caso, entrada, texto, telefone, placa, leitura, placaJaponesa) => {
    expect(normalizarTexto(entrada)).toBe(texto);
    expect(normalizarTelefone(entrada)).toBe(telefone);
    expect(normalizarPlaca(entrada)).toBe(placa);
    expect(pareceLeitura(entrada)).toBe(leitura);
    expect(parecePlacaJaponesa(entrada)).toBe(placaJaponesa);
  });
});
