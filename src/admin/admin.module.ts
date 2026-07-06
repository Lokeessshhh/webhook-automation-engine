import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AdminController } from './admin.controller';
import { TenantModule } from '../tenant/tenant.module';
import { Rule, RuleSchema } from '../schemas/rule.schema';
import { WebhookEvent, WebhookEventSchema } from '../schemas/webhook-event.schema';
import { JobRun, JobRunSchema } from '../schemas/job-run.schema';

@Module({
  imports: [
    TenantModule,
    MongooseModule.forFeature([
      { name: Rule.name, schema: RuleSchema },
      { name: WebhookEvent.name, schema: WebhookEventSchema },
      { name: JobRun.name, schema: JobRunSchema },
    ]),
  ],
  controllers: [AdminController],
})
export class AdminModule {}
