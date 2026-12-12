import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';
import { ORNAMENT_KINDS, type OrnamentKind } from './deco-tree.types';

// Хэн нэгний модонд өлгөсөн чимэглэл + захиа
@Schema({ collection: 'ornaments', versionKey: false })
export class OrnamentEntity {
  @Prop({ required: true, unique: true })
  id: string;

  /** Модны эзний user id */
  @Prop({ required: true, index: true })
  ownerId: string;

  /** Нэрээ нуусан ч хадгална — давхар өлгөхийг хориглоход хэрэгтэй */
  @Prop({ required: true })
  senderId: string;

  @Prop({ required: true })
  senderName: string;

  /** Өлгөх үеийн компани (TPG, MCST…) — захиа нээхэд badge болж харагдана */
  @Prop()
  senderCompany?: string;

  @Prop({ required: true })
  anonymous: boolean;

  @Prop({ required: true, enum: ORNAMENT_KINDS })
  kind: OrnamentKind;

  @Prop({ required: true })
  message: string;

  @Prop({ required: true })
  createdAt: Date;
}
export type OrnamentDoc = HydratedDocument<OrnamentEntity>;
export const OrnamentSchema = SchemaFactory.createForClass(OrnamentEntity);

// Нэг хүн нэг модонд нэг л удаа — давхар хүсэлт ирсэн ч DB зогсооно (E11000)
OrnamentSchema.index({ ownerId: 1, senderId: 1 }, { unique: true });
