import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AdminGuard } from '../auth/admin.guard';
import { initialsOf, passwordProblem } from '../auth/email';
import { hashPassword } from '../auth/password';
import type { UserRequest } from '../auth/user.guard';
import { UserEntity } from '../db/schemas';

/** Хайлтын үр дүнгийн дээд тоо */
const SEARCH_LIMIT = 20;

/** Нууц үг сэргээх хүсэлтийн жагсаалтын дээд тоо */
const REQUEST_LIMIT = 50;

/** Нэрийн дээд урт */
const NAME_MAX = 60;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Админы ажил: хэрэглэгчийг имэйлээр хайж олоод нууц үг, нэрийг нь тохируулж өгнө.
 * Бүх endpoint зөвхөн админд (users.isAdmin). Имэйл агуулдаг тул кэшлэхгүй.
 */
@Controller('admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    @InjectModel(UserEntity.name) private readonly users: Model<UserEntity>,
  ) {}

  /** GET /admin/users?email=bat — имэйлд нь тухайн хэсэг орсон хэрэглэгчид */
  @Get('users')
  @Header('Cache-Control', 'no-store')
  async search(@Query('email') raw?: string) {
    const q = (typeof raw === 'string' ? raw : '').trim().toLowerCase();
    if (q.length < 2) return [];
    const [found, withPassword] = await Promise.all([
      this.users
        .find(
          { email: { $regex: escapeRegex(q.slice(0, 100)) } },
          { _id: 0, id: 1, name: 1, email: 1, isAdmin: 1 },
        )
        .sort({ email: 1 })
        .limit(SEARCH_LIMIT)
        .lean(),
      this.users
        .find(
          {
            email: { $regex: escapeRegex(q.slice(0, 100)) },
            passwordHash: { $exists: true },
          },
          { _id: 0, id: 1 },
        )
        .lean(),
    ]);
    const has = new Set(withPassword.map((u) => u.id));
    return found.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      admin: !!u.isAdmin,
      hasPassword: has.has(u.id),
    }));
  }

  /** GET /admin/reset-requests — "Нууц үгээ мартсан" дарсан хэрэглэгчид, шинэ нь эхэндээ */
  @Get('reset-requests')
  @Header('Cache-Control', 'no-store')
  async resetRequests() {
    const users = await this.users
      .find(
        { resetRequestedAt: { $exists: true } },
        { _id: 0, id: 1, name: 1, email: 1, isAdmin: 1, resetRequestedAt: 1 },
      )
      .sort({ resetRequestedAt: -1 })
      .limit(REQUEST_LIMIT)
      .lean();
    return users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      admin: !!u.isAdmin,
      // Хүсэлт зөвхөн нууц үгтэй хэрэглэгчид үүсдэг (AuthService.requestReset)
      hasPassword: true,
      requestedAt: u.resetRequestedAt!.toISOString(),
    }));
  }

  /** POST /admin/users/:id/reset-request/dismiss — хүсэлтийг нууц үг солихгүйгээр хаана */
  @Post('users/:id/reset-request/dismiss')
  @Header('Cache-Control', 'no-store')
  async dismissResetRequest(@Param('id') id: string) {
    const res = await this.users.updateOne(
      { id },
      { $unset: { resetRequestedAt: '' } },
    );
    if (!res.matchedCount) throw new NotFoundException('Хэрэглэгч олдсонгүй');
    return { ok: true };
  }

  /** POST /admin/users/:id/password { password } — админ шинэ нууц үгийг тохируулна */
  @Post('users/:id/password')
  @Header('Cache-Control', 'no-store')
  async setPassword(
    @Req() req: UserRequest,
    @Param('id') id: string,
    @Body() body: { password?: unknown },
  ) {
    const problem = passwordProblem(body?.password);
    if (problem) throw new BadRequestException(problem);
    const target = await this.users
      .findOne({ id }, { _id: 0, id: 1, email: 1, isAdmin: 1 })
      .lean();
    if (!target) throw new NotFoundException('Хэрэглэгч олдсонгүй');
    if (target.isAdmin && target.id !== req.portalUser.sub) {
      throw new ForbiddenException('Өөр админы нууц үгийг солих боломжгүй');
    }
    await this.users.updateOne(
      { id },
      {
        $set: {
          passwordHash: hashPassword(body.password as string),
          failedLogins: 0,
        },
        // Нууц үг сэргээх хүсэлт (байвал) шийдэгдсэн
        $unset: { lockedUntil: '', resetRequestedAt: '' },
        // Хуучин нууц үгээр нэвтэрсэн бүх токен хүчингүй болно
        $inc: { tokenVersion: 1 },
      },
    );
    return { ok: true, email: target.email };
  }

  /** POST /admin/users/:id/name { name } — имэйлээс гаргасан түр нэрийг жинхэнэ нэрээр солино */
  @Post('users/:id/name')
  @Header('Cache-Control', 'no-store')
  async setName(@Param('id') id: string, @Body() body: { name?: unknown }) {
    const name =
      typeof body?.name === 'string'
        ? body.name.trim().replace(/\s+/g, ' ')
        : '';
    if (!name || name.length > NAME_MAX)
      throw new BadRequestException(`Нэр 1–${NAME_MAX} тэмдэгт байна`);
    const res = await this.users.updateOne(
      { id },
      { $set: { name, initials: initialsOf(name) } },
    );
    if (!res.matchedCount) throw new NotFoundException('Хэрэглэгч олдсонгүй');
    return { ok: true, name };
  }
}
