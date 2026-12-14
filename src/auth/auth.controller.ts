import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { normalizeEmail, passwordProblem } from './email';
import { normalizeOtpCode } from './otp';
import { RateLimiter, limitByIp } from './rate-limit';
import type { OtpRequestResult, UserLoginResult } from './auth.types';

/**
 * Нууц үгээр нэвтрэх — зөвхөн нууц үгтэй (админ эсвэл өмнө нь тавьсан), Microsoft-only биш бүртгэлд.
 * Гол нэвтрэлт нь Microsoft (microsoft.controller.ts). Нийтэд бүртгүүлэх, нууц үг үүсгэх endpoint байхгүй.
 * - POST /auth/login — имэйл + нууц үг → JWT (7 хоног)
 * - POST /auth/otp/request — нууц үг сэргээх код мэйлээр (хариу үргэлж ижил)
 * - POST /auth/otp/verify — код + шинэ нууц үг → нууц үг шинэчлэгдэж, хуучин токенууд хүчингүй
 * - POST /auth/reset-request — админд нууц үгийн хүсэлт үлдээнэ (хуучин урсгал, админ хуудас)
 * Токеныг хүсэлт бүрт `Authorization: Bearer <token>` header-ээр явуулна.
 */
@Controller('auth')
export class AuthController {
  // Оффисын нэг IP-ээс олон хүн орж болох тул өгөөмөр; бүртгэл тус бүрийн хязгаар нь service-д
  private readonly otpRequestLimit = new RateLimiter(30, 15 * 60_000);
  private readonly otpVerifyLimit = new RateLimiter(60, 15 * 60_000);
  private readonly loginLimit = new RateLimiter(120, 15 * 60_000);

  constructor(private readonly authService: AuthService) {}

  /**
   * Хуучин frontend-д (имэйл → нууц үг алхам) зориулсан түр нийцтэй байдал: үргэлж `login`.
   * Бүртгэлтэй эсэхийг задлахгүй, бүртгэл үүсгэхгүй. Шинэ frontend deploy хийгдсэний дараа устгана.
   */
  @Post('check')
  @HttpCode(200)
  check(@Body() body: { email?: unknown }): { next: 'login' } {
    this.email(body);
    return { next: 'login' };
  }

  @Post('otp/request')
  @HttpCode(200)
  requestOtp(
    @Body() body: { email?: unknown },
    @Req() req: Request,
  ): Promise<OtpRequestResult> {
    limitByIp(this.otpRequestLimit, req);
    return this.authService.requestOtp(this.email(body));
  }

  @Post('otp/verify')
  @HttpCode(200)
  verifyOtp(
    @Body() body: { email?: unknown; code?: unknown; password?: unknown },
    @Req() req: Request,
  ): Promise<{ ok: true }> {
    limitByIp(this.otpVerifyLimit, req);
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
    @Req() req: Request,
  ): Promise<UserLoginResult> {
    limitByIp(this.loginLimit, req);
    const password = typeof body?.password === 'string' ? body.password : '';
    return this.authService.login(this.email(body), password);
  }

  private email(body: { email?: unknown } | undefined): string {
    const email = normalizeEmail(body?.email);
    if (!email) throw new BadRequestException('Имэйл хаяг буруу байна');
    return email;
  }
}
