// Нэвтрэлтийн API төрлүүд (имэйл + нууц үг)

export interface PortalUserInfo {
  id: string;
  name: string;
  email: string;
  /** Dev хэрэгсэл ашиглах эрхтэй эсэх (админ эсвэл test хэрэглэгч) */
  dev: boolean;
}

export interface UserLoginResult {
  token: string;
  /** Токен дуусах хугацаа (Unix ms) — 7 хоног */
  expiresAt: number;
  user: PortalUserInfo;
}

export interface UserJwtPayload {
  /** Оролцогчийн id */
  sub: string;
  email: string;
  name: string;
  role: 'user';
  /** isAdmin — dev хэрэгсэл (цаг солих, хариу харах, test хэрэглэгч) */
  dev?: boolean;
  /** users.tokenVersion — нууц үг солигдвол таарахгүй болж токен хүчингүй болно */
  ver?: number;
}

/** POST /auth/otp/request хариу (бүртгэлтэй эсэхээс үл хамааран ижил): дахин хүсэх хүртэл ба код хүчинтэй секунд */
export interface OtpRequestResult {
  sent: true;
  resendAfter: number;
  expiresIn: number;
}
