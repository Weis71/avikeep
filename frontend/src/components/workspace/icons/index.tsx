// workspace/icons — AVIkeep Workspace's own icon language.
//
// Every mark below is hand-drawn for this product, not pulled from a library
// and not modeled on Word/Excel/PowerPoint, Google Workspace or ONLYOFFICE.
//
// The rules that make nineteen glyphs read as one family:
//
//   Grid      24×24, but drawn inside a ~17u optical box (roughly 3.5→20.5).
//             The generous margin is what stops icons from crowding their
//             tile at 36–44px, and it's the single biggest difference between
//             "an icon set" and "some SVGs".
//   Stroke    1.5, uniform. Fine enough to read as premium at 16px, heavy
//             enough to survive OLED dark without shimmering.
//   Corners   rx 3–3.5 on plates, round caps and joins everywhere. Nothing
//             in the set has a hard 90° corner.
//   Colour    currentColor only. An icon's colour is entirely the text-colour
//             class at the call site, which is what makes light and OLED dark
//             both correct with zero theme-specific code in this file.
//
// The kind trio is deliberately differentiated by *silhouette* first, so it
// reads before colour does and stays legible for colour-blind users:
// Document is a portrait plate, Spreadsheet is a quartered plate,
// Presentation is a landscape screen on a stand. None of them has the folded
// corner that every Office/Drive file icon shares.
//
// Fills are rationed to two places — the sender/recipient dots and the
// suggestion sparkle — because a filled mark in a line-art set is a strong
// signal, and spending it twice keeps it meaningful.
//
// These glyphs carry no motion of their own. Hover belongs to the tile that
// holds them — the tiles already scale on group-hover, and an icon that also
// scaled would compound into a 9% jump instead of the intended 5%. An icon is
// a passenger in its container's animation, never a second animator.

import { cn } from '../../ui'

export type WorkspaceIconType = React.ComponentType<React.SVGProps<SVGSVGElement>>

function Glyph({ className, children, ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn(className)}
      {...props}
    >
      {children}
    </svg>
  )
}

/** Workspace Document — a portrait plate with a left-aligned text rhythm.
 *  The short last line is what makes it read as prose rather than as a list. */
export function IconDocument(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="5.5" y="3.5" width="13" height="17" rx="3.25" />
      <path d="M9 9h6M9 12.5h6M9 16h3.5" />
    </Glyph>
  )
}

/** Workspace Spreadsheet — the same plate, quartered by one rule each way.
 *  A single cross rather than a dense cell grid: structure, not arithmetic. */
export function IconSpreadsheet(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3.25" />
      <path d="M3.5 10h17M10.5 10v9.5" />
    </Glyph>
  )
}

/** Workspace Presentation — a landscape screen on a stand. The stand is the
 *  whole idea: it says "shown to a room" without borrowing a slide-deck
 *  cliché, and it can't be confused with the Analytics bars. */
export function IconPresentation(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="3.5" y="3.5" width="17" height="12" rx="3.25" />
      <path d="M12 15.5v2.5" />
      <path d="M8.5 20.5 12 18l3.5 2.5" />
    </Glyph>
  )
}

export function IconFolder(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M3.5 7.75A2.25 2.25 0 0 1 5.75 5.5h3.1a2 2 0 0 1 1.5.68l1.15 1.32h6.75a2.25 2.25 0 0 1 2.25 2.25v6.5a2.25 2.25 0 0 1-2.25 2.25H5.75a2.25 2.25 0 0 1-2.25-2.25Z" />
    </Glyph>
  )
}

/** Import — into an open tray, so it reads as "bring in", not "download". */
export function IconImport(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M12 3.5v9.5" />
      <path d="M8.25 9.75 12 13.5l3.75-3.75" />
      <path d="M4.5 16v2a2.5 2.5 0 0 0 2.5 2.5h10a2.5 2.5 0 0 0 2.5-2.5v-2" />
    </Glyph>
  )
}

/** Favorites — a rounded 5-point star. Call sites that toggle it add
 *  `fill-current` when starred, which overrides this component's fill="none",
 *  so no `filled` prop is needed here. */
export function IconFavorites(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M12 3.75 14.32 9.3l6 .5-4.55 3.94 1.37 5.85L12 16.5l-5.14 3.09 1.37-5.85L3.68 9.8l6-.5Z" />
    </Glyph>
  )
}

export function IconRecent(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <circle cx="12" cy="12" r="8.25" />
      <path d="M12 7.25V12l3.25 1.9" />
    </Glyph>
  )
}

/** Shared with me — a dot (them) flowing into a plate (your workspace).
 *  Direction is the entire signal that separates it from Shared by me. */
export function IconSharedWithMe(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <circle cx="4.25" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <path d="M6.75 12h4.75" />
      <path d="M9.4 9.4 12 12l-2.6 2.6" />
      <rect x="13.75" y="5.5" width="6.75" height="13" rx="2.75" />
    </Glyph>
  )
}

/** Shared by me — the exact mirror of Shared with me, not a second drawing. */
export function IconSharedByMe(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="3.5" y="5.5" width="6.75" height="13" rx="2.75" />
      <path d="M12.5 12h4.75" />
      <path d="M14.6 9.4 17.25 12l-2.65 2.6" />
      <circle cx="19.75" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </Glyph>
  )
}

export function IconTags(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M11.4 4H6.5A2.5 2.5 0 0 0 4 6.5v4.9a2 2 0 0 0 .59 1.42l7.6 7.6a2 2 0 0 0 2.82 0l4.9-4.9a2 2 0 0 0 0-2.82l-7.6-7.6A2 2 0 0 0 11.4 4Z" />
      <circle cx="8.4" cy="8.4" r="1.15" fill="currentColor" stroke="none" />
    </Glyph>
  )
}

export function IconSearch(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <circle cx="10.75" cy="10.75" r="6.75" />
      <path d="M20 20l-4.45-4.45" />
    </Glyph>
  )
}

/** Filters — three sliders at different settings. The knobs sit in gaps in
 *  the rails rather than on top of them, so the mark never needs a fill to
 *  punch through a line (which breaks the moment the background changes). */
export function IconFilters(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M3.75 6.5h3.4M11.15 6.5h9.1" />
      <circle cx="9.15" cy="6.5" r="2" />
      <path d="M3.75 12h8.15M15.9 12h4.35" />
      <circle cx="13.9" cy="12" r="2" />
      <path d="M3.75 17.5h1.4M9.15 17.5h11.1" />
      <circle cx="7.15" cy="17.5" r="2" />
    </Glyph>
  )
}

export function IconActivity(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M3.5 12h3.2l1.9-5.75 3.4 11.5 2.1-7.4 1.35 1.65h5.05" />
    </Glyph>
  )
}

/** Analytics — an ascending trio. Every bar steps up, because that is the
 *  shape "trending well" actually has; a flat bar chart says nothing. */
export function IconAnalytics(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path d="M5.75 19.5v-5.25M12 19.5v-9.75M18.25 19.5V4.5" />
    </Glyph>
  )
}

/** Templates — a plate with a second one peeking from behind. The back card
 *  is a partial L, not a full rectangle, so two outlines never cross. */
export function IconTemplates(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="3.5" y="8.5" width="12" height="12" rx="3.25" />
      <path d="M8.5 4.5h9.75a2.25 2.25 0 0 1 2.25 2.25v9.75" />
    </Glyph>
  )
}

/** Version History — a clock with a rewind arc, so it can never be mistaken
 *  for the plain Recent clock inside the same panel. */
export function IconVersionHistory(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <circle cx="12" cy="13.25" r="7.25" />
      <path d="M12 9.5v3.75l2.6 1.5" />
      <path d="M8.9 4.35A8.4 8.4 0 0 1 12 3.6" />
      <path d="M6.9 5.65 8.9 4.35 7.6 2.4" />
    </Glyph>
  )
}

/** Workspace Overview — an even bento grid. Deliberately more regular than
 *  Productivity Widgets below, so the two "grid of tiles" marks stay
 *  distinguishable rather than becoming duplicates. */
export function IconWorkspaceOverview(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="3.5" y="3.5" width="7.75" height="7.75" rx="2.25" />
      <rect x="13.75" y="3.5" width="6.75" height="4.75" rx="2" />
      <rect x="13.75" y="10.75" width="6.75" height="9.75" rx="2.25" />
      <rect x="3.5" y="13.75" width="7.75" height="6.75" rx="2.25" />
    </Glyph>
  )
}

/** Smart Suggestions — the one solid mark in the set. Suggestions are the
 *  most "alive" moment on Home, and a filled sparkle is what separates it
 *  from the eighteen line-art glyphs around it, the same way Linear and
 *  Notion each reserve a solid glyph for their own smart surfaces. */
export function IconSmartSuggestions(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <path
        d="M11.25 3.2c.42 3.85 2.3 6.35 6.25 6.75-3.95.42-5.83 2.9-6.25 6.75-.42-3.85-2.3-6.33-6.25-6.75 3.95-.4 5.83-2.9 6.25-6.75Z"
        fill="currentColor"
        stroke="none"
      />
      <path
        d="M17.9 14.9c.2 1.66.98 2.72 2.6 2.9-1.62.18-2.4 1.24-2.6 2.9-.2-1.66-.98-2.72-2.6-2.9 1.62-.18 2.4-1.24 2.6-2.9Z"
        fill="currentColor"
        stroke="none"
      />
    </Glyph>
  )
}

/** Productivity Widgets — unevenly sized tiles, on purpose: against the even
 *  Overview grid, the irregularity is what reads as "movable widgets" rather
 *  than "fixed dashboard". */
export function IconProductivityWidgets(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="3.5" y="4" width="9.25" height="7" rx="2.25" />
      <rect x="15.25" y="4" width="5.25" height="11" rx="2.25" />
      <rect x="3.5" y="13.5" width="9.25" height="6.5" rx="2.25" />
    </Glyph>
  )
}

// ── File types ───────────────────────────────────────────────────────────────
// All six share Document's portrait plate, and differ only by the *motif*
// inside it. That is the whole trick: one silhouette means they read as a
// family at 16px, and the motif tells them apart at 24px+.
//
// Motifs are content-derived rather than letterforms wherever a letter would
// have been a borrowed brand cue — a raw-text file gets even rules, Markdown
// gets a heading hash, CSV gets tabular dashes. No file-type badge, no folded
// corner, nothing traceable to an Office or Drive icon.

/** Text file — four *even*, full-width rules. The evenness is the signal:
 *  Document's rules are ragged (prose), plain text is unformatted. */
export function IconTextFile(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="5.5" y="3.5" width="13" height="17" rx="3.25" />
      <path d="M8.75 8h6.5M8.75 11h6.5M8.75 14h6.5M8.75 17h6.5" />
    </Glyph>
  )
}

/** Markdown — a heading hash over a rule. Markdown's defining feature is that
 *  structure is written inline, and `#` is the mark everyone recognises. */
export function IconMarkdown(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="5.5" y="3.5" width="13" height="17" rx="3.25" />
      <path d="M9.4 8.1v3.8M12.1 8.1v3.8M8.4 9.35h4.7M8.4 10.65h4.7" />
      <path d="M8.75 15.25h6.5M8.75 17.75h4" />
    </Glyph>
  )
}

/** CSV — two columns of short dashes. Lighter than Spreadsheet's full cross,
 *  because a CSV is rows of values, not a grid you edit in place. */
export function IconCsv(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="5.5" y="3.5" width="13" height="17" rx="3.25" />
      <path d="M8.75 8.5h2.25M13 8.5h2.25M8.75 12h2.25M13 12h2.25M8.75 15.5h2.25M13 15.5h2.25" />
    </Glyph>
  )
}

/** PDF — a plate with a solid band across the lower third: a fixed, printed
 *  page with a footer. Deliberately not the Adobe "A", which is a trademark. */
export function IconPdf(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="5.5" y="3.5" width="13" height="17" rx="3.25" />
      <path d="M8.75 8h6.5M8.75 11h4" />
      <rect x="8.75" y="14.25" width="6.5" height="3.25" rx="1.25" fill="currentColor" stroke="none" />
    </Glyph>
  )
}

/** Image — horizon and sun inside the plate. The most universal "picture"
 *  motif there is, and owned by nobody. */
export function IconImage(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="5.5" y="3.5" width="13" height="17" rx="3.25" />
      <circle cx="10" cy="9" r="1.35" />
      <path d="M6.4 17.4 10.2 13.6a1.5 1.5 0 0 1 2.1 0l5.3 5.3" />
    </Glyph>
  )
}

/** Code file — angle brackets with a slash. The one place a literal glyph
 *  beats a motif: `</>` is genuinely universal and brand-free. */
export function IconCode(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="5.5" y="3.5" width="13" height="17" rx="3.25" />
      <path d="M10.4 9.9 8.5 12l1.9 2.1M13.6 9.9 15.5 12l-1.9 2.1" />
      <path d="M12.6 8.6l-1.2 6.8" />
    </Glyph>
  )
}

/** Document keys — a portrait plate with its own keyhole, echoing IconDocument
 *  so the pair reads as "this document" and "this document, keyed". The
 *  keyhole is a circle plus a short stem rather than a padlock: a padlock says
 *  "locked", which every product says, while a key that belongs to one plate
 *  is the actual claim — every document carries a key of its own. */
export function IconDocumentKey(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <rect x="5.5" y="3.5" width="13" height="17" rx="3.25" />
      <circle cx="12" cy="10.4" r="2.15" />
      <path d="M12 12.55v4.05M13.4 14.6h-1.4" />
    </Glyph>
  )
}

/** Sharing identity — two key-bows facing each other across a gap. Not a
 *  handshake and not two person silhouettes: the mark is about two KEYS that
 *  agree, which is literally what a key-agreement identity does, and it stays
 *  legible at 16px where any figurative mark turns to mush. */
export function IconIdentityKey(props: React.SVGProps<SVGSVGElement>) {
  return (
    <Glyph {...props}>
      <circle cx="6.6" cy="12" r="3.1" />
      <circle cx="17.4" cy="12" r="3.1" />
      <path d="M9.7 12h4.6" />
      <path d="M11.2 12v2.1M12.8 12v2.1" />
    </Glyph>
  )
}
