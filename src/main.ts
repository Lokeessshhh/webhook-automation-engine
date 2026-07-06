import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import * as express from 'express';
import { join } from 'path';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Enable graceful shutdown hooks
  app.enableShutdownHooks();

  // Capture raw body buffer for signature validation
  app.use(
    express.json({
      verify: (req: any, res, buf) => {
        req.rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ extended: true }));

  // Serve static dashboard UI
  app.use('/dashboard', express.static(join(process.cwd(), 'public')));

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`\n>>> [Server] Debales Webhook Engine running on: http://localhost:${port}`);
  console.log(`>>> [Server] Admin Dashboard available at: http://localhost:${port}/dashboard\n`);
}
bootstrap();
