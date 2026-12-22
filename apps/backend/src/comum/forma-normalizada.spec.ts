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

  it('converte as pontas do bloco de hiragana', () => {
    expect(normalizarTexto('ぁゖ')).toBe('ァヶ');
  });

  it('mantém parênteses e separadores: só placa e telefone os descartam', () => {
    expect(normalizarTexto('(a-b) ユー・リー')).toBe('(A-B)ユー・リー');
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

describe('entrada que o normalizador não previu (Foco de revisão 2)', () => {
  const entradas: [string, string][] = [
    ['texto vazio', ''],
    ['só espaço de largura total', '\u3000'],
    ['curinga %', '%'],
    ['curinga _', '_'],
    ['10 000 caracteres latinos', 'a'.repeat(10_000)],
    ['10 000 kanji', '山'.repeat(10_000)],
  ];
  const funcoes = [
    normalizarTexto,
    normalizarTelefone,
    normalizarPlaca,
    pareceLeitura,
    parecePlacaJaponesa,
  ];

  describe.each(funcoes)('$name', (funcao) => {
    it.each(entradas)('não lança com %s', (_caso, entrada) => {
      expect(() => funcao(entrada)).not.toThrow();
    });
  });
});
