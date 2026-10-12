'use client'

import { ListingStudio } from '@/components/listings/ListingStudio'

/**
 * "Promote my event/program", shared by the Events and Programs hubs of every
 * member dashboard. Since Slice 25c it is the full listing studio: create with
 * a free or paid price, edit while under review or after changes are
 * requested, pay the listing fee for an approved paid listing, and see it live.
 * Kept under this name so the existing hubs need no change.
 */
export function PromoteListingPanel({ entityType }: { entityType: 'EVENT' | 'PROGRAM' }) {
  return <ListingStudio kind={entityType} />
}
