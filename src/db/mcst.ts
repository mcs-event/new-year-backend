import type { Connection } from 'mongoose';

export type McstEmployee = {
  employeeNo: number;
  name: string;
  email: string | null;
  birthDay: string | null;
  hiredOn: string | null;
  zodiac: string | null;
  department: string;
  position: string;
};

export const rosterNumberFields = {
  MCST: 'mcstEmployeeNo',
  TPG: 'tpgEmployeeNo',
  // DB-ийн талбарын нэр хуучнаараа (өгөгдөл шилжүүлэхгүйн тулд)
  TPI: 'tppiEmployeeNo',
  EM: 'emEmployeeNo',
  ESCHOOL: 'eschoolEmployeeNo',
  AA: 'aaEmployeeNo',
} as const;

export type RosterCompany = keyof typeof rosterNumberFields;

export function mcstEmployees(db: Connection) {
  return db.collection<McstEmployee>('mcst_employees');
}

const zodiac = [
  'Матар',
  'Хумх',
  'Загас',
  'Хонь',
  'Үхэр',
  'Ихэр',
  'Мэлхий',
  'Арслан',
  'Охин',
  'Жинлүүр',
  'Хилэнц',
  'Нум',
];
const boundaries = [20, 19, 21, 20, 21, 21, 23, 23, 23, 23, 22, 22];

export function zodiacFor(birthday: string) {
  const [month, day] = birthday.split('-').map(Number);
  return zodiac[(month - 1 + Number(day >= boundaries[month - 1])) % 12];
}
