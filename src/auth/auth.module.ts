import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { OtpEntity, OtpSchema, UserEntity, UserSchema } from '../db/schemas';
import { AdminGuard } from './admin.guard';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { jwtSecret } from './jwt-secret';
import { MailerService } from './mailer';
import { UserGuard } from './user.guard';

@Module({
  imports: [
    JwtModule.registerAsync({
      // Prod дээр JWT_SECRET заавал (jwt-secret.ts)
      useFactory: () => ({
        secret: jwtSecret(),
        signOptions: { expiresIn: '15d' },
      }),
    }),
    MongooseModule.forFeature([
      { name: UserEntity.name, schema: UserSchema },
      { name: OtpEntity.name, schema: OtpSchema },
    ]),
  ],
  controllers: [AuthController],
  providers: [AuthService, MailerService, UserGuard, AdminGuard],
  exports: [AuthService, UserGuard, AdminGuard],
})
export class AuthModule {}
