// Мэйл илгээх (SMTP). Ямар ч үйлчилгээтэй ажиллана: AWS SES, Resend, Microsoft 365, Gmail г.м.
// Тохиргоо .env-д: SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM.
import { Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';

export class MailNotConfiguredError extends Error {}

@Injectable()
export class MailerService {
  private readonly logger = new Logger(MailerService.name);
  private transporter?: Transporter;

  private transport(): Transporter | null {
    const host = process.env.SMTP_HOST;
    if (!host) return null;
    this.transporter ??= createTransport({
      host,
      port: Number(process.env.SMTP_PORT ?? 587),
      // 465 порт бол true, 587 (STARTTLS) бол false
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
    });
    return this.transporter;
  }

  /** Нууц үг сэргээх кодыг мэйлээр илгээнэ. SMTP тохируулаагүй бол алдаа (код хэзээ ч log-д бичигдэхгүй) */
  async sendOtp(email: string, code: string, minutes: number): Promise<void> {
    const transport = this.transport();
    if (!transport) {
      this.logger.error(
        'SMTP_HOST тохируулаагүй — нууц үг сэргээх код илгээгдсэнгүй',
      );
      throw new MailNotConfiguredError('SMTP_HOST тохируулаагүй байна');
    }
    await transport.sendMail({
      from: process.env.MAIL_FROM ?? process.env.SMTP_USER,
      to: email,
      subject: 'Нууц үг сэргээх код',
      text:
        `Таны нууц үг сэргээх код: ${code}\n\n` +
        `Код ${minutes} минут хүчинтэй. Хэнд ч бүү хэлээрэй.\n` +
        `Хэрэв та код хүсээгүй бол энэ мэйлийг үл тоомсорлоно уу. Таны нууц үг өөрчлөгдөхгүй.`,
      html:
        `<p>Таны нууц үг сэргээх код:</p>` +
        `<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p>` +
        `<p>Код ${minutes} минут хүчинтэй. Хэнд ч бүү хэлээрэй.</p>` +
        `<p style="color:#777">Хэрэв та код хүсээгүй бол энэ мэйлийг үл тоомсорлоно уу.</p>`,
    });
  }
}
