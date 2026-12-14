// Ажилтнуудад Microsoft Entra-ийн Object ID (oid) урьдчилан холбох төлөвлөгөө — цэвэр функц
// (scripts/map-microsoft-ids.ts ашиглана). Entra-ийн хэрэглэгчийн экспорт (CSV)-ийн мөр бүрийг
// ажилтны жагсаалттай тулгана. Хэзээ ч ажилтан үүсгэхгүй, өөр oid-оор дарж бичихгүй;
// давхардсан, хоёрдмол, зөрчилтэй мөрийг тайлбартайгаар алгасна.

const GUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type DirectoryRow = {
  /** CSV-ийн мөрийн дугаар (тайланд) */
  line: number;
  oid: string;
  /** mail, userPrincipalName, (байвал) employeeEmail — аль нэг нь ажилтны имэйлтэй таарна */
  emails: string[];
  userType?: string;
};

export type EmployeeIdentity = {
  id: string;
  email: string;
  microsoftId?: string | null;
  microsoftTenantId?: string | null;
};

export type MappingPlan = {
  link: { userId: string; email: string; oid: string; line: number }[];
  unchanged: { userId: string; email: string; line: number }[];
  problems: { line: number; reason: string }[];
};

export function planMicrosoftMapping(
  rows: DirectoryRow[],
  employees: EmployeeIdentity[],
  tenantId: string,
): MappingPlan {
  const plan: MappingPlan = { link: [], unchanged: [], problems: [] };
  const tid = tenantId.toLowerCase();
  const byEmail = new Map(employees.map((e) => [e.email.toLowerCase(), e]));
  const byOid = new Map(
    employees
      .filter((e) => e.microsoftId && e.microsoftTenantId === tid)
      .map((e) => [e.microsoftId!.toLowerCase(), e]),
  );

  // Нэг oid эсвэл нэг ажилтан олон мөрөнд гарвал аль алиныг нь алгасна (аль нь зөв гэдгийг таахгүй)
  const oidCount = new Map<string, number>();
  for (const r of rows) {
    const oid = r.oid.trim().toLowerCase();
    oidCount.set(oid, (oidCount.get(oid) ?? 0) + 1);
  }
  const resolved = rows.map((r) => {
    const found = new Map<string, EmployeeIdentity>();
    for (const raw of r.emails) {
      const e = byEmail.get(raw.trim().toLowerCase());
      if (e) found.set(e.id, e);
    }
    return {
      row: r,
      oid: r.oid.trim().toLowerCase(),
      matches: [...found.values()],
    };
  });
  const employeeCount = new Map<string, number>();
  for (const { matches } of resolved) {
    if (matches.length === 1) {
      employeeCount.set(
        matches[0].id,
        (employeeCount.get(matches[0].id) ?? 0) + 1,
      );
    }
  }

  for (const { row, oid, matches } of resolved) {
    const problem = (reason: string) =>
      plan.problems.push({ line: row.line, reason });
    if (!GUID_RE.test(oid)) {
      problem(`Object ID буруу: "${row.oid}"`);
      continue;
    }
    if ((row.userType ?? '').toLowerCase() === 'guest') {
      problem('Зочин (Guest) бүртгэл — холбохгүй');
      continue;
    }
    if ((oidCount.get(oid) ?? 0) > 1) {
      problem(`Object ID ${oid} CSV-д давхардсан`);
      continue;
    }
    if (matches.length === 0) {
      problem(
        `Ажилтны жагсаалтад олдсонгүй (${row.emails.join(', ')}) — үүсгэхгүй`,
      );
      continue;
    }
    if (matches.length > 1) {
      problem(
        `Хоёрдмол: ${matches.map((m) => m.email).join(', ')} хоёр ажилтантай таарч байна`,
      );
      continue;
    }
    const employee = matches[0];
    if ((employeeCount.get(employee.id) ?? 0) > 1) {
      problem(`${employee.email} CSV-ийн олон мөрөнд таарч байна`);
      continue;
    }
    const currentOid = employee.microsoftId?.toLowerCase();
    if (currentOid) {
      if (currentOid === oid && employee.microsoftTenantId === tid) {
        plan.unchanged.push({
          userId: employee.id,
          email: employee.email,
          line: row.line,
        });
      } else {
        problem(
          `${employee.email} өөр Microsoft бүртгэлтэй (${currentOid}) холбогдсон — дарж бичихгүй`,
        );
      }
      continue;
    }
    const owner = byOid.get(oid);
    if (owner && owner.id !== employee.id) {
      problem(`Object ID ${oid} аль хэдийн ${owner.email}-д холбогдсон`);
      continue;
    }
    plan.link.push({
      userId: employee.id,
      email: employee.email,
      oid,
      line: row.line,
    });
  }
  return plan;
}

/** Энгийн CSV задлагч (хашилттай талбар, "" escape). Толгой мөрийг жижиг үсгээр, зайгүй буцаана */
export function parseCsv(text: string): { header: string[]; rows: string[][] } {
  const out: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((f) => f.trim())) out.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim())) out.push(row);
  const [head = [], ...rows] = out;
  return {
    header: head.map((h) => h.trim().toLowerCase().replace(/[\s_]/g, '')),
    rows,
  };
}

/** Entra-ийн экспорт (id/objectId, mail, userPrincipalName, userType) → DirectoryRow */
export function directoryRows(text: string): DirectoryRow[] {
  const { header, rows } = parseCsv(text);
  const col = (...names: string[]) =>
    names.map((n) => header.indexOf(n)).find((i) => i >= 0) ?? -1;
  const oidCol = col('objectid', 'id');
  if (oidCol < 0) throw new Error('CSV-д "id" эсвэл "objectId" багана алга');
  const emailCols = ['employeeemail', 'mail', 'userprincipalname', 'email']
    .map((n) => header.indexOf(n))
    .filter((i) => i >= 0);
  if (!emailCols.length) {
    throw new Error('CSV-д "mail" эсвэл "userPrincipalName" багана алга');
  }
  const typeCol = col('usertype');
  return rows.map((r, i) => ({
    line: i + 2,
    oid: r[oidCol] ?? '',
    emails: emailCols.map((c) => (r[c] ?? '').trim()).filter(Boolean),
    userType: typeCol >= 0 ? r[typeCol] : undefined,
  }));
}
