// Тестэд: Mongoose Model-ийн энд ашигладаг хэдэн үйлдлийг санах ойд дуурайлгана.
// Үйлдэл бүр синхрон (нэг алхамд) ажилладаг тул MongoDB-ийн нэг баримтын atomic байдалтай адил.
// Production build-д орохгүй (tsconfig.build.json: **/*.testing.ts).
export type Doc = Record<string, unknown>;

type Cond = {
  $exists?: boolean;
  $gt?: Date | number;
  $lt?: Date | number;
  $ne?: unknown;
};

export function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([key, cond]) => {
    const value = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      const c = cond as Cond;
      if (c.$exists !== undefined && (value !== undefined) !== c.$exists)
        return false;
      if (
        c.$gt !== undefined &&
        !(value !== undefined && (value as number) > (c.$gt as number))
      )
        return false;
      if (
        c.$lt !== undefined &&
        !(value !== undefined && (value as number) < (c.$lt as number))
      )
        return false;
      if ('$ne' in c && value === c.$ne) return false;
      return true;
    }
    return value === cond;
  });
}

function apply(doc: Doc, update: Doc, inserted: boolean) {
  const u = update as {
    $set?: Doc;
    $unset?: Doc;
    $inc?: Record<string, number>;
    $setOnInsert?: Doc;
  };
  Object.assign(doc, u.$set ?? {});
  if (inserted) Object.assign(doc, u.$setOnInsert ?? {});
  for (const key of Object.keys(u.$unset ?? {})) delete doc[key];
  for (const [key, n] of Object.entries(u.$inc ?? {}))
    doc[key] = ((doc[key] as number) ?? 0) + n;
}

const plainFilter = (filter: Doc) =>
  Object.fromEntries(
    Object.entries(filter).filter(
      ([, v]) => !(v && typeof v === 'object' && !(v instanceof Date)),
    ),
  );

export function fakeModel(docs: Doc[]) {
  const query = <T>(value: () => T) => {
    const q = {
      lean: () => Promise.resolve(value()),
      select: () => q,
      limit: () => q,
      sort: () => q,
      exec: () => Promise.resolve(value()),
    };
    return q;
  };
  return {
    findOne: (filter: Doc) =>
      query(() => {
        const d = docs.find((x) => matches(x, filter));
        return d ? { ...d } : null;
      }),
    find: (filter: Doc) =>
      query(() =>
        docs.filter((d) => matches(d, filter)).map((d) => ({ ...d })),
      ),
    exists: (filter: Doc) =>
      Promise.resolve(docs.some((d) => matches(d, filter)) ? {} : null),
    create(doc: Doc) {
      docs.push({ ...doc });
      return Promise.resolve(doc);
    },
    updateOne(filter: Doc, update: Doc, opts?: { upsert?: boolean }) {
      let doc = docs.find((d) => matches(d, filter));
      let inserted = false;
      if (!doc && opts?.upsert) {
        doc = { ...plainFilter(filter) };
        docs.push(doc);
        inserted = true;
      }
      if (doc) apply(doc, update, inserted);
      return Promise.resolve({
        matchedCount: doc ? 1 : 0,
        modifiedCount: doc ? 1 : 0,
      });
    },
    findOneAndUpdate(filter: Doc, update: Doc) {
      // Хүсэлт ирэх мөчид нэг алхамд (await-аас өмнө) өөрчилнө
      const doc = docs.find((d) => matches(d, filter));
      if (doc) apply(doc, update, false);
      const snapshot = doc ? { ...doc } : null;
      return query(() => snapshot);
    },
    findOneAndDelete(filter: Doc) {
      const i = docs.findIndex((d) => matches(d, filter));
      const doc = i >= 0 ? docs.splice(i, 1)[0] : null;
      return query(() => doc);
    },
  };
}
