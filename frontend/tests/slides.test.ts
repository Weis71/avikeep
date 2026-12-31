// The presentation engine: XML reader, colours, geometry, the load-time
// sanitizer (the security boundary for shared decks), the PPTX importer on a
// synthetic deck, v1 → v2 migration, and the export → import round trip.
import test from 'node:test'
import assert from 'node:assert/strict'
import { attr, child, parseXmlText } from '../src/utils/workspace/slides/xml'
import { readThemeColors, resolveColor, toHex } from '../src/utils/workspace/slides/color'
import { customPathsFromXml, pathToDrawingML, presetPaths, textRect } from '../src/utils/workspace/slides/geometry'
import {
  STAGE_W, deriveTitle, plainSlideElements, sanitizeBackground, sanitizeElements, sanitizeMedia,
} from '../src/utils/workspace/slides/model'
import type { Fill, Paragraph, Run, SlideElement, TextBody } from '../src/utils/workspace/slides/model'
import { importPptxParts } from '../src/utils/workspace/slides/importPptx'
import { buildPptxFromDeck } from '../src/utils/workspace/slides/exportPptx'
import { readZipEntries } from '../src/utils/workspace/zip'
import { localProvider } from '../src/utils/workspace/localProvider'
import type { PresentationBody, Slide } from '../src/utils/workspace/localProvider'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const PNG_BYTES = Uint8Array.from(atob(PNG.split(',')[1]), (c) => c.charCodeAt(0))
const enc = new TextEncoder()

// ── XML ──────────────────────────────────────────────────────────────────────

test('xml: elements, prefixed names, entities and CDATA are read', () => {
  const doc = parseXmlText('<?xml version="1.0"?><p:sld xmlns:p="x"><a:t r:id="rId7">A &amp; B &lt;3 &#x263A;<![CDATA[<raw>]]></a:t></p:sld>')
  assert.ok(doc, 'the root element is returned')
  const sld = doc
  assert.equal(sld.local, 'sld')
  const t = child(sld, 't')
  assert.equal(t?.text, 'A & B <3 ☺<raw>')
  assert.equal(attr(t, 'r:id'), 'rId7')
})

test('xml: a DOCTYPE with custom entities is skipped, never expanded (billion laughs, external entities)', () => {
  const lol = '<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY ext SYSTEM "file:///etc/passwd">]><r>&c;&ext;</r>'
  const doc = parseXmlText(lol)
  assert.ok(doc)
  // Left literal: no expansion, no file read.
  assert.equal(doc.text, '&c;&ext;')
})

test('xml: malformed input gives null instead of a half-built tree', () => {
  assert.equal(parseXmlText('<a><b></a>'), null)
  assert.equal(parseXmlText('<a x=1/>'), null)
  assert.equal(parseXmlText('<a>'), null)
})

// ── Colours ──────────────────────────────────────────────────────────────────

const THEME = parseXmlText('<a:theme><a:clrScheme><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme></a:theme>')

test('colours: scheme slots go through the colour map, then modifiers apply in order', () => {
  const theme = readThemeColors(THEME)
  assert.equal(theme.accent1, '4472c4')
  const ctx = { theme, map: { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' } }
  const c = (xml: string) => resolveColor(parseXmlText(xml), ctx)
  assert.equal(toHex(c('<a:schemeClr val="bg2"/>')!), '#e7e6e6')
  assert.equal(toHex(c('<a:schemeClr val="tx1"/>')!), '#000000')
  // accent1 at 75% luminance: PowerPoint's "darker 25%".
  assert.equal(toHex(c('<a:schemeClr val="accent1"><a:lumMod val="75000"/></a:schemeClr>')!), '#2f5597')
  // lumMod + lumOff: "lighter 40%".
  assert.equal(toHex(c('<a:schemeClr val="accent1"><a:lumMod val="60000"/><a:lumOff val="40000"/></a:schemeClr>')!), '#8faadc')
  const a = c('<a:srgbClr val="FF0000"><a:alpha val="35000"/></a:srgbClr>')!
  assert.equal(toHex(a), '#ff0000')
  assert.equal(a.a, 0.35)
  assert.equal(c('<a:srgbClr val="nothex"/>'), null)
})

// ── Geometry ─────────────────────────────────────────────────────────────────

test('geometry: presets draw closed paths, unknown presets fall back to a rectangle', () => {
  const rect = presetPaths('rect', 100, 50)
  assert.equal(rect.length, 1)
  assert.match(rect[0].d, /^M 0 0 L 100 0 L 100 50 L 0 50 Z$/)
  // Corners are arcs; adj is the radius as a share of the short side.
  assert.match(presetPaths('roundRect', 100, 50, { adj: 20000 })[0].d, /^M 10 0 L 90 0 A 10 10 /)
  assert.deepEqual(presetPaths('noSuchShape', 10, 10), presetPaths('rect', 10, 10))
  // An ellipse's text sits in its inscribed rectangle.
  const tr = textRect({ preset: 'ellipse' }, 100, 100)
  assert.ok(tr.x > 14 && tr.x < 15 && tr.w > 70 && tr.w < 71)
})

test('geometry: custGeom → path → DrawingML keeps every point, and arcs become Béziers', () => {
  const xml = parseXmlText('<a:custGeom><a:pathLst><a:path w="100" h="100"><a:moveTo><a:pt x="0" y="50"/></a:moveTo><a:arcTo wR="50" hR="50" stAng="10800000" swAng="10800000"/><a:lnTo><a:pt x="0" y="50"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom>')
  const paths = customPathsFromXml(xml!)
  assert.ok(paths)
  assert.equal(paths[0].w, 100)
  assert.match(paths[0].d, /^M 0 50 C .* C .* L 0 50 Z$/)
  const back = pathToDrawingML(paths[0].d)
  assert.equal((back.match(/<a:cubicBezTo>/g) ?? []).length, 2)
  assert.ok(back.startsWith('<a:moveTo><a:pt x="0" y="50"/></a:moveTo>'))
  // Guide formulas are not evaluated: such a path is refused, not guessed.
  assert.equal(customPathsFromXml(parseXmlText('<a:custGeom><a:pathLst><a:path><a:moveTo><a:pt x="l" y="t"/></a:moveTo></a:path></a:pathLst></a:custGeom>')!), null)
})

// ── The sanitizer: what a shared deck can and cannot carry ──────────────────

test('sanitizer: hostile values are dropped or neutralised, never passed through', () => {
  const media = sanitizeMedia({ m1: PNG, m2: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'bad id': PNG, m3: 'javascript:alert(1)' })
  assert.deepEqual(Object.keys(media), ['m1'])
  const els = sanitizeElements([
    {
      type: 'shape', id: 'ok1', x: 10, y: 10, w: 100, h: 50,
      geom: { paths: [{ w: 10, h: 10, d: 'M0 0 L10 10 url(javascript:alert(1))' }] },
      fill: { kind: 'solid', color: 'red' },
      stroke: { color: '#00ff00', width: 1e9 },
      text: { paragraphs: [{ runs: [
        { text: '<script>alert(1)</script>', link: 'javascript:alert(1)', font: 'Arial"; background:url(x)', color: '#12345g' },
        { text: 'ok', link: 'https://example.org/a', size: 99999 },
      ] }] },
    },
    { type: 'image', id: 'img1', x: 0, y: 0, w: 10, h: 10, src: 'media:m2' },
    { type: 'image', id: 'img2', x: 0, y: 0, w: 10, h: 10, src: 'https://tracker.example/pixel.png' },
    { type: 'image', id: 'img3', x: 0, y: 0, w: 10, h: 10, src: 'media:m1' },
    { type: 'script', x: 0, y: 0, w: 1, h: 1 },
    { type: 'shape', x: 'NaN', y: 0, w: 1, h: 1 },
    { type: 'shape', id: '"><img onerror=alert(1)>', x: 0, y: 0, w: 1, h: 1, fill: { kind: 'image', src: 'data:text/html;base64,PHNjcmlwdD4=' } },
  ], media)
  assert.equal(els.length, 3)
  const shape = els[0]
  assert.equal(shape.type, 'shape')
  if (shape.type !== 'shape') return
  assert.deepEqual(shape.geom, { preset: 'rect' }, 'a path with anything but numbers and M/L/C/Q/Z is refused')
  assert.deepEqual(shape.fill, { kind: 'none' }, 'only #rrggbb colours')
  assert.equal(shape.stroke?.width, 200, 'numbers are bounded')
  const [bad, good] = shape.text!.paragraphs[0].runs
  assert.equal(bad.text, '<script>alert(1)</script>', 'text stays text: there is no markup to inject')
  assert.equal(bad.link, undefined)
  assert.equal(bad.font, undefined)
  assert.equal(bad.color, undefined)
  assert.equal(good.link, 'https://example.org/a')
  assert.equal(good.size, 400)
  assert.equal(els[1].type === 'image' && els[1].src, 'media:m1', 'only pictures from the validated media table')
  assert.ok(/^[A-Za-z0-9_-]+$/.test(els[2].id), 'element ids are re-minted when unsafe')
  assert.deepEqual(els[2].type === 'shape' && els[2].fill, { kind: 'none' })
  assert.equal(sanitizeBackground({ kind: 'image', src: 'media:nope' }, media), undefined)
  assert.equal(sanitizeElements(Array.from({ length: 2000 }, () => ({ type: 'shape', x: 0, y: 0, w: 1, h: 1 }))).length, 600)
})

// ── Migration and storage rules ──────────────────────────────────────────────

test('model: v1 blocks are upgraded to elements; a designed slide emptied by its user stays empty', () => {
  const deck = localProvider.normalizeModel('presentation', {
    schema: 1,
    kind: 'presentation',
    slides: [
      { id: 's1', title: 'Old', body: '', aspect: 16 / 9, blocks: [
        { kind: 'text', frame: { x: 0.1, y: 0.1, w: 0.5, h: 0.2 }, text: 'Hello\nWorld', fontPt: 28, bold: true, color: '#ff0000', align: 'center' },
        { kind: 'image', frame: { x: 0.5, y: 0.5, w: 0.25, h: 0.25 }, src: PNG, alt: 'logo' },
      ] },
      { id: 's2', title: 'Derived title', body: 'Derived text', elements: [] },
      { id: 's3', title: 'Plain', body: 'one\ntwo' },
    ],
  }) as PresentationBody
  const [s1, s2, s3] = deck.slides
  assert.equal(s1.elements?.length, 2)
  const text = s1.elements![0]
  assert.ok(text.type === 'shape' && text.text)
  if (text.type === 'shape') {
    assert.equal(text.x, 128)
    assert.equal(text.text!.paragraphs.length, 2)
    assert.deepEqual(text.text!.paragraphs[0].runs[0], { text: 'Hello', size: 28, bold: true, color: '#ff0000' })
    assert.equal(text.text!.paragraphs[0].align, 'center')
  }
  assert.ok(s1.elements![1].type === 'image')
  assert.equal((s1 as unknown as Record<string, unknown>).blocks, undefined, 'v1 fields are not written back')
  assert.deepEqual(s2.elements, [], 'deleting every element must not resurrect the plain layout')
  assert.equal(s3.elements, undefined, 'a plain slide stays plain until it is edited visually')
})

// ── Import: a synthetic deck exercising the inheritance rules ────────────────

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const RELS = (rows: string) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rows}</Relationships>`
const REL = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`
const TREE = (inner: string) => `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:spTree>`
const XF = (x: number, y: number, cx: number, cy: number) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`

function syntheticDeck(): Map<string, Uint8Array> {
  const parts: Record<string, string | Uint8Array> = {
    'ppt/presentation.xml': `<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="257" r:id="rId3"/><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:defaultTextStyle><a:lvl1pPr><a:defRPr sz="2000"/></a:lvl1pPr></p:defaultTextStyle></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': RELS(REL('rId1', 'slideMaster', 'slideMasters/slideMaster1.xml') + REL('rId2', 'slide', 'slides/slide1.xml') + REL('rId3', 'slide', 'slides/slide2.xml')),
    'ppt/theme/theme1.xml': `<a:theme ${NS}><a:themeElements><a:clrScheme name="t"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme><a:fontScheme name="f"><a:majorFont><a:latin typeface="Cambria"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`,
    'ppt/slideMasters/slideMaster1.xml': `<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg2"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${TREE(
      `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${XF(457200, 274638, 8229600, 1143000)}</p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p/></p:txBody></p:sp>`
      + `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${XF(457200, 1600200, 8229600, 4525963)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>`
      + `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Brand bar"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${XF(0, 6400800, 9144000, 457200)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent1"><a:lumMod val="75000"/></a:schemeClr></a:solidFill></p:spPr></p:sp>`,
    )}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:txStyles>`
      + '<p:titleStyle><a:lvl1pPr><a:defRPr sz="4400"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle>'
      + '<p:bodyStyle><a:lvl1pPr marL="342900" indent="-342900"><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="3200"/></a:lvl1pPr><a:lvl2pPr marL="742950" indent="-285750"><a:buFont typeface="Wingdings"/><a:buChar char="§"/><a:defRPr sz="2800"/></a:lvl2pPr></p:bodyStyle>'
      + '<p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>',
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': RELS(REL('rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml') + REL('rId2', 'theme', '../theme/theme1.xml')),
    // The layout moves the title down and keeps the master's body.
    'ppt/slideLayouts/slideLayout1.xml': `<p:sldLayout ${NS}><p:cSld>${TREE(
      `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${XF(457200, 457200, 8229600, 914400)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>`,
    )}</p:cSld></p:sldLayout>`,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': RELS(REL('rId1', 'slideMaster', '../slideMasters/slideMaster1.xml')),
    'ppt/slides/slide1.xml': `<p:sld ${NS}><p:cSld>${TREE(
      // Title placeholder: no xfrm, no run properties — everything inherited.
      '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Quarterly review</a:t></a:r></a:p></p:txBody></p:sp>'
      + '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Body 2"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Growth</a:t></a:r></a:p><a:p><a:pPr lvl="1"/><a:r><a:rPr lang="en-US"/><a:t>Detail</a:t></a:r></a:p></p:txBody></p:sp>'
      // A group scaled 2× by chExt, holding one rectangle.
      + `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="4" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="1828800" cy="1828800"/><a:chOff x="0" y="0"/><a:chExt cx="914400" cy="914400"/></a:xfrm></p:grpSpPr>`
      + `<p:sp><p:nvSpPr><p:cNvPr id="5" name="Inner"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${XF(457200, 0, 457200, 457200)}<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="00AA00"/></a:solidFill></p:spPr></p:sp></p:grpSp>`
      // A table with a merged header cell.
      + `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="6" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="914400" y="4572000"/><a:ext cx="3657600" cy="740000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="1828800"/><a:gridCol w="1828800"/></a:tblGrid>`
      + '<a:tr h="370000"><a:tc gridSpan="2"><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" b="1"/><a:t>Header</a:t></a:r></a:p></a:txBody><a:tcPr><a:solidFill><a:srgbClr val="DDEEFF"/></a:solidFill></a:tcPr></a:tc><a:tc hMerge="1"><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc></a:tr>'
      + '<a:tr h="370000"><a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>a</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc><a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>b</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc></a:tr>'
      + '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>'
      + `<p:pic><p:nvPicPr><p:cNvPr id="7" name="Logo" descr="Company logo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:srcRect l="10000"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${XF(7315200, 274638, 914400, 914400)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`,
    )}</p:cSld></p:sld>`,
    'ppt/slides/_rels/slide1.xml.rels': RELS(REL('rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml') + REL('rId2', 'image', '../media/image1.png') + REL('rId3', 'notesSlide', '../notesSlides/notesSlide1.xml')),
    'ppt/notesSlides/notesSlide1.xml': `<p:notes ${NS}><p:cSld>${TREE('<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Say hello</a:t></a:r></a:p><a:p><a:r><a:t>Then the numbers</a:t></a:r></a:p></p:txBody></p:sp>')}</p:cSld></p:notes>`,
    // Second in the file list, FIRST in the deck order. Hidden, own gradient,
    // and a free-form path with no size of its own.
    'ppt/slides/slide2.xml': `<p:sld ${NS} show="0"><p:cSld><p:bg><p:bgPr><a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="000000"/></a:gs><a:gs pos="100000"><a:srgbClr val="FFFFFF"/></a:gs></a:gsLst><a:lin ang="5400000"/></a:gradFill><a:effectLst/></p:bgPr></p:bg>${TREE(
      `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Free"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${XF(0, 0, 914400, 914400)}<a:custGeom><a:pathLst><a:path><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="914400" y="914400"/></a:lnTo></a:path></a:pathLst></a:custGeom><a:noFill/><a:ln w="12700"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln></p:spPr></p:sp>`,
    )}</p:cSld></p:sld>`,
    'ppt/slides/_rels/slide2.xml.rels': RELS(REL('rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml')),
    'ppt/media/image1.png': PNG_BYTES,
  }
  return new Map(Object.entries(parts).map(([k, v]) => [k, typeof v === 'string' ? enc.encode(v) : v]))
}

test('import: order, inheritance (master → layout → slide), groups, tables, pictures, notes, hidden', async () => {
  const r = await importPptxParts(syntheticDeck())
  assert.deepEqual(r.dropped, [])
  assert.equal(r.slideWidthEmu, 9144000)
  assert.equal(r.slides.length, 2)
  const k = STAGE_W / 9144000 // px per EMU on a 4:3 deck
  const [first, second] = r.slides

  // Order comes from sldIdLst, not file names.
  assert.equal(first.hidden, true)
  assert.deepEqual(first.background, { kind: 'gradient', angle: 90, stops: [{ at: 0, color: '#000000' }, { at: 1, color: '#ffffff' }] })
  const free = first.elements.find((e) => e.name === 'Free')
  assert.ok(free && free.type === 'shape' && 'paths' in free.geom)
  if (free?.type === 'shape' && 'paths' in free.geom) {
    assert.equal(free.geom.paths[0].w, 914400, 'a path with no size is drawn in the shape’s own extents')
    assert.equal(free.stroke?.color, '#ff0000')
  }

  assert.equal(second.title, 'Quarterly review')
  assert.equal(second.notes, 'Say hello\nThen the numbers')
  assert.equal(second.background?.kind === 'solid' && second.background.color, '#e7e6e6', 'master background, bg2 through the colour map')
  const byName = (n: string) => second.elements.find((e) => e.name === n)

  const bar = byName('Brand bar')
  assert.ok(bar && bar.type === 'shape', 'master artwork is drawn under the slide')
  assert.deepEqual(bar?.type === 'shape' && bar.fill, { kind: 'solid', color: '#2f5597' })

  const title = byName('Title 1')
  assert.ok(title?.type === 'shape')
  if (title?.type === 'shape') {
    assert.equal(title.ph, 'title')
    assert.equal(title.y, Math.round(457200 * k * 100) / 100, 'position from the layout, which overrides the master')
    const run = title.text!.paragraphs[0].runs[0]
    assert.equal(run.size, 44, 'size from the master title style')
    assert.equal(run.font, 'Cambria', '+mj-lt resolves to the theme major font')
    assert.equal(run.color, '#44546a', 'tx2 through the colour map')
    assert.equal(title.text!.anchor, 'middle', 'bodyPr anchor from the master placeholder')
  }

  const body = byName('Body 2')
  assert.ok(body?.type === 'shape')
  if (body?.type === 'shape') {
    const [p1, p2] = body.text!.paragraphs
    assert.equal(p1.runs[0].size, 32)
    assert.deepEqual(p1.bullet, { kind: 'char', char: '•', font: 'Arial' })
    assert.equal(p1.marginLeft, Math.round(342900 * k * 100) / 100)
    assert.equal(p2.level, 1)
    assert.equal(p2.runs[0].size, 28)
    assert.deepEqual(p2.bullet, { kind: 'char', char: '▪' }, 'Wingdings bullets become the Unicode character they draw')
  }

  const inner = byName('Inner')
  assert.ok(inner)
  // child at (457200,0) 457200² inside chOff 0 / chExt 914400 mapped onto 1828800 at 914400 → ×2
  assert.equal(inner?.x, Math.round((914400 + 914400) * k * 100) / 100)
  assert.equal(inner?.w, Math.round(914400 * k * 100) / 100)

  const table = byName('Table')
  assert.ok(table?.type === 'table')
  if (table?.type === 'table') {
    assert.deepEqual(table.rows[0].cells[0].span, [2, 1])
    assert.equal(table.rows[0].cells[1].merged, true)
    assert.deepEqual(table.rows[0].cells[0].fill, { kind: 'solid', color: '#ddeeff' })
    assert.equal(table.rows[1].cells[1].text?.paragraphs[0].runs[0].text, 'b')
  }

  const logo = byName('Logo')
  assert.ok(logo?.type === 'image')
  if (logo?.type === 'image') {
    assert.ok(logo.src.startsWith('media:'))
    assert.equal(r.media[logo.src.slice(6)], PNG, 'picture bytes kept exactly')
    assert.deepEqual(logo.crop, [0.1, 0, 0, 0])
    assert.equal(logo.alt, 'Company logo')
  }
})

// ── Export → import round trip ───────────────────────────────────────────────

const RUN_DEFAULTS = { font: 'Calibri', size: 18, color: '#000000' }
const DEFAULT_INSETS = [9.6, 4.8, 9.6, 4.8]

/** Rounds numbers (EMU are integers) and drops what is equal to the renderer's default. */
function canon(v: unknown): unknown {
  if (typeof v === 'number') return Math.round(v * 100) / 100
  if (Array.isArray(v)) return v.map(canon)
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(v)) if (val !== undefined) out[key] = canon(val)
    return out
  }
  return v
}

const canonRun = (r: Run) => ({ ...RUN_DEFAULTS, ...r })
function canonPara(p: Paragraph) {
  const { level, marginLeft, indent, align, endSize, ...rest } = p
  return {
    ...rest,
    runs: p.runs.map(canonRun),
    ...(level ? { level } : {}),
    ...(marginLeft ? { marginLeft } : {}),
    ...(indent ? { indent } : {}),
    ...(align && align !== 'left' ? { align } : {}),
    ...(p.runs.length ? {} : { endSize: endSize ?? 18 }),
  }
}
function canonBody(b: TextBody | undefined) {
  if (!b) return undefined
  const { insets, anchor, wrap, ...rest } = b
  return { ...rest, paragraphs: b.paragraphs.map(canonPara), insets: insets ?? DEFAULT_INSETS, ...(anchor && anchor !== 'top' ? { anchor } : {}), ...(wrap === false ? { wrap } : {}) }
}
function normPath(d: string, w: number, h: number): string {
  let axis = 0
  return d.replace(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi, (n) => String(Math.round((Number(n) / (axis++ % 2 === 0 ? w : h)) * 1000) / 1000))
}
function canonFill(f: Fill | undefined, media: Record<string, string>): Fill | undefined {
  if (!f) return f
  if (f.kind === 'image') return { ...f, src: f.src.startsWith('media:') ? media[f.src.slice(6)] : f.src }
  if (f.kind === 'gradient') return { ...f, angle: ((f.angle % 360) + 360) % 360 }
  return f
}
function canonElement(e: SlideElement, media: Record<string, string>) {
  const { id: _id, name: _name, ...rest } = e
  const base = {
    ...rest,
    ...(e.rot ? { rot: ((e.rot % 360) + 360) % 360 } : {}),
    ...(e.ph && !['title', 'ctrTitle', 'body', 'subTitle', 'obj'].includes(e.ph) ? { ph: undefined } : {}),
  }
  if (e.type === 'shape') {
    const geom = 'paths' in e.geom ? { paths: e.geom.paths.map((p) => ({ ...p, d: normPath(p.d, p.w, p.h), w: 1, h: 1 })) } : e.geom
    return canon({ ...base, geom, fill: canonFill(e.fill, media), text: canonBody(e.text) })
  }
  if (e.type === 'image') return canon({ ...base, src: e.src.startsWith('media:') ? media[e.src.slice(6)] : e.src })
  return canon({ ...base, rows: e.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, fill: canonFill(c.fill, media), text: canonBody(c.text) })) })) })
}

function richDeck(): PresentationBody {
  const title: Run = { text: 'Résumé & <plan>', font: 'Cambria', size: 40, color: '#112233', bold: true }
  const slide1: Slide = {
    id: 's1', title: 'Résumé & <plan>', body: '', aspect: 16 / 9,
    background: { kind: 'gradient', angle: 45, stops: [{ at: 0, color: '#102030' }, { at: 0.6, color: '#405060', alpha: 0.5 }, { at: 1, color: '#ffffff' }] },
    notes: 'First line\n\nThird line',
    elements: [
      { id: 'a', type: 'shape', ph: 'title', name: 'Title', x: 64, y: 40, w: 1152, h: 120, geom: { preset: 'rect' }, fill: { kind: 'none' }, text: { paragraphs: [{ runs: [title] }], anchor: 'bottom' } },
      {
        id: 'b', type: 'shape', ph: 'body', x: 64, y: 180, w: 700, h: 400, geom: { preset: 'rect' }, fill: { kind: 'none' },
        text: {
          insets: [12, 6, 12, 6], anchor: 'middle', fontScale: 0.9, lineReduction: 0.1,
          paragraphs: [
            { runs: [{ text: 'Bullet with ', font: 'Arial', size: 20, color: '#333333' }, { text: 'a link', font: 'Arial', size: 20, color: '#0563c1', underline: true, link: 'https://example.org/x?a=1&b=2' }], bullet: { kind: 'char', char: '•', color: '#ff0000', sizePct: 120, font: 'Arial' }, marginLeft: 28, indent: -28, spaceBefore: 6, spaceAfter: 3, lineHeight: 1.15 },
            { runs: [{ text: 'Numbered', font: 'Arial', size: 18, italic: true, strike: true }], bullet: { kind: 'number', scheme: 'romanUcPeriod', start: 3 }, level: 1, marginLeft: 60, indent: -30, align: 'center', lineHeightPt: 24 },
            { runs: [{ text: 'H', size: 18 }, { text: '2', size: 18, baseline: -25 }, { text: 'O', size: 18, spacing: 1.5, caps: true, highlight: '#ffff00' }, { text: '\n', size: 18 }, { text: 'after a break', size: 18, color: '#ff0000', alpha: 0.5 }], align: 'justify' },
            { runs: [], endSize: 30 },
            { runs: [{ text: 'right', size: 12 }], align: 'right' },
          ],
        },
      },
      { id: 'c', type: 'shape', name: 'Card', x: 800, y: 200, w: 300, h: 180.5, rot: -30, flipH: true, geom: { preset: 'roundRect', adj: { adj: 12000 } }, fill: { kind: 'gradient', angle: 90, radial: true, stops: [{ at: 0, color: '#ffffff' }, { at: 1, color: '#000000' }] }, stroke: { color: '#123456', width: 2.5, dash: 'dash', head: 'oval', tail: 'triangle', alpha: 0.8 }, shadow: { color: '#000000', alpha: 0.35, blur: 12, dx: 3, dy: 4 } },
      { id: 'd', type: 'shape', name: 'Free', x: 100, y: 600, w: 100, h: 50, geom: { paths: [{ w: 10, h: 5, d: 'M 0 0 L 10 0 C 10 2.5 7.5 5 5 5 Q 0 5 0 0 Z' }, { w: 10, h: 5, d: 'M 0 2.5 L 10 2.5', fill: false }] }, fill: { kind: 'solid', color: '#abcdef', alpha: 0.25 }, stroke: { color: '#000000', width: 1, dash: 'longDash' } },
      { id: 'e', type: 'shape', name: 'Pattern', x: 300, y: 600, w: 100, h: 60, geom: { preset: 'ellipse' }, fill: { kind: 'image', src: 'media:m1', tile: true } },
      { id: 'f', type: 'image', name: 'Photo', x: 900, y: 450, w: 200, h: 150, src: 'media:m1', crop: [0.1, 0.05, 0.2, 0], alpha: 0.6, geom: { preset: 'ellipse' }, stroke: { color: '#ffffff', width: 4 }, shadow: { color: '#000000', alpha: 1, blur: 8, dx: 0, dy: 6 }, alt: 'A "quoted" photo' },
      { id: 'g', type: 'image', name: 'Again', x: 1150, y: 600, w: 50, h: 50, src: 'media:m1' },
      {
        id: 'h', type: 'table', name: 'Grid', x: 64, y: 590, w: 600, h: 120, cols: [200, 200, 200],
        rows: [
          { h: 40, cells: [{ span: [2, 1], fill: { kind: 'solid', color: '#ddeeff' }, text: { paragraphs: [{ runs: [{ text: 'Merged header', size: 14, bold: true }] }], anchor: 'middle', insets: [6, 3, 6, 3] }, borders: { b: { color: '#000000', width: 2 } } }, { merged: true }, { text: { paragraphs: [{ runs: [{ text: 'c', size: 14 }] }] } }] },
          { h: 40, cells: [{ span: [1, 2], text: { paragraphs: [{ runs: [{ text: 'tall', size: 14 }] }] } }, { borders: { l: { color: '#ff0000', width: 1, dash: 'dot' }, r: { color: '#00ff00', width: 1 } } }, {}] },
          { h: 40, cells: [{ merged: true }, { text: { paragraphs: [{ runs: [{ text: 'x', size: 14 }] }] } }, { fill: { kind: 'gradient', angle: 0, stops: [{ at: 0, color: '#000000' }, { at: 1, color: '#ffffff' }] } }] },
        ],
      },
    ],
  }
  const slide2: Slide = { id: 's2', title: 'Plain title', body: 'first point\nsecond point', aspect: 16 / 9, hidden: true }
  return { schema: 1, kind: 'presentation', slides: [slide1, slide2], media: { m1: PNG }, slideWidthEmu: 12192000 }
}

async function roundTrip(deck: PresentationBody) {
  const blob = buildPptxFromDeck(deck)
  const parts = await readZipEntries(await blob.arrayBuffer(), () => true)
  return { parts, result: await importPptxParts(parts) }
}

test('export → import keeps every element, position, style, picture, table span, background, note and hidden flag', async () => {
  const deck = richDeck()
  const { parts, result } = await roundTrip(deck)
  // Every XML part is well formed.
  for (const [name, bytes] of parts) {
    if (name.endsWith('.xml') || name.endsWith('.rels')) assert.ok(parseXmlText(new TextDecoder().decode(bytes)), `${name} parses`)
  }
  assert.equal([...parts.keys()].filter((n) => n.startsWith('ppt/media/')).length, 1, 'a picture used three times is stored once')
  assert.deepEqual(result.dropped, [])
  assert.equal(result.slideWidthEmu, 12192000)
  assert.equal(result.slides.length, 2)
  const [s1, s2] = result.slides

  const want1 = deck.slides[0].elements!.map((e) => canonElement(e, deck.media!))
  const got1 = s1.elements.map((e) => canonElement(e, result.media))
  assert.equal(got1.length, want1.length)
  for (let i = 0; i < want1.length; i++) assert.deepEqual(got1[i], want1[i], `element ${i} (${deck.slides[0].elements![i].type})`)
  assert.equal(s1.elements.find((e) => e.type === 'shape' && e.ph === 'title')?.name, 'Title', 'names survive')
  assert.deepEqual(canon(canonFill(s1.background, result.media)), canon(canonFill(deck.slides[0].background, deck.media!)))
  assert.equal(s1.notes, 'First line\n\nThird line')
  assert.equal(s1.title, 'Résumé & <plan>')
  assert.equal(s1.hidden, undefined)

  // A plain slide is written as its laid-out title + bullets, as placeholders.
  const stageH = STAGE_W / (16 / 9)
  const want2 = plainSlideElements(deck.slides[1], stageH).map((e) => canonElement(e, {}))
  assert.deepEqual(s2.elements.map((e) => canonElement(e, {})), want2)
  assert.equal(s2.title, 'Plain title')
  assert.equal(s2.hidden, true)
})

test('export: a 4:3 deck keeps its size, and a second round trip changes nothing', async () => {
  const deck = richDeck()
  deck.slideWidthEmu = 9144000
  for (const s of deck.slides) s.aspect = 4 / 3
  const once = (await roundTrip(deck)).result
  const presXml = new TextDecoder().decode((await roundTrip(deck)).parts.get('ppt/presentation.xml'))
  assert.match(presXml, /<p:sldSz cx="9144000" cy="6858000"\/>/)
  const deck2: PresentationBody = {
    schema: 1, kind: 'presentation', media: once.media, slideWidthEmu: once.slideWidthEmu,
    slides: once.slides.map((s) => ({ id: s.id, title: s.title, body: s.body, aspect: s.aspect, elements: s.elements, ...(s.background ? { background: s.background } : {}), ...(s.notes ? { notes: s.notes } : {}), ...(s.hidden ? { hidden: true } : {}) })),
  }
  const twice = (await roundTrip(deck2)).result
  assert.deepEqual(
    twice.slides.map((s) => s.elements.map((e) => canonElement(e, twice.media))),
    once.slides.map((s) => s.elements.map((e) => canonElement(e, once.media))),
  )
})

test('export: control characters cannot corrupt the file, and titles are real placeholders', async () => {
  const deck: PresentationBody = {
    schema: 1, kind: 'presentation',
    slides: [{
      id: 's', title: '', body: '', elements: [
        { id: 't', type: 'shape', ph: 'title', x: 0, y: 0, w: 100, h: 50, geom: { preset: 'rect' }, fill: { kind: 'none' }, text: { paragraphs: [{ runs: [{ text: 'A\u0001B\u000cC ]]> </p:sp> &amp;', size: 20 }] }] } },
        { id: 'u', type: 'shape', ph: 'title', x: 0, y: 60, w: 100, h: 50, geom: { preset: 'rect' }, fill: { kind: 'none' }, text: { paragraphs: [{ runs: [{ text: 'second title', size: 20 }] }] } },
      ],
    }],
  }
  const { parts, result } = await roundTrip(deck)
  const slideXml = new TextDecoder().decode(parts.get('ppt/slides/slide1.xml'))
  assert.equal((slideXml.match(/<p:ph type="title"\/>/g) ?? []).length, 1, 'only one title placeholder per slide')
  const texts = result.slides[0].elements.map((e) => (e.type === 'shape' ? e.text?.paragraphs[0].runs[0].text : ''))
  assert.deepEqual(texts, ['ABC ]]> </p:sp> &amp;', 'second title'])
  assert.equal(result.slides[0].title, 'ABC ]]> </p:sp> &amp;')
})

test('derived title: the title placeholder wins; otherwise the largest type in the upper half', () => {
  const shape = (y: number, size: number, text: string, ph?: string): SlideElement => ({ id: text, type: 'shape', x: 0, y, w: 100, h: 40, geom: { preset: 'rect' }, fill: { kind: 'none' }, ...(ph ? { ph } : {}), text: { paragraphs: [{ runs: [{ text, size }] }] } })
  assert.equal(deriveTitle([shape(10, 20, 'small'), shape(30, 40, 'big'), shape(600, 80, 'low')], 720), 'big')
  assert.equal(deriveTitle([shape(30, 40, 'big'), shape(600, 10, 'Real title', 'title')], 720), 'Real title')
})
