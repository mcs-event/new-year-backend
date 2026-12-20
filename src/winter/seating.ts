export type SeatingPlan = {
  _id: string;
  published: boolean;
  tables: {
    number: number;
    guests: { name: string; company: string; userId?: string }[];
  }[];
};

// Manual publication only. Neither the agenda clock nor DEV preview grants access.
export function seatingFilter(admin?: boolean) {
  return admin === true ? { _id: '2026' } : { _id: '2026', published: true };
}

export function seatingContent(plan: SeatingPlan, id: string) {
  const table = plan.tables?.find((t) => t.guests.some((g) => g.userId === id));
  return {
    number: table?.number ?? null,
    guests:
      table?.guests.map(({ name, company, userId }) => ({
        name,
        company,
        me: userId === id,
      })) ?? [],
  };
}
