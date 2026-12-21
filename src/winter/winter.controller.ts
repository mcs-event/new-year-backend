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
import {
  allSeatingContent,
  seatingFilter,
  tableOpen,
  seatingContent,
  type SeatingPlan,
} from './seating';
import { SAMPLE_AGENDA } from './reveal-content';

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

  private get plans() {
    return this.users.db.collection<SeatingPlan>('seatingPlans');
  }

  private myPlan(id: string, admin?: boolean) {
    return this.plans.findOne(seatingFilter(admin), {
      projection: {
        _id: 1,
        tables: { $elemMatch: { 'guests.userId': id } },
      },
    });
  }

  @Get('me')
  @Header('Cache-Control', 'no-store')
  @UseGuards(UserGuard)
  async profile(@Req() req: UserRequest) {
    const user = await this.users
      .findOne({ id: req.portalUser.sub })
      .select('name company isAdmin -_id')
      .lean();
    if (!user) throw new NotFoundException('Оролцогч олдсонгүй');
    const plan = await this.myPlan(req.portalUser.sub, user.isAdmin);
    return {
      seatingVisible: !!plan,
      table: plan?.tables?.[0]?.number ?? null,
      name: user.name,
      company: user.company,
      admin: !!user.isAdmin,
    };
  }

  @Get('reveal/:id')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(UserGuard)
  async reveal(@Req() req: UserRequest, @Param('id') id: string) {
    if (!isRevealId(id)) throw new NotFoundException('Ийм хэсэг алга');
    if (id === 'table') {
      const user = await this.users
        .findOne({ id: req.portalUser.sub })
        .select('isAdmin')
        .lean();
      if (!user) throw new NotFoundException('Оролцогч олдсонгүй');
      const plan = await this.myPlan(req.portalUser.sub, user.isAdmin);
      // Until the reveal time the app counts down to it; after it, no plan means nothing to show
      if (!plan)
        return {
          id,
          open: false,
          revealAt: tableOpen() ? null : REVEALS.table,
        };
      return {
        id,
        open: true,
        revealAt: null,
        content: seatingContent(plan, req.portalUser.sub),
      };
    }
    const revealAt = REVEALS[id];
    const open =
      requestNow(req).getTime() >= Date.parse(revealAt) ||
      previewReveal(req) ||
      // admins see the (sample) agenda before its reveal
      !!(
        await this.users
          .findOne({ id: req.portalUser.sub })
          .select('isAdmin')
          .lean()
      )?.isAdmin;
    if (!open) return { id, revealAt, open: false };
    return { id, revealAt, open: true, content: SAMPLE_AGENDA };
  }

  /**
   * Бүх ширээ: өөрийн ширээтэй ижил дүрмээр нээгдэнэ (REVEALS.table-ийн цагаас хойш,
   * эсвэл нийтлэгдсэн үед); админ үргэлж харна.
   */
  @Get('seating')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(UserGuard)
  async seating(@Req() req: UserRequest) {
    const user = await this.users
      .findOne({ id: req.portalUser.sub })
      .select('isAdmin')
      .lean();
    if (!user) throw new NotFoundException('Оролцогч олдсонгүй');
    const plan = await this.plans.findOne(seatingFilter(user.isAdmin), {
      projection: { tables: 1 },
    });
    if (!plan) throw new NotFoundException('Ширээний хуваарилалт нээгдээгүй');
    return { tables: allSeatingContent(plan, req.portalUser.sub) };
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
      if (
        await this.plans.findOne(seatingFilter(true), {
          projection: { _id: 1 },
        })
      )
        throw new BadRequestException(
          'Ширээг нэгдсэн хуваарилалтаас шинэчилнэ',
        );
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
