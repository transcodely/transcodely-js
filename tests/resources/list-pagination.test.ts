import { describe, expect, it } from "vitest";

import { Transcodely } from "../../src/client.js";
import { APIError } from "../../src/errors.js";
import type { Page } from "../../src/pagination.js";

/**
 * Every paginated list method, driven against a fake transport: the first
 * request carries no cursor, the server's opaque cursor is passed back
 * byte-for-byte, and an empty cursor ends the walk.
 */

interface Recorded {
  path: string;
  body: Record<string, unknown>;
}

/** A cursor full of characters a careless encoder would mangle. */
const CURSOR = "eyJ0IjoiMjAyNi0xMi0wNCJ9/a+b==%2F~ü";

type Style = "pagination" | "page_token";

function fakeServer(listField: string, style: Style, pages: number) {
  const calls: Recorded[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const body = JSON.parse(new TextDecoder().decode(init!.body as Uint8Array)) as Record<string, unknown>;
    calls.push({ path: new URL(url).pathname, body });
    const n = calls.length;
    const next = n < pages ? `${CURSOR}${String(n)}` : "";
    const payload: Record<string, unknown> = { [listField]: [{}] };
    if (style === "pagination") payload.pagination = { next_cursor: next };
    else payload.next_page_token = next;
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "content-type": "application/json", "x-request-id": `req_${String(n)}` },
    });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

interface Case {
  name: string;
  path: string;
  listField: string;
  style: Style;
  call: (c: Transcodely) => Page<unknown>;
}

const cases: Case[] = [
  { name: "apiKeys.list", path: "APIKeyService/List", listField: "api_keys", style: "pagination", call: (c) => c.apiKeys.list() },
  { name: "apps.list", path: "AppService/List", listField: "apps", style: "pagination", call: (c) => c.apps.list() },
  { name: "billing.listInvoices", path: "BillingService/ListInvoices", listField: "invoices", style: "pagination", call: (c) => c.billing.listInvoices() },
  { name: "events.list", path: "WebhookService/ListEvents", listField: "events", style: "pagination", call: (c) => c.events.list({}) },
  { name: "imports.list", path: "ImportService/List", listField: "imports", style: "pagination", call: (c) => c.imports.list() },
  { name: "imports.listItems", path: "ImportService/ListItems", listField: "items", style: "pagination", call: (c) => c.imports.listItems({ importId: "imp_x" }) },
  { name: "ingestRules.list", path: "IngestRuleService/List", listField: "rules", style: "pagination", call: (c) => c.ingestRules.list() },
  { name: "ingestRules.listEvents", path: "IngestRuleService/ListEvents", listField: "events", style: "pagination", call: (c) => c.ingestRules.listEvents() },
  { name: "jobs.list", path: "JobService/List", listField: "jobs", style: "pagination", call: (c) => c.jobs.list() },
  { name: "memberships.list", path: "MembershipService/List", listField: "memberships", style: "pagination", call: (c) => c.memberships.list() },
  { name: "organizations.list", path: "OrganizationService/List", listField: "organizations", style: "pagination", call: (c) => c.organizations.list() },
  { name: "origins.list", path: "OriginService/List", listField: "origins", style: "pagination", call: (c) => c.origins.list() },
  { name: "presets.list", path: "PresetService/List", listField: "presets", style: "pagination", call: (c) => c.presets.list() },
  { name: "users.list", path: "UserService/List", listField: "users", style: "pagination", call: (c) => c.users.list() },
  { name: "webhookEndpoints.list", path: "WebhookService/ListWebhookEndpoints", listField: "endpoints", style: "pagination", call: (c) => c.webhookEndpoints.list() },
  { name: "webhookEndpoints.listDeliveries", path: "WebhookService/ListWebhookDeliveries", listField: "deliveries", style: "pagination", call: (c) => c.webhookEndpoints.listDeliveries({ endpointId: "whe_x" }) },
  { name: "videos.list", path: "VideoService/List", listField: "videos", style: "page_token", call: (c) => c.videos.list() },
  { name: "videos.listViewerProgress", path: "VideoService/ListViewerProgress", listField: "progress", style: "page_token", call: (c) => c.videos.listViewerProgress({ viewerId: "v1" }) },
];

function cursorSent(body: Record<string, unknown>, style: Style): unknown {
  if (style === "page_token") return body.page_token;
  return (body.pagination as Record<string, unknown> | undefined)?.cursor;
}

async function drain(page: Page<unknown>): Promise<number> {
  let n = 0;
  for await (const _ of page.autoPage()) {
    n++;
    if (n > 50) throw new Error("autoPage did not stop");
  }
  return n;
}

describe("every paginated list", () => {
  it.each(cases)("$name passes the opaque cursor back unchanged and stops on an empty one", async (tc) => {
    const { calls, fetchImpl } = fakeServer(tc.listField, tc.style, 3);
    const client = new Transcodely({ apiKey: "ak_test", baseUrl: "https://api.example", fetchImpl, maxRetries: 0 });

    expect(await drain(tc.call(client))).toBe(3);

    expect(calls.map((c) => c.path)).toEqual(Array(3).fill(`/transcodely.v1.${tc.path}`));
    expect(cursorSent(calls[0]!.body, tc.style)).toBeUndefined();
    expect(cursorSent(calls[1]!.body, tc.style)).toBe(`${CURSOR}1`);
    expect(cursorSent(calls[2]!.body, tc.style)).toBe(`${CURSOR}2`);
  });

  it.each(cases)("$name makes exactly one request when the first page has no cursor", async (tc) => {
    const { calls, fetchImpl } = fakeServer(tc.listField, tc.style, 1);
    const client = new Transcodely({ apiKey: "ak_test", baseUrl: "https://api.example", fetchImpl, maxRetries: 0 });
    expect(await drain(tc.call(client))).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it("playbackSigningKeys.list is a single page and never follows a cursor", async () => {
    const { calls, fetchImpl } = fakeServer("keys", "pagination", 5);
    const client = new Transcodely({ apiKey: "ak_test", baseUrl: "https://api.example", fetchImpl, maxRetries: 0 });
    expect(await drain(client.playbackSigningKeys.list())).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it.each([
    ["the cursor it was just sent", ["same", "same"]],
    ["an earlier cursor (A, B, A)", ["A", "B", "A"]],
  ])("throws pagination_cursor_repeated instead of looping when the server repeats %s", async (_label, cursors) => {
    let n = 0;
    const fetchImpl = (async () => {
      const next = cursors[n++] ?? "";
      return new Response(JSON.stringify({ jobs: [{}], pagination: { next_cursor: next } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const client = new Transcodely({ apiKey: "ak_test", baseUrl: "https://api.example", fetchImpl, maxRetries: 0 });
    const err = await drain(client.jobs.list()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(APIError);
    expect((err as APIError).code).toBe("pagination_cursor_repeated");
    expect(n).toBe(cursors.length);
  });
});

describe("default page size", () => {
  // ListVideosRequest.page_size is a plain int32 validated `gte: 1`, so the
  // proto3 zero the SDK would otherwise send is refused by the API.
  it("videos.list() with no arguments asks for 20 per page on every request", async () => {
    const { calls, fetchImpl } = fakeServer("videos", "page_token", 2);
    const client = new Transcodely({ apiKey: "ak_test", baseUrl: "https://api.example", fetchImpl, maxRetries: 0 });
    await drain(client.videos.list());
    expect(calls.map((c) => c.body.page_size)).toEqual([20, 20]);
  });

  it("videos.list keeps a page size the caller chose", async () => {
    const { calls, fetchImpl } = fakeServer("videos", "page_token", 2);
    const client = new Transcodely({ apiKey: "ak_test", baseUrl: "https://api.example", fetchImpl, maxRetries: 0 });
    await drain(client.videos.list({ pageSize: 7 }));
    expect(calls.map((c) => c.body.page_size)).toEqual([7, 7]);
  });

  it("leaves optional page sizes unset (the API applies its own default)", async () => {
    const { calls, fetchImpl } = fakeServer("progress", "page_token", 1);
    const client = new Transcodely({ apiKey: "ak_test", baseUrl: "https://api.example", fetchImpl, maxRetries: 0 });
    await drain(client.videos.listViewerProgress({ viewerId: "v1" }));
    expect(calls[0]!.body.page_size).toBeUndefined();
  });
});
