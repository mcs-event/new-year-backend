/**
 * Ростерын нэр "Овог Нэр" хэлбэртэй (scripts/read-mcst.py): эхний үг нь овог, үлдсэн нь нэр.
 * Нэг үгтэй нэр (жишээ нь "Админ") овоггүй.
 */
export function splitName(name: string): {
  lastName: string | null;
  firstName: string;
} {
  const [first, ...rest] = name.trim().split(/\s+/);
  if (!rest.length) return { lastName: null, firstName: first ?? '' };
  return { lastName: first, firstName: rest.join(' ') };
}
