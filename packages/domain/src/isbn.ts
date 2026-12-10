/** ISBN-13 checksum validation (spec Prompt 9). */
export function isValidIsbn13(raw: string): boolean {
  const s = raw.replace(/[-\s]/g, '');
  if (!/^97[89]\d{10}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(s[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === Number(s[12]);
}
