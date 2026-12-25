/**
 * `transcodely import urls <file.csv> --max-spend <eur> [--start]`
 * `transcodely import start <import_id> --max-spend <eur>`
 *
 * Reads a CSV of source URLs, creates a bulk import (ImportService.Create,
 * then AddItems for every further 1,000 rows), prints the quote the API
 * returns, and with `--start` starts it under the same spend cap. Without
 * `--start` the import stays a draft: nothing is fetched, encoded or charged.
 *
 * `import start` starts that draft. Running `import urls --start` on the same
 * file instead would create a second import, whose rows are skipped when the
 * draft already holds their `external_id`.
 *
 * The file is either one URL per line, or a CSV whose first row names its
 * columns: `url` (required) plus any of `external_id`, `title`,
 * `description`, `visibility` and `duration_seconds`. A column the CLI does not
 * know is refused rather than dropped, so a typo cannot silently lose data.
 */

import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import type { Import, ImportSourceType } from "@transcodely/sdk";

import { openSession, type Ctx, type Session } from "../context.js";
import { EXIT_OK, UsageError } from "../errors.js";
import { META_OPTIONS, meta } from "../meta.js";
import { fields, printer, wire } from "../output.js";
import { COMMAND } from "../version.js";

const OPTIONS = {
  "max-spend": { type: "string" },
  start: { type: "boolean" },
  json: { type: "boolean" },
  app: { type: "string" },
  "api-key": { type: "string" },
  "base-url": { type: "string" },
  ...META_OPTIONS,
} as const;

/** Items per Create / AddItems call, and per import (import.proto). */
const BATCH = 1000;
const MAX_ITEMS = 10_000;
/** CreateImportRequest.max_spend_eur's upper bound. */
const MAX_SPEND_EUR = 99_999_999;

/**
 * `ImportSourceType.URLS`, inlined. The standalone `transcodely` package
 * depends on a published @transcodely/sdk by semver range, and an ES module
 * that imports a named export the installed SDK lacks fails to load at all —
 * every command, not just this one. Importing only types from the SDK here
 * keeps the rest of the CLI working on an SDK that predates imports; the
 * tests pin this value to the enum.
 */
export const SOURCE_TYPE_URLS = 1 as ImportSourceType;

const COLUMNS = new Set(["url", "external_id", "title", "description", "visibility", "duration_seconds"]);

export interface ImportRow {
  url: string;
  externalId?: string;
  title?: string;
  description?: string;
  visibility?: string;
  durationSeconds?: number;
}

export async function importCommand(ctx: Ctx, argv: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (err) {
    throw new UsageError(err instanceof Error ? err.message : String(err));
  }
  const flags = parsed.values;
  const asked = meta(ctx, flags);
  if (asked !== undefined) return asked;

  const [sub, target, ...extra] = parsed.positionals;
  if (sub === "urls") return await importUrls(ctx, flags, target, extra);
  if (sub === "start") return await importStart(ctx, flags, target, extra);
  throw new UsageError(
    sub
      ? `unknown import subcommand "${sub}" — try urls or start`
      : "import needs a subcommand: urls <file.csv> or start <import_id>",
  );
}

interface Flags {
  "max-spend"?: string | undefined;
  start?: boolean | undefined;
  json?: boolean | undefined;
  app?: string | undefined;
  "api-key"?: string | undefined;
  "base-url"?: string | undefined;
}

async function openImports(ctx: Ctx, flags: Flags): Promise<Session> {
  const session = await openSession(ctx, {
    ...(flags["api-key"] !== undefined ? { apiKey: flags["api-key"] } : {}),
    ...(flags.app !== undefined ? { app: flags.app } : {}),
    ...(flags["base-url"] !== undefined ? { baseUrl: flags["base-url"] } : {}),
  });
  // Typed as always present, but undefined on an installed SDK that predates
  // imports (see SOURCE_TYPE_URLS).
  if ((session.client as { imports?: unknown }).imports === undefined) {
    throw new Error(
      "this @transcodely/sdk has no imports API; reinstall the CLI to pick up a newer SDK",
    );
  }
  return session;
}

/** The command that starts an existing draft, as the user would type it. */
function startCommand(id: string, maxSpendEur: number): string {
  return `${COMMAND} import start ${id} --max-spend ${String(maxSpendEur)}`;
}

async function importStart(
  ctx: Ctx,
  flags: Flags,
  id: string | undefined,
  extra: string[],
): Promise<number> {
  if (!id) throw new UsageError("import start needs an import id (imp_…)");
  if (!id.startsWith("imp_")) {
    throw new UsageError(`import start wants an import id starting with "imp_", got "${id}"`);
  }
  if (extra.length > 0) throw new UsageError("one import at a time");
  const maxSpendEur = spendCap(flags["max-spend"], "import start");

  const out = printer(ctx, flags.json ?? false);
  const session = await openImports(ctx, flags);
  const imp = await session.client.imports.start({
    ...(session.appId !== undefined ? { appId: session.appId } : {}),
    id,
    maxSpendEur,
  });
  out.line(describeImport(imp));
  out.line(`Started: ${imp.id} is ${statusName(imp)}.`);
  out.result({ import: wire(imp) });
  return EXIT_OK;
}

async function importUrls(
  ctx: Ctx,
  flags: Flags,
  file: string | undefined,
  extra: string[],
): Promise<number> {
  if (!file) throw new UsageError("import urls needs a CSV file of source URLs");
  if (extra.length > 0) throw new UsageError("one CSV file at a time");
  const maxSpendEur = spendCap(flags["max-spend"], "import urls");

  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    throw new UsageError(`cannot read ${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
  const rows = parseImportCsv(text);
  if (rows.length === 0) throw new UsageError(`${file} has no URLs in it`);
  if (rows.length > MAX_ITEMS) {
    throw new UsageError(`${file} has ${String(rows.length)} URLs; an import takes at most ${String(MAX_ITEMS)}`);
  }

  const out = printer(ctx, flags.json ?? false);
  const session = await openImports(ctx, flags);
  const appId = session.appId !== undefined ? { appId: session.appId } : {};

  let imp = await session.client.imports.create({
    ...appId,
    source: { type: SOURCE_TYPE_URLS },
    items: rows.slice(0, BATCH),
    maxSpendEur,
  });
  out.note(`created draft import ${imp.id}`);
  for (let i = BATCH; i < rows.length; i += BATCH) {
    out.note(`adding items ${String(i + 1)}-${String(Math.min(i + BATCH, rows.length))}`);
    try {
      imp = await session.client.imports.addItems({ ...appId, id: imp.id, items: rows.slice(i, i + BATCH) });
    } catch (err) {
      // Written in --json mode too: the error document names only the refusal,
      // and without the id the draft is invisible and a rerun makes a second one.
      ctx.stderr(
        `transcodely: adding items ${String(i + 1)}-${String(Math.min(i + BATCH, rows.length))} failed; ` +
          `draft import ${imp.id} holds the first ${String(i)} of ${String(rows.length)} items and nothing ` +
          "was started. Running the command again creates a new import, which skips any row whose external_id " +
          `this draft holds. Start the draft with: ${startCommand(imp.id, maxSpendEur)}\n`,
      );
      throw err;
    }
  }

  out.line(describeImport(imp));
  // Rows an earlier item already holds. Undefined counts read as "none known".
  const skipped = imp.counts?.skipped ?? 0;
  const nothingPending = skipped > 0 && imp.counts?.pending === 0;
  const heldElsewhere =
    "an earlier import already holds every row's external_id, so this one has nothing to import. " +
    `If that import is a draft, start it with: ${startCommand("<import_id>", maxSpendEur)}`;
  if (flags.start) {
    try {
      imp = await session.client.imports.start({ ...appId, id: imp.id, maxSpendEur });
    } catch (err) {
      // In --json mode too, for the same reason as above.
      ctx.stderr(
        nothingPending
          ? `transcodely: ${heldElsewhere}\n`
          : `transcodely: starting ${imp.id} failed. It is saved, so do not create it again; ` +
              `retry with: ${startCommand(imp.id, maxSpendEur)}\n`,
      );
      throw err;
    }
    out.line(`Started: ${imp.id} is ${statusName(imp)}.`);
  } else if (nothingPending) {
    out.line(`Draft only: ${heldElsewhere}`);
  } else {
    out.line(
      `Draft only: nothing is fetched or encoded until it is started. Start it with: ${startCommand(imp.id, maxSpendEur)}`,
    );
  }
  out.result({ import: wire(imp) });
  return EXIT_OK;
}

function spendCap(raw: string | undefined, command: string): number {
  if (raw === undefined) {
    throw new UsageError(`${command} needs --max-spend <eur>: the most the import may spend`);
  }
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n) || n <= 0 || n > MAX_SPEND_EUR) {
    throw new UsageError(`--max-spend must be an amount in EUR above 0, got "${raw}"`);
  }
  return n;
}

function describeImport(imp: Import): string {
  const q = imp.quote;
  const skipped = imp.counts?.skipped ?? 0;
  const eur = (n: number | undefined) => (n === undefined ? undefined : `EUR ${n.toFixed(2)}`);
  return [
    `Import ${imp.id} (${statusName(imp)})`,
    fields([
      ["items", q ? String(q.itemCount) : undefined],
      ["skipped", skipped > 0 ? `${String(skipped)} already held by an earlier item` : undefined],
      ["known minutes", q ? (q.knownDurationSeconds / 60).toFixed(1) : undefined],
      ["unknown length", q && q.unknownDurationItems > 0 ? `${String(q.unknownDurationItems)} items, not in the estimate` : undefined],
      ["est. encode", eur(q?.estimatedEncodeEur)],
      ["est. storage", q ? `${eur(q.estimatedStorageEurPerMonth) ?? ""} / month` : undefined],
      ["spend cap", eur(imp.maxSpendEur)],
    ]),
  ].join("\n");
}

/** The status as the API spells it ("draft", "running"), via the wire codec. */
function statusName(imp: Import): string {
  return (wire(imp) as { status?: string }).status ?? "unknown";
}

/**
 * The rows of an import CSV. One URL per line when the first row is a URL,
 * otherwise the first row is a header naming the columns (see the file
 * comment). Fields follow RFC 4180: double-quoted fields may hold commas,
 * line breaks and `""` for a quote. Blank lines are skipped.
 */
export function parseImportCsv(text: string): ImportRow[] {
  const records = csvRecords(text.replace(/^\uFEFF/, "")).filter((r) => r.some((f) => f.trim() !== ""));
  if (records.length === 0) return [];

  const first = records[0]!;
  const headerless = /^https?:\/\//i.test(first[0]?.trim() ?? "");
  const header = headerless ? ["url"] : first.map((h) => h.trim().toLowerCase());
  if (!headerless) {
    const duplicate = header.find((h, i) => header.indexOf(h) !== i);
    if (duplicate !== undefined) throw new UsageError(`the CSV header names "${duplicate}" twice`);
    const unknown = header.filter((h) => !COLUMNS.has(h));
    if (unknown.length > 0) {
      throw new UsageError(
        `unknown CSV column "${unknown[0]!}" — the columns are ${[...COLUMNS].join(", ")}`,
      );
    }
    if (!header.includes("url")) throw new UsageError('the CSV header needs a "url" column');
  }

  const body = headerless ? records : records.slice(1);
  return body.map((record, i) => {
    const line = i + (headerless ? 1 : 2);
    if (record.length > header.length) {
      throw new UsageError(
        `row ${String(line)} has ${String(record.length)} fields but the header names ${String(header.length)}`,
      );
    }
    const cell = (name: string): string | undefined => {
      const at = header.indexOf(name);
      const value = at < 0 ? undefined : record[at]?.trim();
      return value === "" ? undefined : value;
    };
    const url = cell("url");
    if (!url) throw new UsageError(`row ${String(line)} has no url`);
    const row: ImportRow = { url };
    const externalId = cell("external_id");
    if (externalId !== undefined) row.externalId = externalId;
    const title = cell("title");
    if (title !== undefined) row.title = title;
    const description = cell("description");
    if (description !== undefined) row.description = description;
    const visibility = cell("visibility");
    if (visibility !== undefined) row.visibility = visibility;
    const duration = cell("duration_seconds");
    if (duration !== undefined) {
      const n = Number(duration);
      if (!Number.isFinite(n) || n <= 0) {
        throw new UsageError(`row ${String(line)}: duration_seconds must be a number above 0, got "${duration}"`);
      }
      row.durationSeconds = n;
    }
    return row;
  });
}

function csvRecords(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  // Just closed a quoted field: only a separator or the end may follow.
  let closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (closed && c !== "," && c !== "\n" && c !== "\r") {
      throw new UsageError(
        `row ${String(records.length + 1)}: text after a closing quote — quote the whole field`,
      );
    }
    closed = false;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        closed = true;
      } else {
        field += c;
      }
    } else if (c === '"' && field === "") {
      quoted = true;
    } else if (c === ",") {
      record.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (quoted) throw new UsageError("the CSV ends inside a quoted field");
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return records;
}
