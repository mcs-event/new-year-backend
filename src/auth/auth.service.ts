import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { OtpEntity, UserEntity } from '../db/schemas';
import {
  LOCK_MS,
  MAX_FAILED_LOGINS,
  allowedDomains,
  domainAllowed,
} from './email';
import { MailNotConfiguredError, MailerService } from './mailer';
import {
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_MS,
  OTP_TTL_MS,
  OTP_WINDOW_MS,
  newOtpCode,
  nextSendWindow,
} from './otp';
import { hashPassword, verifyPassword } from './password';
import type {
  OtpRequestResult,
  UserJwtPayload,
  UserLoginResult,
} from './auth.types';

// Токены хүчинтэй хугацаа — 7 хоног
export const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    private readonly jwtService: JwtService,
    @InjectModel(UserEntity.name)
    private readonly userModel: Model<UserEntity>,
    @InjectModel(OtpEntity.name)
    private readonly otpModel: Model<OtpEntity>,
    private readonly mailer: MailerService,
  ) {}

  private assertDomain(email: string) {
    if (!domainAllowed(email, allowedDomains())) {
      throw new ForbiddenException('Танд нэвтрэх эрх байхгүй байна');
    }
  }

  /**
   * Нууц үгээр нэвтэрч, OTP-оор сэргээж болох бүртгэлийн шүүлт: нууц үгтэй, Microsoft-only биш.
   * Нийтэд бүртгүүлэх боломжгүй тул энэ жагсаалт зөвхөн админ (эсвэл өмнө нь) тавьсан нууц үгтэйгээр хязгаарлагдана.
   */
  private static readonly LOCAL_ACCOUNT = {
    passwordHash: { $exists: true },
    authProvider: { $ne: 'microsoft' as const },
  };

  /**
   * Нууц үг сэргээх 6 оронтой кодыг мэйлээр илгээнэ — зөвхөн нууц үгтэй, Microsoft-only биш бүртгэлд.
   * Бусад имэйлд код үүсгэхгүй, илгээхгүй ч хариу, хугацааны хязгаар нь ижил (хэн бүртгэлтэйг тандуулахгүй).
   * Шинэ код өмнөхийг дарж бичнэ (хуучин код хүчингүй).
   */
  async requestOtp(email: string): Promise<OtpRequestResult> {
    this.assertDomain(email);
    const now = Date.now();
    const last = await this.otpModel.findOne({ email }).lean();
    const since = last?.sentAt ? now - last.sentAt.getTime() : Infinity;
    if (since < OTP_RESEND_MS) {
      const seconds = Math.ceil((OTP_RESEND_MS - since) / 1000);
      throw new HttpException(
        `Код дахин авахын тулд ${seconds} секунд хүлээнэ үү`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const window = nextSendWindow(now, last);
    if (!window) {
      throw new HttpException(
        'Хэт олон код хүссэн байна. 1 цагийн дараа дахин оролдоно уу',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const result: OtpRequestResult = {
      sent: true,
      resendAfter: OTP_RESEND_MS / 1000,
      expiresIn: OTP_TTL_MS / 1000,
    };
    const bookkeeping = {
      attempts: 0,
      sentAt: new Date(now),
      ...window,
      purgeAt: new Date(window.windowStart.getTime() + OTP_WINDOW_MS),
    };

    const eligible = await this.userModel.exists({
      email,
      ...AuthService.LOCAL_ACCOUNT,
    });
    if (!eligible) {
      // Код үүсгэхгүй; өмнөх код байсан бол хүчингүй болгоно
      await this.otpModel.updateOne(
        { email },
        { $set: bookkeeping, $unset: { codeHash: '', expiresAt: '' } },
        { upsert: true },
      );
      return result;
    }

    const code = newOtpCode();
    await this.otpModel.updateOne(
      { email },
      {
        $set: {
          codeHash: hashPassword(code),
          expiresAt: new Date(now + OTP_TTL_MS),
          ...bookkeeping,
        },
      },
      { upsert: true },
    );

    try {
      await this.mailer.sendOtp(email, code, OTP_TTL_MS / 60_000);
    } catch (err) {
      // Илгээж чадаагүй кодыг устгаж, хязгаарыг буцаана — хэрэглэгч шууд дахин оролдож болно
      await this.otpModel.updateOne(
        { email },
        {
          $unset: { codeHash: '', expiresAt: '', sentAt: '' },
          $inc: { sentInWindow: -1 },
        },
      );
      if (err instanceof MailNotConfiguredError) {
        throw new ServiceUnavailableException(
          'Мэйл илгээх тохиргоо хийгдээгүй байна. Админтай холбогдоно уу',
        );
      }
      throw new ServiceUnavailableException(
        'Мэйл илгээж чадсангүй. Түр хүлээгээд дахин оролдоно уу',
      );
    }
    return result;
  }

  /**
   * Мэйлээр ирсэн кодыг шалгаад нууц үгийг шинэчилнэ (зөвхөн нууц үгтэй, Microsoft-only биш бүртгэл).
   * Код нэг удаа ашиглагдана, 5 удаа буруу бол хүчингүй. Хуучин бүх токен хүчингүй болно.
   * Хэрэглэгч үүсгэхгүй, нэвтрүүлэхгүй — шинэ нууц үгээрээ дахин нэвтэрнэ.
   */
  async verifyOtp(
    email: string,
    code: string,
    password: string,
  ): Promise<{ ok: true }> {
    this.assertDomain(email);
    const expired = () =>
      new BadRequestException(
        'Код хүчингүй эсвэл хугацаа нь дууссан. Шинэ код авна уу',
      );
    // Оролдлогыг эхлээд тоолно — зэрэг олон хүсэлтээр тааж болохгүй
    const otp = await this.otpModel
      .findOneAndUpdate(
        {
          email,
          codeHash: { $exists: true },
          expiresAt: { $gt: new Date() },
          attempts: { $lt: OTP_MAX_ATTEMPTS },
        },
        { $inc: { attempts: 1 } },
        { new: true },
      )
      .lean();
    if (!otp?.codeHash) throw expired();

    if (!verifyPassword(code, otp.codeHash)) {
      const left = OTP_MAX_ATTEMPTS - otp.attempts;
      throw new BadRequestException(
        left > 0
          ? `Код буруу байна. ${left} оролдлого үлдлээ`
          : 'Олон удаа буруу оруулсан. Шинэ код авна уу',
      );
    }
    // Нэг удаа: кодыг устгана (хэрэв өөр хүсэлт түрүүлж ашигласан бол татгалзана)
    const used = await this.otpModel.updateOne(
      { email, codeHash: otp.codeHash },
      { $unset: { codeHash: '', expiresAt: '' } },
    );
    if (!used.modifiedCount) throw expired();

    const updated = await this.userModel.updateOne(
      { email, ...AuthService.LOCAL_ACCOUNT },
      {
        $set: { passwordHash: hashPassword(password), failedLogins: 0 },
        $unset: { lockedUntil: '', resetRequestedAt: '' },
        $inc: { tokenVersion: 1 },
      },
    );
    if (!updated.modifiedCount) throw expired();
    return { ok: true };
  }

  /**
   * "Нууц үгээ мартсан": админд хүсэлт үлдээнэ (админ хуудсанд жагсаалтаар гарна).
   * Зөвхөн нууц үгтэй бүртгэлтэй хэрэглэгчид тэмдэглэнэ; хариу үргэлж ижил — хэн бүртгэлтэйг тандуулахгүй.
   */
  async requestReset(email: string): Promise<{ ok: true }> {
    this.assertDomain(email);
    await this.userModel.updateOne(
      { email, passwordHash: { $exists: true } },
      { $set: { resetRequestedAt: new Date() } },
    );
    return { ok: true };
  }

  /** Нууц үгээр нэвтэрнэ. 7 удаа дараалан буруу бол 5 минут түгжинэ */
  async login(email: string, password: string): Promise<UserLoginResult> {
    const invalid = () =>
      new UnauthorizedException('Имэйл эсвэл нууц үг буруу');
    const user = await this.userModel
      .findOne({ email })
      .select('+passwordHash +failedLogins +lockedUntil')
      .lean();
    // Microsoft-only бүртгэл нууц үгээр нэвтрэхгүй (хариу нь буруу нууц үгтэй ижил)
    if (!user?.passwordHash || user.authProvider === 'microsoft')
      throw invalid();

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const minutes = Math.ceil(
        (user.lockedUntil.getTime() - Date.now()) / 60_000,
      );
      throw new HttpException(
        `Олон удаа буруу оруулсан тул ${minutes} минутын дараа дахин оролдоно уу`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (!verifyPassword(password, user.passwordHash)) {
      const updated = await this.userModel
        .findOneAndUpdate(
          { email },
          { $inc: { failedLogins: 1 } },
          { new: true, projection: { failedLogins: 1 } },
        )
        .lean();
      if ((updated?.failedLogins ?? 0) >= MAX_FAILED_LOGINS) {
        await this.userModel.updateOne(
          { email },
          {
            $set: {
              failedLogins: 0,
              lockedUntil: new Date(Date.now() + LOCK_MS),
            },
          },
        );
      }
      throw invalid();
    }

    if (user.failedLogins || user.lockedUntil) {
      await this.userModel.updateOne(
        { email },
        { $set: { failedLogins: 0 }, $unset: { lockedUntil: '' } },
      );
    }
    return this.issueToken(email);
  }

  private async issueToken(email: string): Promise<UserLoginResult> {
    const result = await this.loginUser(email);
    if (!result) throw new Error('user missing after sign-in');
    await this.userModel.updateOne(
      { id: result.user.id },
      { $set: { lastLoginAt: new Date() } },
    );
    return result;
  }

  /** Бүртгэлтэй хэрэглэгчид токен олгоно (нууц үг шалгасны дараа эсвэл dev login) */
  async loginUser(email: string): Promise<UserLoginResult | null> {
    const clean = email?.trim().toLowerCase();
    if (!clean) return null;
    return this.sessionFor({ email: clean });
  }

  /** Microsoft-оор баталгаажсан ажилтанд (id-аар) токен олгоно */
  sessionForUserId(id: string): Promise<UserLoginResult | null> {
    return this.sessionFor({ id });
  }

  private async sessionFor(
    filter: { email: string } | { id: string },
  ): Promise<UserLoginResult | null> {
    const user = await this.userModel.findOne(filter).lean();
    if (!user) return null;
    // Admin бүр DEV хэрэгсэлтэй (цаг солих, хариу харах г.м.). Эрхийг зөвхөн DB-ээс.
    const dev = !!user.isAdmin;
    const payload: UserJwtPayload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: 'user',
      dev,
      ver: user.tokenVersion ?? 0,
    };
    const token = await this.jwtService.signAsync(payload);
    return {
      token,
      expiresAt: Date.now() + TOKEN_TTL_MS,
      user: { id: user.id, name: user.name, email: user.email, dev },
    };
  }

  /** Оролцогчийн токеныг шалгана, хүчингүй бол null */
  async verifyUser(token: string): Promise<UserJwtPayload | null> {
    try {
      const payload = await this.jwtService.verifyAsync<UserJwtPayload>(token);
      if (payload?.role !== 'user') return null;
      // Нууц үг солигдсон бол (tokenVersion нэмэгдсэн) хуучин токен хүчингүй
      const user = await this.userModel
        .findOne({ id: payload.sub }, { _id: 0, tokenVersion: 1, isAdmin: 1 })
        .lean();
      if (!user || (user.tokenVersion ?? 0) !== (payload.ver ?? 0)) return null;
      // DEV эрхийг токенд биш, хүсэлт бүрт DB-ээс: admin эрх хасмагц шууд алга болно
      return { ...payload, dev: !!user.isAdmin };
    } catch {
      return null;
    }
  }
}
