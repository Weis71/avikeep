import { forwardRef } from 'react'
import type { Command } from '../command/CommandPalette'
import NotificationBell from '../notifications/NotificationBell'
import SearchBar, { type SearchBarHandle } from '../search/SearchBar'
import AccountButton from './AccountButton'

/** From `lg` up: search on the left, where the eye starts; notifications and
 *  the account on the right. Phones have MobileTopBar. */
export default forwardRef<SearchBarHandle, { commands: Command[] }>(function TopBar({ commands }, search) {
  return (
    <header className="relative z-30 hidden h-16 shrink-0 items-center gap-4 border-b border-[var(--hairline)] px-5 sm:px-8 lg:flex">
      <SearchBar ref={search} commands={commands} className="w-full max-w-[560px]" />
      <div className="ml-auto flex items-center gap-2">
        <NotificationBell id="rail-notifications" />
        <AccountButton size="md" />
      </div>
    </header>
  )
})
