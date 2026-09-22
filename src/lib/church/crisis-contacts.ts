/**
 * A church's own crisis contacts, and how a member reaches them.
 *
 * This is "dedicated crisis routing" built the only way that does not break the
 * promise the product rests on: a church never learns which member is in
 * crisis. The direction is member-ward. A church configures its own care line;
 * a member of that church, on the crisis screen, is SHOWN it beside the national
 * hotlines; the church is never told the member saw it. Nothing about the
 * member's state leaves the member. The national hotlines are always shown
 * regardless of anything here -- a church contact only ever adds a resource, it
 * can never replace or hide one.
 *
 * Plain ASCII only: non-ASCII characters are transliterated in this repository.
 */
import { prisma } from '@/lib/prisma'

/** Shaped like CRISIS_HOTLINES, so the crisis screen renders it the same way. */
export interface CrisisContactView {
  id: string
  label: string
  /** A phone number to show, or null when this contact is a link only. */
  number: string | null
  /** tel: or https: href. */
  href: string | null
  detail: string | null
}

function toHref(phone: string | null, url: string | null): string | null {
  if (phone) return `tel:${phone.replace(/[^+0-9]/g, '')}`
  if (url) return url
  return null
}

/**
 * The active crisis contacts of every church a user actively belongs to.
 *
 * Resolved from the user's own memberships, so a member only ever sees the care
 * lines of churches they belong to, and one church's contacts never leak to
 * another's members.
 */
export async function crisisContactsForUser(userId: string): Promise<CrisisContactView[]> {
  const memberships = await prisma.churchMembership.findMany({
    where: { userId, status: 'ACTIVE' },
    select: { churchId: true },
  })
  if (memberships.length === 0) return []

  const rows = await prisma.churchCrisisContact.findMany({
    where: { churchId: { in: memberships.map((m) => m.churchId) }, active: true },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, label: true, phone: true, url: true, detail: true },
  })
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    number: r.phone,
    href: toHref(r.phone, r.url),
    detail: r.detail,
  }))
}

/** Every crisis contact of a church, for an admin to manage (including inactive). */
export async function listChurchCrisisContacts(churchId: string) {
  return prisma.churchCrisisContact.findMany({
    where: { churchId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      label: true,
      phone: true,
      url: true,
      detail: true,
      active: true,
      sortOrder: true,
    },
  })
}

export type CreateContactResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'no_contact_method' }

/** Creates a crisis contact. At least one of phone/url is required. */
export async function createChurchCrisisContact(
  churchId: string,
  input: { label: string; phone?: string | null; url?: string | null; detail?: string | null; sortOrder?: number }
): Promise<CreateContactResult> {
  const phone = input.phone?.trim() || null
  const url = input.url?.trim() || null
  // A contact nobody can reach is not a contact.
  if (!phone && !url) return { ok: false, reason: 'no_contact_method' }

  const row = await prisma.churchCrisisContact.create({
    data: {
      churchId,
      label: input.label,
      phone,
      url,
      detail: input.detail?.trim() || null,
      sortOrder: input.sortOrder ?? 0,
    },
    select: { id: true },
  })
  return { ok: true, id: row.id }
}

/** Deletes a crisis contact, scoped to its church so an admin cannot touch another's. */
export async function deleteChurchCrisisContact(churchId: string, id: string): Promise<boolean> {
  const result = await prisma.churchCrisisContact.deleteMany({ where: { id, churchId } })
  return result.count > 0
}
