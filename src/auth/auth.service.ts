import {
  BadRequestException,
  ConflictException,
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
  PASSWORD_MAX,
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
  EmailCheckResult,
  OtpRequestResult,
  UserJwtPayload,
  UserLoginResult,
} from './auth.types';

// Токены хүчинтэй хугацаа — 15 хоног
export const TOKEN_TTL_MS = 15 * 24 * 60 * 60 * 1000;

/**
 * Нууц үг үүсгэх талбар өмнө нь maxLength=8 байсан тул 8-аас урт бичсэн хүний нууц үг
 * чимээгүй тасарч хадгалагдсан. Тэд нэвтрэхдээ бүтнээр нь бичдэг тул эхний 8-ыг нь ч шалгана.
 */
function passwordMatches(password: string, hash: string): boolean {
  if (verifyPassword(password, hash)) return true;
  return (
    password.length > PASSWORD_MAX &&
    verifyPassword(password.slice(0, PASSWORD_MAX), hash)
  );
}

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

  /** Алхам 1: энэ имэйл нууц үг үүсгэх үү, эсвэл нууц үгээрээ нэвтрэх үү */
  async check(email: string): Promise<EmailCheckResult> {
    this.assertDomain(email);
    await this.assertRegistered(email);
    const hasPassword = await this.userModel.exists({
      email,
      passwordHash: { $exists: true },
    });
    return { next: hasPassword ? 'login' : 'register' };
  }

  /** Зөвхөн database-д бүртгэлтэй имэйлээр нэвтэрнэ — шинэ хэрэглэгч үүсгэхгүй */
  private async assertRegistered(email: string) {
    if (!(await this.userModel.exists({ email }))) {
      throw new ForbiddenException('Танд нэвтрэх эрх байхгүй байна');
    }
  }

  /**
   * Бүртгэлтэй, нууц үггүй хэрэглэгч (эсвэл админ нууц үгийг нь устгасан) нууц үгээ шууд үүсгэнэ.
   * Нууц үг аль хэдийн байвал 409 — өөр хүний нууц үгийг дарж бичихгүй. Мартсан бол
   * "Нууц үгээ мартсан" → админ шинэ нууц үг тавьж өгнө.
   */
  async register(email: string, password: string): Promise<UserLoginResult> {
    this.assertDomain(email);
    await this.assertRegistered(email);
    const set = await this.userModel.updateOne(
      { email, passwordHash: { $exists: false } },
      {
        $set: { passwordHash: hashPassword(password), failedLogins: 0 },
        $unset: { lockedUntil: '' },
      },
    );
    if (!set.modifiedCount) {
      throw new ConflictException(
        'Энэ имэйл нууц үгтэй байна. Нууц үгээрээ нэвтэрнэ үү',
      );
    }
    return this.issueToken(email);
  }

  /**
   * Мэйл рүү 6 оронтой код илгээнэ (анх нууц үг үүсгэх, нууц үг мартсан хоёуланд).
   * Бүртгэлгүй имэйлд код илгээхгүй (403).
   */
  async requestOtp(email: string): Promise<OtpRequestResult> {
    this.assertDomain(email);
    await this.assertRegistered(email);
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

    const code = newOtpCode();
    await this.otpModel.updateOne(
      { email },
      {
        $set: {
          codeHash: hashPassword(code),
          expiresAt: new Date(now + OTP_TTL_MS),
          attempts: 0,
          sentAt: new Date(now),
          ...window,
          purgeAt: new Date(window.windowStart.getTime() + OTP_WINDOW_MS),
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
          'Мэйл илгээх тохиргоо хийгдээгүй',
        );
      }
      throw new ServiceUnavailableException(
        'Мэйл илгээж чадсангүй. Дахин оролдоно уу',
      );
    }
    return {
      sent: true,
      resendAfter: OTP_RESEND_MS / 1000,
      expiresIn: OTP_TTL_MS / 1000,
    };
  }

  /**
   * Мэйлээр ирсэн кодыг шалгаад нууц үгийг тохируулна (шинэ эсвэл мартсан).
   * Код нэг удаа ашиглагдана, 5 удаа буруу бол хүчингүй. Хуучин бүх токен хүчингүй болно.
   */
  async verifyOtp(
    email: string,
    code: string,
    password: string,
  ): Promise<UserLoginResult> {
    this.assertDomain(email);
    await this.assertRegistered(email);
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

    await this.userModel.updateOne(
      { email },
      {
        $set: { passwordHash: hashPassword(password), failedLogins: 0 },
        $unset: { lockedUntil: '' },
        $inc: { tokenVersion: 1 },
      },
    );
    return this.issueToken(email);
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
    if (!user?.passwordHash) throw invalid();

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const minutes = Math.ceil(
        (user.lockedUntil.getTime() - Date.now()) / 60_000,
      );
      throw new HttpException(
        `Олон удаа буруу оруулсан тул ${minutes} минутын дараа дахин оролдоно уу`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (!passwordMatches(password, user.passwordHash)) {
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
    return result;
  }

  /** Бүртгэлтэй хэрэглэгчид токен олгоно (нууц үг шалгасны дараа эсвэл dev login) */
  async loginUser(email: string): Promise<UserLoginResult | null> {
    const clean = email?.trim().toLowerCase();
    if (!clean) return null;
    const user = await this.userModel.findOne({ email: clean }).lean();
    if (!user) return null;
    // Admin бүр DEV хэрэгсэлтэй (цаг солих, хариу харах г.м.)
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

  async logout(userId: string): Promise<{ ok: true }> {
    await this.userModel.updateOne(
      { id: userId },
      { $inc: { tokenVersion: 1 } },
    );
    return { ok: true };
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
