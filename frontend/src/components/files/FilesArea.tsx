import { useEffect, useRef } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import FindItem from './FindItem'
import FolderPage from './FolderPage'
import { KindPage, SearchPage, StarredPage } from './ListPage'
import SharedPage from './SharedPage'
import TrashPage from './TrashPage'

/** The pages of Files, in one box that scrolls (addresses: utils/places.ts). */
export default function FilesArea() {
  const { pathname } = useLocation()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.scrollTo({ top: 0 }) }, [pathname])
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable]" data-testid="files">
      <Routes>
        <Route index element={<FolderPage />} />
        <Route path="shared" element={<SharedPage tab="with-me" />} />
        <Route path="shared/by-me" element={<SharedPage tab="by-me" />} />
        <Route path="shared/links" element={<SharedPage tab="links" />} />
        <Route path="starred" element={<StarredPage />} />
        <Route path="trash/:space?" element={<TrashPage />} />
        <Route path="documents" element={<KindPage key="documents" kind="documents" />} />
        <Route path="images" element={<KindPage key="images" kind="images" />} />
        <Route path="videos" element={<KindPage key="videos" kind="videos" />} />
        <Route path="audio" element={<KindPage key="audio" kind="audio" />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="item/:item" element={<FindItem />} />
        <Route path=":space/:folder?" element={<FolderPage />} />
      </Routes>
    </div>
  )
}
