/**
 * Record Donation, family members (16 Dec 2026, C1): a sponsor's family as
 * already saved anywhere, so it is never typed again. Saved family members
 * come first; then people saved elsewhere for the same family (a relative's
 * birthday on the Add Sponsor form, a linked monthly sponsor and their
 * family), each once by name. Those extra people have an id with a prefix
 * ("occ:", "ms:", "mfm:", "fm:") and are saved as family members of this
 * sponsor the first time they are picked. Pure, so it can be tested.
 */

export interface FamilyPerson { id: string; name: string; relation: string }

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const isSelf = (r: string | null | undefined) => !r || !r.trim() || r.trim().toLowerCase() === 'self';

/** True for a person not yet saved as this sponsor's family member. */
export const isUnsavedPerson = (id: string) => /^(occ|ms|mfm|fm):/.test(id);

/**
 * Saved members, then the extra people (not the head, not "Self", not empty,
 * not already listed by name), each once.
 */
export function mergeFamilyPeople(saved: FamilyPerson[], extras: { id: string; name: string | null | undefined; relation: string | null | undefined }[], headName: string): FamilyPerson[] {
  const out = [...saved];
  const seen = new Set([norm(headName), ...saved.map((m) => norm(m.name))]);
  for (const e of extras) {
    const name = (e.name || '').trim();
    if (!name || isSelf(e.relation) || seen.has(norm(name))) continue;
    seen.add(norm(name));
    out.push({ id: e.id, name, relation: (e.relation || '').trim() });
  }
  return out;
}

/** The listed person with this name (for linking an occasion to its person), if any. */
export function personByName(people: FamilyPerson[], name: string | null | undefined): FamilyPerson | undefined {
  const n = norm(name || '');
  return n ? people.find((p) => norm(p.name) === n) : undefined;
}
