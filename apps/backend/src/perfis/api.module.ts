/**
 * Perfil de API: as rotas REST. Os módulos de negócio entram aqui: os cadastros de cliente e veículo (CAD-1).
 */
import { Module } from '@nestjs/common';
import { ClienteModule } from '../cadastro/cliente.module';
import { SaudeModule } from '../saude/saude.module';
import { SegurancaModule } from '../seguranca/seguranca.module';

@Module({ imports: [SegurancaModule, SaudeModule, ClienteModule] })
export class ApiModule {}
