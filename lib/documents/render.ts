import "server-only"

import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx"

type ContentBlock = {
  type?: string
  text?: string
  level?: number
}

function textValue(value: unknown): string {
  if (typeof value === "string") return value
  if (value === null || value === undefined) return ""
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return JSON.stringify(value)
}

function blockParagraph(block: ContentBlock): Paragraph {
  const text = textValue(block.text)
  if (block.type === "heading") {
    const level = Math.max(1, Math.min(3, Number(block.level) || 1))
    const heading = level === 1 ? HeadingLevel.HEADING_1 : level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3
    return new Paragraph({ heading, children: [new TextRun(text)] })
  }
  if (block.type === "bullet") {
    return new Paragraph({ bullet: { level: 0 }, children: [new TextRun(text)] })
  }
  if (block.type === "quote") {
    return new Paragraph({ indent: { left: 720 }, children: [new TextRun({ text, italics: true })] })
  }
  return new Paragraph({ children: [new TextRun(text)] })
}

function paragraphsFromContent(content: unknown): Paragraph[] {
  if (typeof content === "string") {
    return content.split(/\r?\n/).map((line) => new Paragraph({ children: [new TextRun(line)] }))
  }
  if (Array.isArray(content)) {
    return content.map((item) =>
      item && typeof item === "object" && !Array.isArray(item)
        ? blockParagraph(item as ContentBlock)
        : new Paragraph({ children: [new TextRun(textValue(item))] }),
    )
  }
  if (content && typeof content === "object") {
    const blocks = (content as { blocks?: unknown }).blocks
    if (Array.isArray(blocks)) return paragraphsFromContent(blocks)
  }
  return [new Paragraph({ children: [new TextRun(textValue(content))] })]
}

export async function renderDocumentContentAsDocx(content: unknown): Promise<Buffer> {
  const paragraphs = paragraphsFromContent(content)
  const document = new Document({ sections: [{ children: paragraphs }] })
  return Packer.toBuffer(document)
}
