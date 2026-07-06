import { Module, OnApplicationShutdown } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { getMongoUri, stopMongoServer } from './database/database.config';
import { TenantModule } from './tenant/tenant.module';
import { QueueModule } from './queue/queue.module';
import { WebhookModule } from './webhook/webhook.module';
import { AdminModule } from './admin/admin.module';

@Module({
  imports: [
    // Connect mongoose to programmatic mongodb instance asynchronously
    MongooseModule.forRootAsync({
      useFactory: async () => {
        const uri = await getMongoUri();
        return { uri };
      },
    }),
    TenantModule,
    QueueModule,
    WebhookModule,
    AdminModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements OnApplicationShutdown {
  async onApplicationShutdown(signal?: string) {
    console.log(`\n>>> [Server] Shutting down application gracefully on signal: ${signal}`);
    await stopMongoServer();
  }
}
