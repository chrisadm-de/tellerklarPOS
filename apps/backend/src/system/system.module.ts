import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { UpdateController } from './update.controller';
import { UpdateService } from './update.service';

@Module({
  imports: [AuditModule],
  controllers: [UpdateController],
  providers: [UpdateService],
})
export class SystemModule {}
