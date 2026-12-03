/**
 * Transcodely root client. Resource namespaces (`client.jobs`, `client.videos`,
 * etc.) are lazily instantiated on first access so unused namespaces don't
 * pull in their generated message classes.
 */

import { ApiKeys } from "./resources/api-keys.js";
import { Apps } from "./resources/apps.js";
import { Billing } from "./resources/billing.js";
import { Events } from "./resources/events.js";
import { Health } from "./resources/health.js";
import { Imports } from "./resources/imports.js";
import { IngestRules } from "./resources/ingest-rules.js";
import { Jobs } from "./resources/jobs.js";
import { Memberships } from "./resources/memberships.js";
import { Organizations } from "./resources/organizations.js";
import { Origins } from "./resources/origins.js";
import { PlaybackSigningKeys } from "./resources/playback-signing-keys.js";
import { Presets } from "./resources/presets.js";
import { Uploads } from "./resources/uploads.js";
import { Users } from "./resources/users.js";
import { Videos } from "./resources/videos.js";
import { WebhookEndpoints } from "./resources/webhook-endpoints.js";
import { Transport, type ResponseInfo, type TransportConfig } from "./transport/transport.js";
import { Webhooks } from "./webhooks/index.js";

export interface TranscodelyConfig extends TransportConfig {}

export class Transcodely {
  static readonly API_VERSION: string;
  static readonly SDK_VERSION: string;

  private readonly transport: Transport;
  private _jobs: Jobs | undefined;
  private _videos: Videos | undefined;
  private _uploads: Uploads | undefined;
  private _presets: Presets | undefined;
  private _origins: Origins | undefined;
  private _ingestRules: IngestRules | undefined;
  private _imports: Imports | undefined;
  private _apps: Apps | undefined;
  private _apiKeys: ApiKeys | undefined;
  private _organizations: Organizations | undefined;
  private _memberships: Memberships | undefined;
  private _users: Users | undefined;
  private _health: Health | undefined;
  private _webhookEndpoints: WebhookEndpoints | undefined;
  private _events: Events | undefined;
  private _billing: Billing | undefined;
  private _playbackSigningKeys: PlaybackSigningKeys | undefined;

  constructor(config: TranscodelyConfig) {
    this.transport = new Transport(config);
  }

  /**
   * `req_…` ID of the most recent request that got an answer, successful or
   * failed, from its `X-Request-Id` header. Treat it as opaque. Undefined only
   * before the first answer (a call that never reached the API has none).
   * Last writer wins under concurrent calls; see `lastResponse`.
   */
  get lastRequestId(): string | undefined {
    return this.transport.lastRequestId;
  }

  /**
   * Metadata of the most recent HTTP response: its request id, status, and
   * whether it was an idempotent replay of an earlier call with the same
   * Idempotency-Key (`idempotentReplayed`). Undefined before the first one.
   * Last writer wins: with calls running at the same time it can describe
   * another call's response; a `logger`'s `LogEvent` is per call.
   */
  get lastResponse(): ResponseInfo | undefined {
    return this.transport.lastResponse;
  }

  get jobs(): Jobs {
    return (this._jobs ??= new Jobs(this.transport));
  }
  get videos(): Videos {
    return (this._videos ??= new Videos(this.transport));
  }
  /**
   * Byte uploads for hosted videos. `client.uploads.putFile(path, { appId })`
   * runs the whole create → PUT → complete dance, picking a single PUT or an
   * S3 multipart upload by file size.
   */
  get uploads(): Uploads {
    return (this._uploads ??= new Uploads(this.transport));
  }
  get presets(): Presets {
    return (this._presets ??= new Presets(this.transport));
  }
  get origins(): Origins {
    return (this._origins ??= new Origins(this.transport));
  }
  /**
   * Ingest rules: watch a bucket, transcode what lands in it. See
   * {@link IngestRules}.
   */
  get ingestRules(): IngestRules {
    return (this._ingestRules ??= new IngestRules(this.transport));
  }
  /**
   * Bulk imports: a list of source URLs, quoted, then encoded into hosted
   * videos under a spend cap. See {@link Imports}.
   */
  get imports(): Imports {
    return (this._imports ??= new Imports(this.transport));
  }
  /**
   * Playback signing keys: the secrets that sign playback tokens for the
   * hosted player. A key's secret is shown once, at create or rotate. See
   * {@link PlaybackSigningKeys}.
   */
  get playbackSigningKeys(): PlaybackSigningKeys {
    return (this._playbackSigningKeys ??= new PlaybackSigningKeys(this.transport));
  }
  get apps(): Apps {
    return (this._apps ??= new Apps(this.transport));
  }
  get apiKeys(): ApiKeys {
    return (this._apiKeys ??= new ApiKeys(this.transport));
  }
  get organizations(): Organizations {
    return (this._organizations ??= new Organizations(this.transport));
  }
  get memberships(): Memberships {
    return (this._memberships ??= new Memberships(this.transport));
  }
  get users(): Users {
    return (this._users ??= new Users(this.transport));
  }
  get health(): Health {
    return (this._health ??= new Health(this.transport));
  }
  get webhookEndpoints(): WebhookEndpoints {
    return (this._webhookEndpoints ??= new WebhookEndpoints(this.transport));
  }
  get events(): Events {
    return (this._events ??= new Events(this.transport));
  }
  /**
   * The organization's invoices. Needs a dashboard session token for an org
   * owner plus `organizationId` in the client config; API keys are rejected.
   */
  get billing(): Billing {
    return (this._billing ??= new Billing(this.transport));
  }
  /**
   * Stateless verify-and-decode helper. `client.webhooks.constructEvent(...)`
   * mirrors the Stripe SDK convention. The namespace is also exported at the
   * package root as {@link Webhooks} for consumers who don't instantiate
   * the full client.
   */
  get webhooks(): typeof Webhooks {
    return Webhooks;
  }
}

import { API_VERSION, SDK_VERSION } from "./version.js";
// Static fields can't reference module values inline above without TS5+ static
// initializer block — define them here for broader compat.
(Transcodely as { API_VERSION: string }).API_VERSION = API_VERSION;
(Transcodely as { SDK_VERSION: string }).SDK_VERSION = SDK_VERSION;
