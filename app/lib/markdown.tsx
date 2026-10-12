import type { ReactNode } from "react";

/**
 * A deliberately small Markdown renderer. It covers the subset the protocol
 * docs use — headings, paragraphs, lists, fenced code, blockquotes, rules and
 * pipe tables — and emits React elements rather than HTML strings, so nothing
 * from a file can be injected into the DOM as markup.
 */

const INLINE_PATTERN = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(_[^_]+_)|(\[[^\]]+\]\([^)]+\))/g;

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  INLINE_PATTERN.lastIndex = 0;
  while ((match = INLINE_PATTERN.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${match.index}`;

    if (token.startsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="num rounded-[5px] border border-border bg-surface-2 px-1.5 py-0.5 text-[0.86em] text-text"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold text-text">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") || token.startsWith("_")) {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch) {
        nodes.push(
          <a
            key={key}
            href={linkMatch[2]}
            className="font-medium text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

function isTableDivider(line: string): boolean {
  return /^\s*\|?[\s:-]*-[\s|:-]*\|?\s*$/.test(line) && line.includes("-");
}

function splitRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  let key = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";

    if (line.trim() === "") {
      index += 1;
      continue;
    }

    // Fenced code
    if (line.trimStart().startsWith("```")) {
      const language = line.trim().slice(3).trim();
      const body: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? "").trimStart().startsWith("```")) {
        body.push(lines[index] ?? "");
        index += 1;
      }
      index += 1; // closing fence
      blocks.push(
        <pre
          key={key++}
          className="my-4 overflow-x-auto rounded-[var(--radius-control)] border border-border bg-surface-2 p-4"
        >
          <code className="num text-[12.5px] leading-relaxed text-text">{body.join("\n")}</code>
          {language ? (
            <span className="mt-2 block text-[11px] uppercase tracking-[0.08em] text-faint">
              {language}
            </span>
          ) : null}
        </pre>,
      );
      continue;
    }

    // Horizontal rule
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      blocks.push(<hr key={key++} className="my-8 border-border" />);
      index += 1;
      continue;
    }

    // Heading
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]?.length ?? 1;
      const text = heading[2] ?? "";
      const content = renderInline(text, `h${key}`);
      const id = text
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, "")
        .trim()
        .replace(/\s+/g, "-");
      if (level === 1) {
        blocks.push(
          <h2 key={key++} id={id} className="mt-10 scroll-mt-20 text-[24px] font-semibold tracking-[-0.02em] text-text">
            {content}
          </h2>,
        );
      } else if (level === 2) {
        blocks.push(
          <h3 key={key++} id={id} className="mt-8 scroll-mt-20 text-[18px] font-semibold tracking-[-0.01em] text-text">
            {content}
          </h3>,
        );
      } else {
        blocks.push(
          <h4 key={key++} id={id} className="mt-6 scroll-mt-20 text-[14px] font-semibold text-text">
            {content}
          </h4>,
        );
      }
      index += 1;
      continue;
    }

    // Pipe table
    if (line.includes("|") && isTableDivider(lines[index + 1] ?? "")) {
      const header = splitRow(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && (lines[index] ?? "").includes("|") && (lines[index] ?? "").trim() !== "") {
        rows.push(splitRow(lines[index] ?? ""));
        index += 1;
      }
      blocks.push(
        <div key={key++} className="my-5 overflow-x-auto rounded-[var(--radius-control)] border border-border">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="bg-surface-2">
              <tr>
                {header.map((cell, cellIndex) => (
                  <th key={cellIndex} className="border-b border-border px-3 py-2 font-medium text-muted">
                    {renderInline(cell, `th${key}-${cellIndex}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className="px-3 py-2 text-muted">
                      {renderInline(cell, `td${key}-${rowIndex}-${cellIndex}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Blockquote
    if (line.trimStart().startsWith(">")) {
      const body: string[] = [];
      while (index < lines.length && (lines[index] ?? "").trimStart().startsWith(">")) {
        body.push((lines[index] ?? "").replace(/^\s*>\s?/, ""));
        index += 1;
      }
      blocks.push(
        <blockquote
          key={key++}
          className="my-4 border-l-2 border-accent/50 bg-surface-2/50 py-2 pl-4 text-[13px] leading-relaxed text-muted"
        >
          {renderInline(body.join(" "), `bq${key}`)}
        </blockquote>,
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*[-*+]\s+/.test(lines[index] ?? "")) {
        items.push((lines[index] ?? "").replace(/^\s*[-*+]\s+/, ""));
        index += 1;
      }
      blocks.push(
        <ul key={key++} className="my-4 flex flex-col gap-2 pl-1">
          {items.map((item, itemIndex) => (
            <li key={itemIndex} className="flex gap-2.5 text-[14px] leading-relaxed text-muted">
              <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-faint" aria-hidden />
              <span>{renderInline(item, `ul${key}-${itemIndex}`)}</span>
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*\d+\.\s+/.test(lines[index] ?? "")) {
        items.push((lines[index] ?? "").replace(/^\s*\d+\.\s+/, ""));
        index += 1;
      }
      blocks.push(
        <ol key={key++} className="my-4 flex flex-col gap-2 pl-1">
          {items.map((item, itemIndex) => (
            <li key={itemIndex} className="flex gap-2.5 text-[14px] leading-relaxed text-muted">
              <span className="num mt-[1px] shrink-0 text-[12px] text-faint">{itemIndex + 1}.</span>
              <span>{renderInline(item, `ol${key}-${itemIndex}`)}</span>
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph
    const paragraph: string[] = [];
    while (index < lines.length) {
      const current = lines[index] ?? "";
      if (
        current.trim() === "" ||
        current.trimStart().startsWith("```") ||
        current.trimStart().startsWith(">") ||
        /^(#{1,6})\s+/.test(current) ||
        /^\s*[-*+]\s+/.test(current) ||
        /^\s*\d+\.\s+/.test(current) ||
        /^\s*(-{3,}|\*{3,})\s*$/.test(current)
      ) {
        break;
      }
      paragraph.push(current);
      index += 1;
    }
    blocks.push(
      <p key={key++} className="my-3 text-[14px] leading-relaxed text-muted">
        {renderInline(paragraph.join(" "), `p${key}`)}
      </p>,
    );
  }

  return <div>{blocks}</div>;
}
