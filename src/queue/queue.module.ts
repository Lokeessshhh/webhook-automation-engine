import { Module, Global } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { MongooseModule } from '@nestjs/mongoose';
import Redis from 'ioredis';
import { WebhookProcessor } from './webhook.processor';
import { WebhookEvent, WebhookEventSchema } from '../schemas/webhook-event.schema';
import { Rule, RuleSchema } from '../schemas/rule.schema';
import { JobRun, JobRunSchema } from '../schemas/job-run.schema';

@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: WebhookEvent.name, schema: WebhookEventSchema },
      { name: Rule.name, schema: RuleSchema },
      { name: JobRun.name, schema: JobRunSchema },
    ]),
    BullModule.forRoot({
      connection: {
        host: process.env.REDIS_HOST ?? 'localhost',
        port: process.env.REDIS_PORT ? parseInt(process.env.REDIS_PORT, 10) : 6379,
      },
    }),
    BullModule.registerQueue({
      name: 'webhook-processing',
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
        removeOnComplete: 1000,
        removeOnFail: 5000,
      },
    }),
  ],
  providers: [
    WebhookProcessor,
    {
      provide: 'REDIS_CLIENT',
      useFactory: () => {
        const client = new Redis({
          host: process.env.REDIS_HOST ?? 'localhost',
          port: process.env.REDIS_PORT ? parseInt(process.env.REDIS_PORT, 10) : 6379,
        });
        client.on('error', (err) => {
          console.error('>>> [Redis] Connection error:', err);
        });
        return client;
      },
    },
  ],
  exports: [BullModule, 'REDIS_CLIENT'],
})
export class QueueModule {}
