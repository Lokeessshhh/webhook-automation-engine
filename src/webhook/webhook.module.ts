import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { WebhookController } from './webhook.controller';
import { WebhookEvent, WebhookEventSchema } from '../schemas/webhook-event.schema';
import { TenantModule } from '../tenant/tenant.module';

@Module({
  imports: [
    TenantModule,
    MongooseModule.forFeature([{ name: WebhookEvent.name, schema: WebhookEventSchema }]),
  ],
  controllers: [WebhookController],
  exports: [MongooseModule],
})
export class WebhookModule {}
