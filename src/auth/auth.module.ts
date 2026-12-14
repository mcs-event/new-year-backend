import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { ConfidentialClientApplication } from '@azure/msal-node';
import {
  AuthTransactionEntity,
  AuthTransactionSchema,
  OtpEntity,
  OtpSchema,
  UserEntity,
  UserSchema,
} from '../db/schemas';
import { AdminGuard } from './admin.guard';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { jwtSecret } from './jwt-secret';
import { MailerService } from './mailer';
import { MicrosoftAuthController } from './microsoft.controller';
import { microsoftConfig, type MicrosoftConfig } from './microsoft-config';
import {
  MICROSOFT_CONFIG,
  MSAL_CLIENT,
  MicrosoftAuthService,
} from './microsoft.service';
import { UserGuard } from './user.guard';

@Module({
  imports: [
    JwtModule.registerAsync({
      // Prod дээр JWT_SECRET заавал (jwt-secret.ts)
      useFactory: () => ({
        secret: jwtSecret(),
        signOptions: { expiresIn: '7d' },
      }),
    }),
    MongooseModule.forFeature([
      { name: UserEntity.name, schema: UserSchema },
      { name: OtpEntity.name, schema: OtpSchema },
      { name: AuthTransactionEntity.name, schema: AuthTransactionSchema },
    ]),
  ],
  controllers: [AuthController, MicrosoftAuthController],
  providers: [
    AuthService,
    MailerService,
    UserGuard,
    AdminGuard,
    MicrosoftAuthService,
    // MICROSOFT_AUTH_ENABLED=true бол дутуу/буруу тохиргоонд сервер асахгүй (fail closed)
    { provide: MICROSOFT_CONFIG, useFactory: () => microsoftConfig() },
    {
      provide: MSAL_CLIENT,
      inject: [MICROSOFT_CONFIG],
      useFactory: (config: MicrosoftConfig) =>
        config.enabled
          ? new ConfidentialClientApplication({
              auth: {
                clientId: config.clientId,
                authority: `https://login.microsoftonline.com/${config.tenantId}`,
                clientSecret: config.clientSecret,
              },
            })
          : null,
    },
  ],
  exports: [AuthService, UserGuard, AdminGuard],
})
export class AuthModule {}
