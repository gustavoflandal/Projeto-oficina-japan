import { criarAplicacao } from './aplicacao';
import { ErroDeConfiguracao } from './config/configuracao';

const completa = {
  TZ: 'Asia/Tokyo',
  OFICINA_AMBIENTE: 'local',
  OFICINA_PORTA: '3100',
  BANCO_URL: 'postgres://ninguem@127.0.0.1:1/nada',
  SEGREDO_DO_TOKEN: 'x'.repeat(32),
  OFICINA_ORIGEM_PUBLICA: 'http://localhost:3101',
  OFICINA_SESSAO_TETO_HORAS: '12',
};

describe('Subida da API: a configuração vem antes de tudo', () => {
  it('RG-004: fora de JST a API não sobe', async () => {
    await expect(criarAplicacao({ ...completa, TZ: 'America/Sao_Paulo' })).rejects.toThrow(
      'TZ deve ser Asia/Tokyo',
    );
  });

  it('variável ausente derruba a subida, nomeando a variável', async () => {
    await expect(criarAplicacao({ ...completa, BANCO_URL: undefined })).rejects.toThrow(
      ErroDeConfiguracao,
    );
  });
});
