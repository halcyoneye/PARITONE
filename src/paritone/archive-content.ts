/** Shared index for the archive page and global search. */
type SearchableArchive = {
  title: string; en: string; category: string; abstract: string;
  findings: string[]; keywords: string[]; lead: string; date: string;
};
export function matchesArchive(record: SearchableArchive, query: string): boolean {
  const text = [record.title, record.en, record.category, record.abstract,
    ...record.findings, ...record.keywords, record.lead, record.date].join(" ");
  return text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
}
