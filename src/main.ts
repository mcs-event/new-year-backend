import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Бүх route-д /api prefix нэмнэ
  // test
  app.setGlobalPrefix('api');

  // Frontend төслүүд (app, admin)-с ирэх хүсэлтийг зөвшөөрнө.
  // Browser-ийн Origin header нь trailing slash-гүй тул цэвэрлэж тааруулна.
  const DEFAULT_ORIGINS = [
    'http://localhost:3000',
    'https://main.d16nqga1ydd8gv.amplifyapp.com',
    'https://main.d3my0qi7nyuou5.amplifyapp.com',
  ].join(',');
  const allowedOrigins = (process.env.CORS_ORIGINS ?? DEFAULT_ORIGINS)
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, '')) // зай + төгсгөлийн '/' цэвэрлэнэ
    .filter(Boolean);
  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
  });

  const port = process.env.PORT ?? 4000;
  await app.listen(port);
  console.log(`🚀 Backend ажиллаж байна: http://localhost:${port}/api`);
}
void bootstrap();
