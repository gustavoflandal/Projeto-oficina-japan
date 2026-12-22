/**
 * Entrada do processo da API. O ambiente é lido uma única vez, por carregarConfiguracao.
 */
import { Logger } from '@nestjs/common';
import { subirAplicacao } from './aplicacao';
import { instalarBarreiraDeFalhas } from './comum/falha-fatal';
import { mascararCredenciais } from './comum/mascara';

instalarBarreiraDeFalhas(
  process,
  (linha) => new Logger('Processo').fatal(linha),
  (codigo) => process.exit(codigo),
);

subirAplicacao(process.env).catch((erro: Error) => {
  new Logger('Subida').fatal(mascararCredenciais(erro.message));
  process.exit(1);
});
