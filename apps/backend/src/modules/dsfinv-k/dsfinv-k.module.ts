/**
 * dsfinv-k.module.ts — DSFinV-K audit export (Germany).
 *
 * Read-only toward the fiscal data: it exports what the fiskaltrust module
 * already signed and never signs anything itself. Split from FiskaltrustDeModule
 * so a deployment that only needs signing does not load the export machinery,
 * and so the export can grow without touching the signing path.
 *
 * Licence: AGPL-3.0-only (same as TellerKlar)
 */

import { Module } from '@nestjs/common';
import { AuditModule } from '../../audit/audit.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { BranchTimeService } from '../../common/services/branch-time.service';
import { DsfinvKController } from './dsfinv-k.controller';
import { DsfinvKService } from './dsfinv-k.service';

@Module({
  imports: [AuditModule, PrismaModule],
  controllers: [DsfinvKController],
  providers: [DsfinvKService, BranchAccessService, BranchTimeService],
  exports: [DsfinvKService],
})
export class DsfinvKModule {}
