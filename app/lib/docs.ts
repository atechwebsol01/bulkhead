import fs from "node:fs";
import path from "node:path";

/**
 * Reads the protocol docs that live next to the app (`../docs/*.md`).
 *
 * The app directory owns the frontend only; the docs are authored by the
 * protocol engineer. This loader tolerates the directory being absent or empty
 * so `next build` never fails because docs have not landed yet.
 */

export type DocMeta = {
  slug: string;
  title: string;
  order: number;
  fileName: string;
};

export type Doc = DocMeta & { content: string };

function docsDirectory(): string {
  return path.resolve(process.cwd(), "..", "docs");
}

function parseFrontMatter(raw: string): { data: Record<string, string>; content: string } {
  if (!raw.startsWith("---")) return { data: {}, content: raw };
  const end = raw.indexOf("\n---", 3);
  if (end === -1) return { data: {}, content: raw };
  const block = raw.slice(3, end);
  const content = raw.slice(end + 4).replace(/^\r?\n/, "");
  const data: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const match = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line.trim());
    if (match) data[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return { data, content };
}

function deriveTitle(fileName: string, content: string, frontMatterTitle?: string): string {
  if (frontMatterTitle && frontMatterTitle.trim() !== "") return frontMatterTitle.trim();
  const heading = /^#\s+(.+)$/m.exec(content);
  if (heading) return heading[1].trim();
  return fileName.replace(/\.md$/, "").replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function listDocs(): DocMeta[] {
  const dir = docsDirectory();
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return [];
  }

  const metas: DocMeta[] = [];
  for (const entry of entries) {
    if (!entry.toLowerCase().endsWith(".md")) continue;
    try {
      const raw = fs.readFileSync(path.join(dir, entry), "utf8");
      const { data, content } = parseFrontMatter(raw);
      const orderValue = Number.parseInt(data.order ?? "", 10);
      metas.push({
        slug: entry.replace(/\.md$/i, "").toLowerCase(),
        title: deriveTitle(entry, content, data.title),
        order: Number.isFinite(orderValue) ? orderValue : Number.MAX_SAFE_INTEGER,
        fileName: entry,
      });
    } catch {
      // Skip unreadable files rather than failing the build.
    }
  }

  return metas.sort((a, b) => (a.order === b.order ? a.title.localeCompare(b.title) : a.order - b.order));
}

export function getDocs(): Doc[] {
  const dir = docsDirectory();
  const docs: Doc[] = [];
  for (const meta of listDocs()) {
    try {
      const raw = fs.readFileSync(path.join(dir, meta.fileName), "utf8");
      docs.push({ ...meta, content: parseFrontMatter(raw).content });
    } catch {
      // Ignore.
    }
  }
  return docs;
}
