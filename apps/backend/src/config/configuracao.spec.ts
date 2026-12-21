import { carregarConfiguracao, ErroDeConfiguracao } from './configuracao';

const semTz = {
  OFICINA_AMBIENTE: 'local',
  OFICINA_PORTA: '3100',
  BANCO_URL: 'postgres://oficina_app:senha-do-app@127.0.0.1:5432/oficina_dev',
  BANCO_URL_MIGRACAO: 'postgres://postgres:senha-do-dono@127.0.0.1:5432/oficina_dev',
  SEGREDO_DO_TOKEN: 'segredo-de-teste-com-32-caracteres!!',
};
const valido = { ...semTz, TZ: 'Asia/Tokyo' };

function problemasDe(fonte: NodeJS.ProcessEnv): readonly string[] {
  try {
    carregarConfiguracao(fonte);
  } catch (erro) {
    if (erro instanceof ErroDeConfiguracao) return erro.problemas;
    throw erro;
  }
  throw new Error('era esperado ErroDeConfiguracao');
}

describe('Configuração', () => {
  test('carrega uma configuração completa', () => {
    const configuracao = carregarConfiguracao(valido);
    expect(configuracao).toEqual({
      bancoUrl: valido.BANCO_URL,
      bancoUrlMigracao: valido.BANCO_URL_MIGRACAO,
      porta: 3100,
      segredoDoToken: valido.SEGREDO_DO_TOKEN,
      ambiente: 'local',
    });
    expect(Object.isFrozen(configuracao)).toBe(true);
    expect(carregarConfiguracao({ ...valido, OFICINA_AMBIENTE: 'producao' }).ambiente).toBe(
      'producao',
    );
  });

  test('variável ausente derruba a carga nomeando a variável', () => {
    expect(() => carregarConfiguracao({})).toThrow(/BANCO_URL/);
  });

  test('variável vazia é tratada como ausente', () => {
    expect(() => carregarConfiguracao({ BANCO_URL: '' })).toThrow(/BANCO_URL/);
    expect(problemasDe({ ...valido, BANCO_URL: '   ' })).toEqual(['BANCO_URL ausente']);
  });

  test('não existe valor padrão para o segredo do token', () => {
    expect(() => carregarConfiguracao({ BANCO_URL: 'postgres://x' })).toThrow(/SEGREDO_DO_TOKEN/);
  });

  test('lista todas as variáveis ausentes de uma vez', () => {
    expect(problemasDe({})).toEqual([
      'TZ ausente',
      'OFICINA_AMBIENTE ausente',
      'OFICINA_PORTA ausente',
      'BANCO_URL ausente',
      'BANCO_URL_MIGRACAO ausente',
      'SEGREDO_DO_TOKEN ausente',
    ]);
  });

  test('fuso diferente de Asia/Tokyo derruba a carga', () => {
    expect(() => carregarConfiguracao({ ...valido, TZ: 'America/Sao_Paulo' })).toThrow(/TZ/);
    expect(problemasDe({ ...valido, TZ: ' Asia/Tokyo ' })).toEqual(['TZ deve ser Asia/Tokyo']);
  });

  test('fuso ausente derruba a carga', () => {
    expect(() => carregarConfiguracao({ ...semTz })).toThrow(/TZ/);
  });

  test('rejeita ambiente fora de local e producao', () => {
    expect(problemasDe({ ...valido, OFICINA_AMBIENTE: 'homologacao' })).toEqual([
      'OFICINA_AMBIENTE deve ser um de: local, producao',
    ]);
  });

  test.each(['0', '70000', '31,5', '1e3'])('rejeita a porta %s', (porta) => {
    expect(problemasDe({ ...valido, OFICINA_PORTA: porta })).toEqual([
      'OFICINA_PORTA deve ser um número inteiro entre 1 e 65535',
    ]);
  });

  test('rejeita segredo do token com menos de 32 caracteres', () => {
    expect(problemasDe({ ...valido, SEGREDO_DO_TOKEN: 'x'.repeat(31) })).toEqual([
      'SEGREDO_DO_TOKEN deve ter ao menos 32 caracteres',
    ]);
  });

  test('rejeita endereço de banco malformado ou com outro protocolo', () => {
    expect(problemasDe({ ...valido, BANCO_URL: 'mysql://x', BANCO_URL_MIGRACAO: 'nada' })).toEqual([
      'BANCO_URL deve ser um endereço postgres: ou postgresql:',
      'BANCO_URL_MIGRACAO deve ser um endereço postgres: ou postgresql:',
    ]);
  });

  test('a mensagem de erro não repete o valor recebido (credencial)', () => {
    const fonte = {
      ...valido,
      BANCO_URL: 'mysql://usuario:senha-vazada@host/banco',
      SEGREDO_DO_TOKEN: 'token-vazado',
    };
    expect(() => carregarConfiguracao(fonte)).toThrow(ErroDeConfiguracao);
    expect(problemasDe(fonte).join(' ')).not.toMatch(/vazad/);
  });
});
