// Deco My Tree API төрлүүд (frontend: src/features/deco-tree/types.ts-тэй ижил)

export const ORNAMENT_KINDS = [
  'candy',
  'snowman',
  'stocking',
  'bauble',
  'wreath',
  'cake',
  'gingerbread',
  'bow',
  'money',
] as const;
export type OrnamentKind = (typeof ORNAMENT_KINDS)[number];

export const MESSAGE_MAX = 300;

export interface OrnamentView {
  id: string;
  kind: OrnamentKind;
  /** Нэрээ нуусан бол null */
  authorName: string | null;
  /** Илгээгчийн компани; нэрээ нуусан эсвэл мэдэгдэхгүй бол null */
  authorCompany: string | null;
  /** Зөвхөн модны эзэнд буцаана */
  message?: string;
  createdAt: Date;
}

export interface TreeView {
  owner: { id: string; name: string };
  ornaments: OrnamentView[];
  myOrnamentId: string | null;
}

export interface PersonView {
  id: string;
  name: string;
  /** Ижил нэртэй хүмүүсийг ялгахад */
  email: string;
  /** Компаниар шүүхэд (TPG, MCST, EM, TPI…) */
  company: string | null;
  ornamentCount: number;
}

export interface NewOrnament {
  kind: OrnamentKind;
  message: string;
  anonymous: boolean;
}
