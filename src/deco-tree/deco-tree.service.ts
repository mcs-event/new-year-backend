import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Model } from 'mongoose';
import type { UserJwtPayload } from '../auth/auth.types';
import { UserEntity } from '../db/schemas';
import { OrnamentEntity } from './deco-tree.schema';
import type {
  NewOrnament,
  OrnamentView,
  PersonView,
  TreeView,
} from './deco-tree.types';

const DUPLICATE_KEY = 11000;

@Injectable()
export class DecoTreeService {
  constructor(
    @InjectModel(UserEntity.name)
    private readonly users: Model<UserEntity>,
    @InjectModel(OrnamentEntity.name)
    private readonly ornaments: Model<OrnamentEntity>,
  ) {}

  /**
   * Өөрөөс бусад бүх хүн, модон дээрх чимэглэлийн тоотой.
   * Бодит хүн биш данс гарахгүй: seed-admin-ийн админ (id `admin-…`, жишээ нь admin@event.mn), test данс.
   */
  async people(meId: string): Promise<PersonView[]> {
    const [users, counts] = await Promise.all([
      this.users
        .find({ id: { $ne: meId, $not: /^admin-/ }, isTest: { $ne: true } })
        .select('id name email company -_id')
        .sort({ name: 1 })
        .lean(),
      this.ornaments.aggregate<{ _id: string; count: number }>([
        { $group: { _id: '$ownerId', count: { $sum: 1 } } },
      ]),
    ]);
    const countByOwner = new Map(counts.map((row) => [row._id, row.count]));
    return users.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      company: user.company ?? null,
      ornamentCount: countByOwner.get(user.id) ?? 0,
    }));
  }

  async tree(meId: string, ownerId: string): Promise<TreeView> {
    const owner = await this.users
      .findOne({ id: ownerId })
      .select('id name -_id')
      .lean();
    if (!owner) throw new NotFoundException('Мод олдсонгүй');

    const ornaments = await this.ornaments
      .find({ ownerId })
      .sort({ createdAt: 1 })
      .lean();
    const isOwner = ownerId === meId;
    const mine = ornaments.find((item) => item.senderId === meId);

    return {
      owner: { id: owner.id, name: owner.name },
      // Захиаг модны эзэн, эсвэл тухайн чимэглэлийг өлгөсөн хүн л уншина
      ornaments: ornaments.map((item) =>
        toView(item, isOwner || item.senderId === meId),
      ),
      myOrnamentId: mine?.id ?? null,
    };
  }

  async hang(
    me: UserJwtPayload,
    ownerId: string,
    input: NewOrnament,
  ): Promise<OrnamentView> {
    if (ownerId === me.sub) {
      throw new BadRequestException('Өөрийн модонд өлгөх боломжгүй');
    }
    const [ownerExists, sender] = await Promise.all([
      this.users.exists({ id: ownerId }),
      this.users.findOne({ id: me.sub }).select('company -_id').lean(),
    ]);
    if (!ownerExists) throw new NotFoundException('Мод олдсонгүй');

    try {
      const created = await this.ornaments.create({
        id: randomUUID(),
        ownerId,
        senderId: me.sub,
        senderName: me.name,
        senderCompany: sender?.company,
        anonymous: input.anonymous,
        kind: input.kind,
        message: input.message,
        createdAt: new Date(),
      });
      return toView(created, true); // өлгөсөн хүн өөрийн захиагаа шууд нээж болно
    } catch (error) {
      if ((error as { code?: number }).code === DUPLICATE_KEY) {
        throw new ConflictException(
          'Та энэ модонд аль хэдийн чимэглэл өлгөсөн',
        );
      }
      throw error;
    }
  }
}

function toView(item: OrnamentEntity, withMessage: boolean): OrnamentView {
  return {
    id: item.id,
    kind: item.kind,
    authorName: item.anonymous ? null : item.senderName,
    authorCompany: item.anonymous ? null : (item.senderCompany ?? null),
    message: withMessage ? item.message : undefined,
    createdAt: item.createdAt,
  };
}
