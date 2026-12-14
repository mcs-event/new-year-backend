// IP-ээр хүсэлт хязгаарлах энгийн (нэг instance-ийн санах ойд) тоолуур.
// Proxy (Caddy)-ийн ард бодит IP-г авахын тулд TRUST_PROXY тохируулна (main.ts).
// Оффисын нэг NAT IP-ээс олон ажилтан орж болох тул хязгаарыг өгөөмөр тавина;
// бүртгэл тус бүрийн хязгаар (OTP, нууц үгийн түгжээ) нь гол хамгаалалт.
import { HttpException, HttpStatus } from '@nestjs/common';
import type { Request } from 'express';

export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Хүсэлтийг тоолно. Хэтэрсэн бол хүлээх секунд, үгүй бол 0 */
  take(key: string, now = Date.now()): number {
    const hit = this.hits.get(key);
    if (!hit || hit.resetAt <= now) {
      if (this.hits.size > 10_000) this.sweep(now);
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return 0;
    }
    if (hit.count >= this.limit) return Math.ceil((hit.resetAt - now) / 1000);
    hit.count++;
    return 0;
  }

  private sweep(now: number) {
    for (const [key, hit] of this.hits)
      if (hit.resetAt <= now) this.hits.delete(key);
  }
}

/** IP-ийн хязгаар хэтэрсэн бол 429 */
export function limitByIp(limiter: RateLimiter, req: Request) {
  const retry = limiter.take(req.ip ?? 'unknown');
  if (retry) {
    throw new HttpException(
      `Хэт олон хүсэлт ирлээ. ${Math.ceil(retry / 60)} минутын дараа дахин оролдоно уу`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
