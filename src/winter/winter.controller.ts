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
import { OrganizerGuard } from '../games/organizer.guard';
import {
  allSeatingContent,
  seatingPlanKey,
  seatingContent,
  type SeatingPlan,
} from './seating';
import {
  recapPeoplePipeline,
  refreshRecap,
  toRecapPerson,
  type RecapPerson,
  type RecapPersonRow,
} from './recap';
import { AGENDA } from './reveal-content';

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

  /** Хүн бүрийн бэлэн тойм (HTML): `_id` нь хэрэглэгчийн id */
  private get recaps() {
    return this.users.db.collection<{ _id: string; html: string }>(
      'personalWrapped2026v4',
    );
  }

  /** Тоймууд өөрчлөгддөггүй тул нэг л удаа уншина; уншиж чадаагүй бол дараагийн хүсэлт дахин оролдоно */
  private recapPeople?: Promise<RecapPerson[]>;
  private loadRecapPeople() {
    this.recapPeople ??= this.recaps
      .aggregate<RecapPersonRow>(recapPeoplePipeline)
      .toArray()
      .then((rows) => rows.map(toRecapPerson))
      .catch((error: unknown) => {
        this.recapPeople = undefined;
        throw error;
      });
    return this.recapPeople;
  }

  private canViewTables(admin?: boolean) {
    return admin === true || Date.now() >= Date.parse(REVEALS.table);
  }

  private myPlan(id: string) {
    return this.plans.findOne(seatingPlanKey, {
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
    const plan = this.canViewTables(user.isAdmin)
      ? await this.myPlan(req.portalUser.sub)
      : null;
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
    const user = await this.users
      .findOne({ id: req.portalUser.sub })
      .select('isAdmin')
      .lean();
    if (!user) throw new NotFoundException('Оролцогч олдсонгүй');
    const closed = { id, open: false, revealAt: null };
    if (id === 'table') {
      if (!this.canViewTables(user.isAdmin)) return closed;
      const plan = await this.myPlan(req.portalUser.sub);
      if (!plan) return closed;
      return {
        id,
        open: true,
        revealAt: null,
        content: seatingContent(plan, req.portalUser.sub),
      };
    }
    const revealAt = REVEALS.agenda;
    if (user.isAdmin !== true) {
      if (AGENDA.sample) return closed;
      if (Date.now() < Date.parse(revealAt))
        return { id, revealAt, open: false };
    }
    return { id, revealAt, open: true, content: AGENDA };
  }

  @Get('seating')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(UserGuard)
  async seating(@Req() req: UserRequest) {
    const user = await this.users
      .findOne({ id: req.portalUser.sub })
      .select('isAdmin')
      .lean();
    if (!user) throw new NotFoundException('Оролцогч олдсонгүй');
    if (!this.canViewTables(user.isAdmin))
      throw new NotFoundException('Ширээний хуваарилалт нээгдээгүй');
    const plan = await this.plans.findOne(seatingPlanKey, {
      projection: { tables: 1 },
    });
    if (!plan) throw new NotFoundException('Ширээний хуваарилалт нээгдээгүй');
    return { tables: allSeatingContent(plan, req.portalUser.sub) };
  }

  /** Нэвтэрсэн хүний өөрийнх нь тойм. Дэлгэц нь одоогоор зөвхөн админд нээлттэй */
  @Get('recap/me')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(UserGuard)
  async recap(@Req() req: UserRequest) {
    const user = await this.users
      .findOne({ id: req.portalUser.sub })
      .select('isAdmin')
      .lean();
    if (!user) throw new NotFoundException('Оролцогч олдсонгүй');
    if (!user.isAdmin) throw new NotFoundException('Тойм нээгдээгүй');
    const recap = await this.recaps.findOne(
      { _id: req.portalUser.sub },
      { projection: { _id: 0, html: 1 } },
    );
    if (!recap) throw new NotFoundException('Тойм олдсонгүй');
    const people = await this.loadRecapPeople();
    return {
      html: refreshRecap(recap.html, req.portalUser.sub, people, today()),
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
      if (
        await this.plans.findOne(seatingPlanKey, {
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
