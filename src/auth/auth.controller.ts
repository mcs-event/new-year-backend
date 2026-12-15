import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { UserGuard, type UserRequest } from './user.guard';
import { normalizeEmail, passwordProblem } from './email';
import { normalizeOtpCode } from './otp';
import type {
  EmailCheckResult,
  OtpRequestResult,
  UserLoginResult,
} from './auth.types';

/**
 * Имэйл + нууц үгээр нэвтрэх:
 * 1) POST /auth/check — имэйл шинэ үү (нууц үг үүсгэнэ) эсвэл нууц үгтэй юу (нэвтэрнэ)
 * 2) POST /auth/login — нууц үгээр нэвтэрч JWT (15 хоног) авна.
 * Шинэ хэрэглэгч: POST /auth/register — шинэ нууц үг → JWT (нууц үгтэй бол 409).
 * Нууц үгээ мартсан: POST /auth/reset-request — админд хүсэлт үлдээнэ, админ шинэ нууц үг тавьж өгнө.
 * Гарах: POST /auth/logout — тухайн хэрэглэгчийн бүх токен (бүх төхөөрөмж) хүчингүй болно.
 * (POST /auth/otp/* — мэйлийн кодын урсгал, одоогоор frontend ашиглахгүй.)
 * Токеныг хүсэлт бүрт `Authorization: Bearer <token>` header-ээр явуулна.
 */
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('check')
  @HttpCode(200)
  check(@Body() body: { email?: unknown }): Promise<EmailCheckResult> {
    return this.authService.check(this.email(body));
  }

  @Post('register')
  @HttpCode(200)
  register(
    @Body() body: { email?: unknown; password?: unknown },
  ): Promise<UserLoginResult> {
    const email = this.email(body);
    const problem = passwordProblem(body?.password);
    if (problem) throw new BadRequestException(problem);
    return this.authService.register(email, body.password as string);
  }

  @Post('otp/request')
  @HttpCode(200)
  requestOtp(@Body() body: { email?: unknown }): Promise<OtpRequestResult> {
    return this.authService.requestOtp(this.email(body));
  }

  @Post('otp/verify')
  @HttpCode(200)
  verifyOtp(
    @Body() body: { email?: unknown; code?: unknown; password?: unknown },
  ): Promise<UserLoginResult> {
    const email = this.email(body);
    const code = normalizeOtpCode(body?.code);
    if (!code) throw new BadRequestException('6 оронтой кодоо оруулна уу');
    // Нууц үгийн дүрмийг кодыг шалгахаас өмнө — буруу нууц үг оролдлого зарцуулахгүй
    const problem = passwordProblem(body?.password);
    if (problem) throw new BadRequestException(problem);
    return this.authService.verifyOtp(email, code, body.password as string);
  }

  @Post('reset-request')
  @HttpCode(200)
  requestReset(@Body() body: { email?: unknown }): Promise<{ ok: true }> {
    return this.authService.requestReset(this.email(body));
  }

  @Post('login')
  @HttpCode(200)
  login(
    @Body() body: { email?: unknown; password?: unknown },
  ): Promise<UserLoginResult> {
    const password = typeof body?.password === 'string' ? body.password : '';
    return this.authService.login(this.email(body), password);
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(UserGuard)
  logout(@Req() req: UserRequest): Promise<{ ok: true }> {
    return this.authService.logout(req.portalUser.sub);
  }

  private email(body: { email?: unknown } | undefined): string {
    const email = normalizeEmail(body?.email);
    if (!email) throw new BadRequestException('Имэйл хаяг буруу байна');
    return email;
  }
}
