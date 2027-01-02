import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  (app.getHttpAdapter().getInstance() as any).set('trust proxy', 1);

  app.use(json({ limit: '15mb' }));
  app.use(urlencoded({ extended: true, limit: '15mb' }));
  app.use(helmet());
  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
    }),
  );

  const origins = String(config.get<string>('CORS_ORIGIN', 'http://localhost:5173'))
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.enableCors({
    origin: origins,
    credentials: true,
  });

  app.setGlobalPrefix('api');
  const port = Number(config.get<string>('PORT', '4200'));
  await app.listen(port, '127.0.0.1');
  console.log(`Earthfoam CRM API listening on http://127.0.0.1:${port}/api`);
}

bootstrap();
