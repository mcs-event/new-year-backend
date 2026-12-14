import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { UserLoginResult } from './auth.types';
import {
  LOGIN_TX_MS,
  MicrosoftAuthService,
  MicrosoftExchangeError,
} from './microsoft.service';
import { RateLimiter, limitByIp } from './rate-limit';

const COOKIE = 'ms_auth_tx';
export const MICROSOFT_PASSWORD_RESET_URL =
  'https://passwordreset.microsoftonline.com/';

function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

/**
 * Microsoft-оор нэвтрэх (global prefix `api`):
 * - GET  /api/auth/providers — Microsoft нэвтрэлт идэвхтэй эсэх
 * - GET  /api/auth/microsoft — Microsoft руу шилжүүлнэ
 * - GET  /api/auth/microsoft/callback — Microsoft буцаана → frontend /login#ms_code=… эсвэл #ms_error=…
 * - POST /api/auth/microsoft/exchange — { code } → JWT session (POST /auth/login-тэй ижил хариу)
 */
@Controller('auth')
export class MicrosoftAuthController {
  private readonly startLimit = new RateLimiter(60, 15 * 60_000);
  private readonly exchangeLimit = new RateLimiter(60, 15 * 60_000);

  constructor(private readonly microsoft: MicrosoftAuthService) {}

  @Get('providers')
  providers() {
    return {
      microsoft: this.microsoft.enabled,
      microsoftPasswordReset: MICROSOFT_PASSWORD_RESET_URL,
    };
  }

  @Get('microsoft')
  async start(@Req() req: Request, @Res() res: Response) {
    if (!this.microsoft.enabled) {
      throw new ServiceUnavailableException(
        'Microsoft нэвтрэлт хараахан тохируулагдаагүй байна',
      );
    }
    limitByIp(this.startLimit, req);
    const { url, binding } = await this.microsoft.start();
    this.noStore(res);
    res.cookie(COOKIE, binding, {
      httpOnly: true,
      secure: this.microsoft.config.enabled && this.microsoft.config.secure,
      sameSite: 'lax',
      path: this.microsoft.cookiePath,
      maxAge: LOGIN_TX_MS,
    });
    res.redirect(302, url);
  }

  @Get('microsoft/callback')
  async callback(
    @Query() query: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!this.microsoft.enabled) {
      throw new ServiceUnavailableException(
        'Microsoft нэвтрэлт хараахан тохируулагдаагүй байна',
      );
    }
    const target = await this.microsoft.callback(
      query,
      readCookie(req, COOKIE),
    );
    this.noStore(res);
    res.clearCookie(COOKIE, { path: this.microsoft.cookiePath });
    res.redirect(302, target);
  }

  @Post('microsoft/exchange')
  @HttpCode(200)
  async exchange(
    @Body() body: { code?: unknown },
    @Req() req: Request,
  ): Promise<UserLoginResult> {
    limitByIp(this.exchangeLimit, req);
    const code = typeof body?.code === 'string' ? body.code : '';
    if (!/^[A-Za-z0-9_-]{43}$/.test(code)) {
      throw new BadRequestException(
        'Нэвтрэлтийн хугацаа дууссан. Дахин оролдоно уу',
      );
    }
    try {
      return await this.microsoft.exchange(code);
    } catch (err) {
      if (err instanceof MicrosoftExchangeError) {
        throw new BadRequestException(
          'Нэвтрэлтийн хугацаа дууссан. Дахин оролдоно уу',
        );
      }
      throw err;
    }
  }

  private noStore(res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
  }
}
