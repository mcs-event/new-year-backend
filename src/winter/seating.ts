import { REVEALS } from '../config/reveals';

export type SeatingPlan = {
  _id: string;
  published: boolean;
  tables: {
    number: number;
    guests: { name: string; company: string; userId?: string }[];
  }[];
};

/** The table screen opens for everyone at REVEALS.table, by the server's real clock
 *  (never the DEV clock or preview header). Before that: admins, or a manual publish. */
export const tableOpen = (now = Date.now()) => now >= Date.parse(REVEALS.table);

export function seatingFilter(admin?: boolean) {
  return admin === true || tableOpen()
    ? { _id: '2026' }
    : { _id: '2026', published: true };
}

type Table = SeatingPlan['tables'][number];

/** Guests as the app shows them: no user ids, only who "me" is */
const guestsFor = (table: Table, id: string) =>
  table.guests.map(({ name, company, userId }) => ({
    name,
    company,
    me: userId === id,
  }));

export function seatingContent(plan: SeatingPlan, id: string) {
  const table = plan.tables?.find((t) => t.guests.some((g) => g.userId === id));
  return {
    number: table?.number ?? null,
    guests: table ? guestsFor(table, id) : [],
  };
}

/** Every table in number order, for "see all tables" */
export function allSeatingContent(plan: SeatingPlan, id: string) {
  return [...(plan.tables ?? [])]
    .sort((a, b) => a.number - b.number)
    .map((t) => ({ number: t.number, guests: guestsFor(t, id) }));
}
