import { Controller, Get, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { InstanceAuth } from '../common/decorators/instance-auth.decorator';
import { AuditAction } from '../audit/audit-action';
import { UpdateService, type VersionInfo } from './update.service';

@ApiTags('system')
@Controller('v1/system')
export class UpdateController {
  constructor(private readonly updateService: UpdateService) {}

  @InstanceAuth('system.update')
  @Get('update/check')
  check(): Promise<VersionInfo> {
    return this.updateService.checkForUpdate();
  }

  @InstanceAuth('system.update')
  @Get('update/progress')
  progress() {
    return this.updateService.getProgress();
  }

  @InstanceAuth('system.update')
  // Highest-blast-radius mutation on the instance: leave an audit row even
  // though the update itself happens in the external updater process.
  @AuditAction('system.update_applied', 'SystemUpdate')
  @Post('update/apply')
  apply() {
    return this.updateService.applyUpdate();
  }
}
