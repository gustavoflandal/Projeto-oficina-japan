/**
 * Entrada do processo da API. O ambiente é lido uma única vez, por carregarConfiguracao.
 */
import { Logger } from '@nestjs/common';
import { subirAplicacao } from './aplicacao';

subirAplicacao(process.env).catch((erro: Error) => {
  new Logger('Subida').fatal(erro.message);
  process.exit(1);
});
