// services/ai/xwork/docx.ts — Markdown to a real Word document.
//
// XWork writes documents as Markdown; this turns that into a .docx built and
// later encrypted in the browser (the model never produces file bytes). Unlike
// the Workspace export (which starts from Workspace document HTML, where
// tables do not exist), it keeps everything a report needs: headings, bold,
// italic, strikethrough, code, links, nested bulleted and numbered lists,
// quotes, code blocks, horizontal rules and TABLES, with a repeating header row.
//
// No DOM: the Markdown parser is pure, so this runs (and is tested) in Node.
// Element order inside every *Pr element follows the OOXML schema sequence;
// Word and ONLYOFFICE reject a package whose order is wrong.

import { writeZip, xmlEscape } from '../../../utils/workspace/docx'
import { parseMarkdown, safeHref, type Align, type Block, type Inline } from '../markdown'

const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
/** A4 with 2 cm margins: the width a table may use, in twentieths of a point. */
const TEXT_WIDTH = 11906 - 2 * 1134

interface RunStyle { b?: boolean; i?: boolean; strike?: boolean; code?: boolean; link?: boolean }

function runXml(text: string, s: RunStyle): string {
  // CT_RPr order: rStyle, rFonts, b, i, strike, color, sz, u.
  const pr: string[] = []
  if (s.link) pr.push('<w:rStyle w:val="Hyperlink"/>')
  if (s.code) pr.push('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>')
  if (s.b) pr.push('<w:b/>')
  if (s.i) pr.push('<w:i/>')
  if (s.strike) pr.push('<w:strike/>')
  if (s.code) pr.push('<w:sz w:val="20"/>')
  const props = pr.length ? `<w:rPr>${pr.join('')}</w:rPr>` : ''
  // Tabs and line breaks inside a run become their own elements.
  return text.split('\n').map((line, n) => {
    const pieces = line.split('\t').map((p, k) => `${k ? '<w:tab/>' : ''}${p ? `<w:t xml:space="preserve">${xmlEscape(p)}</w:t>` : ''}`).join('')
    return `<w:r>${props}${n ? '<w:br/>' : ''}${pieces}</w:r>`
  }).join('')
}

class Writer {
  private links: string[] = []
  private nums: { abstract: number; start: number }[] = []

  /** A hyperlink relationship; ids start after styles (rId1) and numbering (rId2). */
  link(href: string): string {
    this.links.push(href)
    return `rId${this.links.length + 2}`
  }

  /** A list instance. Each numbered list gets its own, so its numbers start again. */
  list(ordered: boolean, start: number): number {
    this.nums.push({ abstract: ordered ? 1 : 0, start: Math.max(1, Math.min(start || 1, 32767)) })
    return this.nums.length
  }

  inline(nodes: Inline[], s: RunStyle = {}): string {
    return nodes.map((n) => {
      switch (n.t) {
        case 'text': return runXml(n.v, s)
        case 'code': return runXml(n.v, { ...s, code: true })
        case 'br': return '<w:r><w:br/></w:r>'
        case 'strong': return this.inline(n.c, { ...s, b: true })
        case 'em': return this.inline(n.c, { ...s, i: true })
        case 'del': return this.inline(n.c, { ...s, strike: true })
        case 'link': {
          const href = safeHref(n.href)
          if (!href) return this.inline(n.c, s)
          return `<w:hyperlink r:id="${this.link(href)}" w:history="1">${this.inline(n.c, { ...s, link: true })}</w:hyperlink>`
        }
        default: return ''
      }
    }).join('')
  }

  paragraph(content: string, o: { style?: string; num?: { id: number; level: number }; indent?: number; jc?: string; border?: boolean } = {}): string {
    // CT_PPr order: pStyle, keepNext, numPr, pBdr, spacing, ind, jc.
    const pr: string[] = []
    if (o.style) pr.push(`<w:pStyle w:val="${o.style}"/>`)
    if (o.num) pr.push(`<w:numPr><w:ilvl w:val="${o.num.level}"/><w:numId w:val="${o.num.id}"/></w:numPr>`)
    if (o.border) pr.push('<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C9CED6"/></w:pBdr>')
    if (o.indent) pr.push(`<w:ind w:left="${o.indent}"/>`)
    if (o.jc) pr.push(`<w:jc w:val="${o.jc}"/>`)
    return `<w:p>${pr.length ? `<w:pPr>${pr.join('')}</w:pPr>` : ''}${content}</w:p>`
  }

  blocks(blocks: Block[], depth = 0, indent = 0): string {
    return blocks.map((b) => this.block(b, depth, indent)).join('')
  }

  block(b: Block, depth: number, indent: number): string {
    switch (b.t) {
      case 'heading':
        return this.paragraph(this.inline(b.c), { style: `Heading${Math.min(Math.max(b.level, 1), 4)}` })
      case 'paragraph':
        return this.paragraph(this.inline(b.c), indent ? { indent } : {})
      case 'code':
        return this.paragraph(runXml(b.v.replace(/\n$/, ''), { code: true }), { style: 'AvikeepCode', ...(indent ? { indent } : {}) })
      case 'hr':
        return this.paragraph('', { border: true })
      case 'quote':
        return b.blocks.map((q) => (q.t === 'paragraph'
          ? this.paragraph(this.inline(q.c), { style: 'Quote', indent: indent + 567 })
          : this.block(q, depth, indent + 567))).join('')
      case 'list': {
        const id = this.list(b.ordered, b.start)
        const level = Math.min(depth, 8)
        return b.items.map((item) => {
          const mark = item.checked === undefined ? '' : item.checked ? '☑ ' : '☐ '
          let first = true
          return item.blocks.map((inner) => {
            if (inner.t === 'list') return this.block(inner, depth + 1, indent)
            if (first && inner.t === 'paragraph') {
              first = false
              return this.paragraph(`${mark ? runXml(mark, {}) : ''}${this.inline(inner.c)}`, { style: 'ListParagraph', num: { id, level } })
            }
            first = false
            return this.block(inner, depth + 1, 720 * (level + 1))
          }).join('') || this.paragraph(mark ? runXml(mark, {}) : '', { style: 'ListParagraph', num: { id, level } })
        }).join('')
      }
      case 'table':
        return this.table(b.head, b.rows, b.align)
      default:
        return ''
    }
  }

  table(head: Inline[][], rows: Inline[][][], align: Align[]): string {
    const cols = Math.max(1, head.length, ...rows.map((r) => r.length))
    const width = Math.floor(TEXT_WIDTH / cols)
    const jc = (i: number) => (align[i] === 'center' ? 'center' : align[i] === 'right' ? 'right' : undefined)
    const cell = (content: Inline[] | undefined, i: number, header: boolean) =>
      // CT_TcPr order: tcW, shd, vAlign.
      `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${header ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF0F3"/>' : ''}</w:tcPr>`
      + `${this.paragraph(this.inline(content ?? [], header ? { b: true } : {}), { style: 'TableText', jc: jc(i) })}</w:tc>`
    const row = (r: Inline[][], header: boolean) =>
      `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${Array.from({ length: cols }, (_, i) => cell(r[i], i, header)).join('')}</w:tr>`
    const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="C9CED6"/>`
    // CT_TblPr order: tblStyle, tblW, tblBorders, tblLayout, tblCellMar, tblLook.
    return `<w:tbl><w:tblPr><w:tblW w:w="${width * cols}" w:type="dxa"/>`
      + `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders>`
      + '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="57" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="57" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar>'
      + '<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>'
      + `<w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(cols)}</w:tblGrid>`
      + `${row(head, true)}${rows.map((r) => row(r, false)).join('')}</w:tbl>`
      // Word wants a paragraph between a table and whatever follows it.
      + '<w:p/>'
  }

  numberingXml(): string {
    const levels = (ordered: boolean) => Array.from({ length: 9 }, (_, l) => {
      const fmt = ordered ? ['decimal', 'lowerLetter', 'lowerRoman'][l % 3] : 'bullet'
      const text = ordered ? `%${l + 1}.` : ['•', '◦', '▪'][l % 3]
      return `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/>`
        + `<w:pPr><w:ind w:left="${720 * (l + 1)}" w:hanging="360"/></w:pPr></w:lvl>`
    }).join('')
    const nums = this.nums.map((n, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${n.abstract}"/>`
      + (n.abstract === 1 ? `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${n.start}"/></w:lvlOverride>` : '') + '</w:num>').join('')
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
      + '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
      + `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels(false)}</w:abstractNum>`
      + `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels(true)}</w:abstractNum>`
      + `${nums}</w:numbering>`
  }

  relsXml(): string {
    const links = this.links.map((href, i) => `<Relationship Id="rId${i + 3}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlEscape(href)}" TargetMode="External"/>`).join('')
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
      + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>'
      + `${links}</Relationships>`
  }
}

const heading = (n: number, size: number, before: number, color: string) =>
  `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>`
  + `<w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="100"/><w:outlineLvl w:val="${n - 1}"/></w:pPr>`
  + `<w:rPr><w:b/><w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  + '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
  + '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault>'
  + '<w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
  + heading(1, 40, 360, '1F2430') + heading(2, 32, 300, '1F2430') + heading(3, 26, 240, '374151') + heading(4, 23, 200, '374151')
  + '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="C9CED6"/></w:pBdr></w:pPr><w:rPr><w:i/><w:color w:val="4B5563"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="AvikeepCode"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/><w:spacing w:after="140" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:spacing w:after="60"/><w:contextualSpacing/></w:pPr></w:style>'
  + '<w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table Text"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>'
  + '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:uiPriority w:val="99"/><w:rPr><w:color w:val="1D4ED8"/><w:u w:val="single"/></w:rPr></w:style>'
  + '</w:styles>'

const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
  + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
  + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
  + '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>'
  + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
  + '</Types>'

const ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
  + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
  + '</Relationships>'

function coreXml(title: string): string {
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
    + `<dc:title>${xmlEscape(title)}</dc:title><dc:creator>AVIkeep XWork</dc:creator>`
    + `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>`
    + '</cp:coreProperties>'
}

/** Builds a .docx from Markdown. */
export function markdownToDocx(markdown: string, title = ''): Blob {
  const w = new Writer()
  const body = w.blocks(parseMarkdown(markdown)) || '<w:p/>'
  const document = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + `<w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`
  return writeZip([
    { name: '[Content_Types].xml', text: CONTENT_TYPES },
    { name: '_rels/.rels', text: ROOT_RELS },
    { name: 'docProps/core.xml', text: coreXml(title) },
    { name: 'word/document.xml', text: document },
    { name: 'word/_rels/document.xml.rels', text: w.relsXml() },
    { name: 'word/styles.xml', text: STYLES },
    { name: 'word/numbering.xml', text: w.numberingXml() },
  ], MIME)
}
