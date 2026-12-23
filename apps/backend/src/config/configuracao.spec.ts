import {
  carregarConfiguracao,
  carregarConfiguracaoDeMigracao,
  ErroDeConfiguracao,
  segredosDa,
} from './configuracao';

const semTz = {
  OFICINA_AMBIENTE: 'local',
  OFICINA_PORTA: '3100',
  BANCO_URL: 'postgres://oficina_app:senha-do-app@127.0.0.1:5432/oficina_dev',
  BANCO_URL_MIGRACAO: 'postgres://postgres:senha-do-dono@127.0.0.1:5432/oficina_dev',
  SEGREDO_DO_TOKEN: 'segredo-de-teste-com-32-caracteres!!',
  OFICINA_ORIGEM_PUBLICA: 'http://localhost:3101',
  OFICINA_SESSAO_TETO_HORAS: '12',
  OFICINA_APP_SENHA: 'senha-de-teste-do-app',
  OFICINA_WORKER_SENHA: 'senha-de-teste-do-worker',
};
const valido = { ...semTz, TZ: 'Asia/Tokyo' };
const emProducao = {
  ...valido,
  OFICINA_AMBIENTE: 'producao',
  OFICINA_ORIGEM_PUBLICA: 'https://balcao.oficina.example',
};

function problemasDe(
  fonte: NodeJS.ProcessEnv,
  carregar: (fonte: NodeJS.ProcessEnv) => unknown = carregarConfiguracao,
): readonly string[] {
  try {
    carregar(fonte);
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
      porta: 3100,
      segredoDoToken: valido.SEGREDO_DO_TOKEN,
      ambiente: 'local',
      origemPublica: 'http://localhost:3101',
      cookieSeguro: false,
      tetoDaSessaoSegundos: 43200,
    });
    expect(Object.isFrozen(configuracao)).toBe(true);
    expect(carregarConfiguracao(emProducao).ambiente).toBe('producao');
  });

  describe('teto absoluto da sessão (ADR-0021)', () => {
    const tetoCom = (valor: string) =>
      carregarConfiguracao({ ...valido, OFICINA_SESSAO_TETO_HORAS: valor }).tetoDaSessaoSegundos;

    test('é lido em horas inteiras e guardado em segundos', () => {
      expect(tetoCom('12')).toBe(12 * 3600);
      expect(tetoCom('1')).toBe(3600);
      expect(tetoCom('24')).toBe(24 * 3600);
    });

    test('é obrigatório: sem ele a renovação não teria teto, e a API não sobe', () => {
      expect(problemasDe({ ...valido, OFICINA_SESSAO_TETO_HORAS: undefined })).toEqual([
        'OFICINA_SESSAO_TETO_HORAS ausente',
      ]);
      expect(problemasDe({ ...valido, OFICINA_SESSAO_TETO_HORAS: ' ' })).toEqual([
        'OFICINA_SESSAO_TETO_HORAS ausente',
      ]);
    });

    test.each(['0', '-1', '25', '12.5', '12h', '1e1', 'doze', '0x0c', '+12', '012'])(
      'valor que não é um inteiro de 1 a 24 (%s) derruba a carga',
      (valor) => {
        expect(problemasDe({ ...valido, OFICINA_SESSAO_TETO_HORAS: valor })).toEqual([
          'OFICINA_SESSAO_TETO_HORAS deve ser um número inteiro de horas entre 1 e 24',
        ]);
      },
    );
  });

  describe('origem pública e cookie de sessão', () => {
    test('o cookie só sai sem Secure no ambiente local; em produção, sempre com', () => {
      expect(carregarConfiguracao(valido).cookieSeguro).toBe(false);
      expect(carregarConfiguracao(emProducao).cookieSeguro).toBe(true);
    });

    test('a origem pública é obrigatória: sem ela a API não sabe de quem aceitar pedido', () => {
      expect(problemasDe({ ...valido, OFICINA_ORIGEM_PUBLICA: undefined })).toEqual([
        'OFICINA_ORIGEM_PUBLICA ausente',
      ]);
      expect(problemasDe({ ...valido, OFICINA_ORIGEM_PUBLICA: '  ' })).toEqual([
        'OFICINA_ORIGEM_PUBLICA ausente',
      ]);
    });

    test('a origem é guardada como o navegador a escreve no cabeçalho Origin', () => {
      const origemDe = (valor: string) =>
        carregarConfiguracao({ ...valido, OFICINA_ORIGEM_PUBLICA: valor }).origemPublica;
      expect(origemDe('http://localhost:3101/')).toBe('http://localhost:3101');
      expect(origemDe('HTTP://LocalHost:3101')).toBe('http://localhost:3101');
      // A porta padrão do esquema não aparece no cabeçalho.
      expect(origemDe('http://balcao.oficina.example:80')).toBe('http://balcao.oficina.example');
    });

    test.each([
      'balcao.oficina.example',
      'ftp://balcao.oficina.example',
      'https://balcao.oficina.example/entrar',
      'https://balcao.oficina.example/?x=1',
      'https://balcao.oficina.example/#x',
      'https://usuario:senha-vazada@balcao.oficina.example',
      'https://a.example, https://b.example',
      '*',
      'null',
    ])('origem que não é só uma origem (%s) derruba a carga', (valor) => {
      const problemas = problemasDe({ ...valido, OFICINA_ORIGEM_PUBLICA: valor });
      expect(problemas).toEqual([
        'OFICINA_ORIGEM_PUBLICA deve ser só a origem do sistema, como https://oficina.example',
      ]);
      expect(problemas.join(' ')).not.toMatch(/vazad/);
    });

    test('em produção a origem tem de ser https: cookie Secure não volta por http', () => {
      // Sem esta recusa a API subiria, a entrada responderia 200 e o navegador jogaria o cookie
      // fora: ninguém entraria, e nada diria por quê.
      expect(
        problemasDe({ ...emProducao, OFICINA_ORIGEM_PUBLICA: 'http://balcao.oficina.example' }),
      ).toEqual(['OFICINA_ORIGEM_PUBLICA deve ser https quando OFICINA_AMBIENTE é producao']);
      expect(() => carregarConfiguracao(emProducao)).not.toThrow();
    });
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
      'SEGREDO_DO_TOKEN ausente',
      'OFICINA_ORIGEM_PUBLICA ausente',
      'OFICINA_SESSAO_TETO_HORAS ausente',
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
    const esperado = 'deve ser um endereço postgres: ou postgresql:';
    expect(problemasDe({ ...valido, BANCO_URL: 'mysql://x' })).toEqual([`BANCO_URL ${esperado}`]);
    expect(
      problemasDe({ ...valido, BANCO_URL_MIGRACAO: 'nada' }, carregarConfiguracaoDeMigracao),
    ).toEqual([`BANCO_URL_MIGRACAO ${esperado}`]);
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

describe('Separação entre a API e o migrador', () => {
  test('a configuração da API não expõe a credencial do papel dono', () => {
    const c = carregarConfiguracao(valido);
    expect(Object.keys(c)).not.toContain('bancoUrlMigracao');
    expect(JSON.stringify(c)).not.toContain(valido.BANCO_URL_MIGRACAO);
    expect(JSON.stringify(c)).not.toContain(valido.OFICINA_WORKER_SENHA);
  });

  test('a API sobe sem BANCO_URL_MIGRACAO no ambiente', () => {
    const { BANCO_URL_MIGRACAO, OFICINA_APP_SENHA, OFICINA_WORKER_SENHA, ...semMigracao } = valido;
    expect(() => carregarConfiguracao(semMigracao)).not.toThrow();
  });

  test('a configuração de migração carrega só o que o migrador usa', () => {
    const configuracao = carregarConfiguracaoDeMigracao(valido);
    expect(configuracao).toEqual({
      bancoUrlMigracao: valido.BANCO_URL_MIGRACAO,
      appSenha: valido.OFICINA_APP_SENHA,
      workerSenha: valido.OFICINA_WORKER_SENHA,
    });
    expect(Object.isFrozen(configuracao)).toBe(true);
  });

  test('a configuração de migração exige as senhas dos papéis', () => {
    expect(() => carregarConfiguracaoDeMigracao({ ...valido, OFICINA_APP_SENHA: '' })).toThrow(
      /OFICINA_APP_SENHA/,
    );
    expect(problemasDe({ TZ: 'Asia/Tokyo' }, carregarConfiguracaoDeMigracao)).toEqual([
      'BANCO_URL_MIGRACAO ausente',
      'OFICINA_APP_SENHA ausente',
      'OFICINA_WORKER_SENHA ausente',
    ]);
  });

  test('senha de papel só com espaços conta como ausente', () => {
    expect(() => carregarConfiguracaoDeMigracao({ ...valido, OFICINA_APP_SENHA: '   ' })).toThrow(
      /OFICINA_APP_SENHA/,
    );
  });

  test('a senha de papel chega sem alteração', () => {
    const fonte = { ...valido, OFICINA_APP_SENHA: ' com espaços ' };
    expect(carregarConfiguracaoDeMigracao(fonte).appSenha).toBe(' com espaços ');
  });

  test.each([undefined, 'America/Sao_Paulo'])('a migração rejeita o fuso %s', (TZ) => {
    expect(() => carregarConfiguracaoDeMigracao({ ...valido, TZ })).toThrow(/TZ/);
  });
});

describe('Segredos do processo, para a máscara do log (RG-015)', () => {
  const base = {
    porta: 3100,
    segredoDoToken: 's'.repeat(32),
    ambiente: 'local' as const,
    origemPublica: 'http://localhost:3101',
    cookieSeguro: false,
    tetoDaSessaoSegundos: 43200,
  };

  it('lista o segredo do token e a senha do banco, como veio e decodificada', () => {
    const segredos = segredosDa({ ...base, bancoUrl: 'postgres://app:p%40ss%2Fw0rd@db:5432/x' });
    expect(segredos).toEqual(['s'.repeat(32), 'p%40ss%2Fw0rd', 'p@ss/w0rd']);
  });

  it('endereço sem senha não põe texto vazio na lista', () => {
    expect(segredosDa({ ...base, bancoUrl: 'postgres://app@db:5432/x' })).toEqual(['s'.repeat(32)]);
  });
});
