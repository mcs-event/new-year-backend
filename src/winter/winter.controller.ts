import { rosterNumberFields } from '../db/mcst';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { UserGuard, type UserRequest } from '../auth/user.guard';
import { UserEntity } from '../db/schemas';
import { REVEALS, isRevealId } from '../config/reveals';
import { previewReveal, requestNow } from '../games/dev-mode';
import { OrganizerGuard } from '../games/organizer.guard';
import { SAMPLE_AGENDA, tableFor } from './reveal-content';

const calendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ulaanbaatar',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
function today() {
  const parts = Object.fromEntries(
    calendar.formatToParts().map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

@Controller('winter')
export class WinterController {
  constructor(
    @InjectModel(UserEntity.name) private readonly users: Model<UserEntity>,
  ) {}

  /** Profile without the table: that only comes from /winter/reveal/table after its date. */
  @Get('me')
  @Header('Cache-Control', 'no-store')
  @UseGuards(UserGuard)
  async profile(@Req() req: UserRequest) {
    const user = await this.users
      .findOne({ id: req.portalUser.sub })
      .select(
        'id name company hiredOn winterHighlights isAdmin isTest mcstEmployeeNo tpgEmployeeNo tppiEmployeeNo emEmployeeNo eschoolEmployeeNo aaEmployeeNo birthDay zodiac position department',
      )
      .lean();
    if (!user) throw new NotFoundException('Оролцогч олдсонгүй');
    const employee =
      !user.isTest &&
      Object.values(rosterNumberFields).some((field) => user[field] != null)
        ? user
        : null;
    const groups = employee && [
      {
        title: 'Ижил орд',
        value: employee.zodiac,
        filter: { zodiac: employee.zodiac },
      },
      {
        title: 'Ижил төрсөн өдөр',
        value: employee.birthDay,
        filter: { birthDay: employee.birthDay },
      },
      {
        title: 'Ижил өдөр ажилд орсон',
        value: (employee.hiredOn ?? '').slice(5),
        filter: {
          hiredOn: { $regex: `-${(employee.hiredOn ?? '').slice(5)}$` },
        },
      },
    ];
    const wrapUps =
      employee && groups
        ? await Promise.all(
            groups
              .filter(({ value }) => value)
              .map(async ({ title, value, filter }) => ({
                title,
                value,
                people: (
                  await this.users
                    .find({
                      ...filter,
                      id: { $ne: employee.id },
                      $or: Object.values(rosterNumberFields).map((field) => ({
                        [field]: { $exists: true },
                      })),
                    })
                    .select('name -_id')
                    .sort({ name: 1, id: 1 })
                    .lean()
                ).map(({ name }) => name),
              })),
          )
        : undefined;
    return {
      name: employee?.name ?? user.name,
      company: user.company,
      hiredOn: employee?.hiredOn ?? user.hiredOn ?? null,
      ...(employee && {
        department: employee.department,
        position: employee.position,
        wrapUps,
      }),
      highlights: user.winterHighlights ?? [],
      // Админд зөвхөн нууц үг тохируулах дэлгэц харагдана
      admin: !!user.isAdmin,
    };
  }

  /**
   * A locked screen (config/reveals.ts). Before its date the answer is only the date;
   * the content is never sent. Developer mode can preview it with a header.
   */
  @Get('reveal/:id')
  @UseGuards(UserGuard)
  async reveal(@Req() req: UserRequest, @Param('id') id: string) {
    if (!isRevealId(id)) throw new NotFoundException('Ийм хэсэг алга');
    const revealAt = REVEALS[id];
    const open =
      requestNow(req).getTime() >= Date.parse(revealAt) || previewReveal(req);
    if (!open) return { id, revealAt, open: false };
    if (id === 'agenda')
      return { id, revealAt, open: true, content: SAMPLE_AGENDA };
    const user = await this.users
      .findOne({ id: req.portalUser.sub })
      .select('name tableNo')
      .lean();
    if (!user) throw new NotFoundException('Оролцогч олдсонгүй');
    // Нэг ширээнд суусан хүмүүс нэг групп
    const tablemates = user.tableNo
      ? await this.users
          .find({ tableNo: user.tableNo })
          .select('name -_id')
          .sort({ name: 1 })
          .lean()
      : [];
    return {
      id,
      revealAt,
      open: true,
      content: tableFor({
        ...user,
        tablemates: tablemates.map(({ name }) => name),
      }),
    };
  }

  /** Зохион байгуулагч оролцогчийн шинэ жилийн профайлыг тохируулна */
  @Post('profile')
  @UseGuards(OrganizerGuard)
  async configure(
    @Body()
    body: {
      email?: string;
      table?: number | null;
      hiredOn?: string;
      highlights?: string[];
    },
  ) {
    if (typeof body?.email !== 'string')
      throw new BadRequestException('Имэйл шаардлагатай');
    const fields: Partial<UserEntity> = {};
    if (body.table !== undefined) {
      // null эсвэл 0 = ширээ хуваарилаагүй
      const table = body.table ?? 0;
      if (!Number.isInteger(table) || table < 0 || table > 999)
        throw new BadRequestException('Ширээний дугаар 1–999 бүхэл тоо байна');
      fields.tableNo = table;
    }
    if (body.hiredOn !== undefined) {
      const date = body.hiredOn;
      if (
        typeof date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date ||
        date > today()
      ) {
        throw new BadRequestException(
          'Ажилд орсон огноог YYYY-MM-DD хэлбэрээр оруулна уу',
        );
      }
      fields.hiredOn = date;
    }
    if (Array.isArray(body.highlights))
      fields.winterHighlights = body.highlights
        .filter(
          (item): item is string => typeof item === 'string' && !!item.trim(),
        )
        .map((item) => item.trim().slice(0, 240))
        .slice(0, 12);
    if (!Object.keys(fields).length)
      throw new BadRequestException('Шинэчлэх мэдээлэл оруулна уу');
    const result = await this.users.updateOne(
      { email: body.email.trim().toLowerCase() },
      { $set: fields },
    );
    if (!result.matchedCount) throw new NotFoundException('Оролцогч олдсонгүй');
    return { ok: true };
  }
}
