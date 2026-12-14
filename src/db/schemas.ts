import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

// MongoDB collection-уудын бүтэц

@Schema({ collection: 'users', versionKey: false })
export class UserEntity {
  @Prop({ required: true, unique: true })
  id: string;

  @Prop({ required: true })
  name: string;

  /** Овог ("Овог Нэр"-ийн эхний үг). Нэг үгтэй нэрд байхгүй */
  @Prop({ type: String }) lastName?: string | null;

  /** Нэр */
  @Prop() firstName?: string;

  /** Нэвтрэх имэйл (жижиг үсгээр хадгална) */
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email: string;

  @Prop({ required: true })
  company: string;

  @Prop({ required: true })
  initials: string;

  @Prop({ required: true })
  color: string;

  /** scrypt `salt:hash` (src/auth/password.ts). Байхгүй бол анх нэвтрэхдээ нууц үг үүсгэнэ */
  @Prop({ select: false }) passwordHash?: string;
  /** Дараалсан буруу нууц үгийн тоо — амжилттай нэвтрэхэд 0 болно */
  @Prop({ select: false, default: 0 }) failedLogins?: number;
  /** Энэ хугацаа хүртэл нэвтрэлт түгжээтэй */
  @Prop({ select: false }) lockedUntil?: Date;
  /** Нууц үг солигдох бүрт нэмэгдэнэ — хуучин JWT токенууд (`ver` өөр) хүчингүй болно */
  @Prop({ default: 0 }) tokenVersion?: number;
  /** "Нууц үгээ мартсан" дарсан цаг — админ шинэ нууц үг тавьж өгөх хүртэл (эсвэл хаах хүртэл) */
  @Prop() resetRequestedAt?: Date;

  /** Шинэ жилийн оройн ширээний дугаар (0 эсвэл байхгүй бол хуваарилаагүй).
   *  Баг гэж байхгүй: нэг ширээнд суусан хүмүүс нэг групп. */
  @Prop() tableNo?: number;

  @Prop({ type: String }) hiredOn?: string | null;
  @Prop() mcstEmployeeNo?: number;
  @Prop() tpgEmployeeNo?: number;
  @Prop() tppiEmployeeNo?: number;
  @Prop() emEmployeeNo?: number;
  @Prop() eschoolEmployeeNo?: number;
  @Prop() aaEmployeeNo?: number;
  @Prop({ type: String }) birthDay?: string | null;
  @Prop({ type: String }) zodiac?: string | null;
  @Prop() position?: string;
  @Prop({ type: [String], default: [] }) winterHighlights?: string[];

  // Games (GAMES_SPEC §5 profiles): `name` is the display name; players can't change it
  @Prop() department?: string;
  /** Organisers are shown without rank or prize */
  @Prop({ default: false }) isOrganizer?: boolean;
  /** Админ: зөвхөн хэрэглэгчийг имэйлээр хайж нууц үгийг нь тохируулна (scripts/seed-admin.ts) */
  @Prop({ default: false }) isAdmin?: boolean;
  /** Test accounts are hidden from the public leaderboard */
  @Prop({ default: false }) isTest?: boolean;
  @Prop({ default: false }) disqualified?: boolean;
  /** Who disqualified or reinstated this player, when and why (admin audit trail) */
  @Prop({
    type: [
      {
        _id: false,
        action: String,
        reason: String,
        byId: String,
        byName: String,
        at: Date,
      },
    ],
    default: [],
  })
  moderation?: ModerationEntry[];
  @Prop() createdAt?: Date;
}
export type ModerationEntry = {
  action: 'disqualify' | 'reinstate';
  reason: string;
  byId: string;
  byName: string;
  at: Date;
};
export type UserDoc = HydratedDocument<UserEntity>;
export const UserSchema = SchemaFactory.createForClass(UserEntity);

/**
 * Мэйлээр илгээсэн нэг удаагийн код (OTP) — мэйл бүрт нэг мөр. Кодыг өөрийг нь биш, scrypt hash-ийг хадгална.
 * `purgeAt` дээрх TTL index хуучин мөрийг өөрөө устгана (src/auth/otp.ts дүрмүүд).
 */
@Schema({ collection: 'otps', versionKey: false })
export class OtpEntity {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email: string;
  /** Ашиглагдаагүй кодын hash; ашиглагдсан эсвэл илгээж чадаагүй бол байхгүй */
  @Prop() codeHash?: string;
  @Prop() expiresAt?: Date;
  /** Энэ кодыг шалгасан тоо */
  @Prop({ default: 0 }) attempts: number;
  /** Сүүлд код илгээсэн цаг (60 секундын хязгаар) */
  @Prop() sentAt?: Date;
  /** Цагийн хязгаарын цонх (OTP_HOURLY_MAX) */
  @Prop() windowStart?: Date;
  @Prop({ default: 0 }) sentInWindow: number;
  @Prop({ required: true, expires: 0 }) purgeAt: Date;
}
export type OtpDoc = HydratedDocument<OtpEntity>;
export const OtpSchema = SchemaFactory.createForClass(OtpEntity);

// Нэг мөртэй жижиг төлөвүүд (ticker г.м.)
@Schema({ collection: 'appstate', versionKey: false })
export class AppStateEntity {
  @Prop({ required: true, unique: true })
  key: string;

  @Prop({ required: true })
  value: string;
}
export type AppStateDoc = HydratedDocument<AppStateEntity>;
export const AppStateSchema = SchemaFactory.createForClass(AppStateEntity);
