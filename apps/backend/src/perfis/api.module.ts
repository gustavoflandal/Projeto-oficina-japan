/**
 * Perfil de API: as rotas REST. Os módulos de negócio entram aqui: o cadastro de cliente (CAD-1).
 */
import { Module } from '@nestjs/common';
import { ClienteModule } from '../cadastro/cliente.module';
import { SaudeModule } from '../saude/saude.module';
import { SegurancaModule } from '../seguranca/seguranca.module';

@Module({ imports: [SegurancaModule, SaudeModule, ClienteModule] })
export class ApiModule {}
