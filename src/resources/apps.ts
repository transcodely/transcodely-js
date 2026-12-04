import type { PartialMessage } from "@bufbuild/protobuf";

import { AppService } from "../gen/transcodely/v1/app_connect.js";
import {
  type App,
  type AppEffectiveLimits,
  ArchiveAppRequest,
  CreateAppRequest,
  EnableHostingRequest,
  GetAppRequest,
  GetPricingRequest,
  type GetPricingResponse,
  type GetSpendResponse,
  GetSpendRequest,
  ListAppsRequest,
  UpdateAppRequest,
  UpdateHostingConfigRequest,
  UpdateSpendLimitRequest,
} from "../gen/transcodely/v1/app_pb.js";
import { PaginationRequest } from "../gen/transcodely/v1/common_pb.js";

import { Page } from "../pagination.js";
import type { CallOptions, Transport } from "../transport/transport.js";

export class Apps {
  constructor(private readonly transport: Transport) {}

  async create(req: PartialMessage<CreateAppRequest>, opts?: CallOptions): Promise<App> {
    const res = await this.transport.unary(
      AppService,
      AppService.methods.create,
      new CreateAppRequest(req),
      opts,
    );
    return res.app!;
  }

  async get(id: string, opts?: CallOptions): Promise<App> {
    const res = await this.transport.unary(
      AppService,
      AppService.methods.get,
      new GetAppRequest({ id }),
      opts,
    );
    return res.app!;
  }

  /**
   * What a new job or video on this app may ask for right now: the longest
   * stretch of a source one job may encode (`maxOutputDurationSeconds`), the
   * quality tiers allowed, and whether these are the free tier's limits
   * (`freeTier`). Resolved when the request is answered, so it changes as
   * soon as the account does. Reads `effective_limits` from `AppService.Get`
   * (which {@link Apps.get} does not return); `undefined` when the API could
   * not read the limits.
   */
  async getEffectiveLimits(id: string, opts?: CallOptions): Promise<AppEffectiveLimits | undefined> {
    const res = await this.transport.unary(
      AppService,
      AppService.methods.get,
      new GetAppRequest({ id }),
      opts,
    );
    return res.effectiveLimits;
  }

  async update(req: PartialMessage<UpdateAppRequest>, opts?: CallOptions): Promise<App> {
    const res = await this.transport.unary(
      AppService,
      AppService.methods.update,
      new UpdateAppRequest(req),
      opts,
    );
    return res.app!;
  }

  list(req: PartialMessage<ListAppsRequest> = {}, opts?: CallOptions): Page<App> {
    return new Page<App>(async (cursor) => {
      const proto = new ListAppsRequest(req);
      if (cursor !== undefined) {
        proto.pagination = new PaginationRequest({
          ...(req.pagination ?? {}),
          cursor,
        });
      }
      const res = await this.transport.unary(
        AppService,
        AppService.methods.list,
        proto,
        opts,
      );
      return { items: res.apps, nextCursor: res.pagination?.nextCursor || undefined };
    });
  }

  async archive(id: string, opts?: CallOptions): Promise<App> {
    const res = await this.transport.unary(
      AppService,
      AppService.methods.archive,
      new ArchiveAppRequest({ id }),
      opts,
    );
    return res.app!;
  }

  enableHosting(req: PartialMessage<EnableHostingRequest>, opts?: CallOptions) {
    return this.transport.unary(
      AppService,
      AppService.methods.enableHosting,
      new EnableHostingRequest(req),
      opts,
    );
  }

  /**
   * Merge hosting settings into the app. Includes the sites allowed to embed
   * the app's hosted player, `hostingConfig.allowedEmbedDomains` (up to 20
   * hostnames, `*.example.com` for subdomains): a non-empty list replaces the
   * stored one, an empty list leaves it unchanged, and
   * `clearAllowedEmbedDomains: true` empties it so any site may embed the
   * player again. `hostingConfig.corsAllowedOrigins` follows the same rules,
   * and `clearCorsAllowedOrigins: true` empties it so only the system defaults
   * (the player's own origin) may fetch from the CDN; each clear flag is
   * refused together with a non-empty list of its own kind.
   */
  updateHostingConfig(req: PartialMessage<UpdateHostingConfigRequest>, opts?: CallOptions) {
    return this.transport.unary(
      AppService,
      AppService.methods.updateHostingConfig,
      new UpdateHostingConfigRequest(req),
      opts,
    );
  }

  /**
   * Set or clear an app's monthly transcoding spend cap. Provide
   * `monthlySpendLimitEur` (must be > 0) to set the cap; omit it to clear the
   * cap and return the app to unlimited. {@link setSpendLimit} and
   * {@link clearSpendLimit} are the ergonomic shorthands.
   */
  async updateSpendLimit(
    req: PartialMessage<UpdateSpendLimitRequest>,
    opts?: CallOptions,
  ): Promise<App> {
    const res = await this.transport.unary(
      AppService,
      AppService.methods.updateSpendLimit,
      new UpdateSpendLimitRequest(req),
      opts,
    );
    return res.app!;
  }

  /**
   * Set the app's monthly transcoding spend cap in EUR (must be > 0). Once
   * recorded spend for the current billing period reaches the cap, new jobs are
   * rejected with the `limit_exceeded` error code; in-flight jobs are never
   * stopped. Use {@link clearSpendLimit} to return the app to unlimited.
   */
  setSpendLimit(id: string, monthlySpendLimitEur: number, opts?: CallOptions): Promise<App> {
    return this.updateSpendLimit({ appId: id, monthlySpendLimitEur }, opts);
  }

  /**
   * Clear the app's monthly spend cap, returning it to unlimited (the default).
   * Omitting the optional limit field tells the server to clear any existing cap.
   */
  clearSpendLimit(id: string, opts?: CallOptions): Promise<App> {
    return this.updateSpendLimit({ appId: id }, opts);
  }

  /**
   * Get the app's current-period transcoding spend against its limit: the
   * billing-period bounds, EUR spent so far, the cap (if set), and whether the
   * 80% warning and 100% breach events have fired this period.
   */
  getSpend(id: string, opts?: CallOptions): Promise<GetSpendResponse> {
    return this.transport.unary(
      AppService,
      AppService.methods.getSpend,
      new GetSpendRequest({ appId: id }),
      opts,
    );
  }

  /**
   * Get the prices an app pays: every chargeable item with its effective EUR
   * rate, whether the account has a custom rate for it (`custom`), and the
   * public list price. Omit `id` to price the API key's own app (dashboard
   * callers: the organization's first active app). Prices are fixed when a job is
   * created, so a price change applies to jobs created after it.
   */
  getPricing(id?: string, opts?: CallOptions): Promise<GetPricingResponse> {
    return this.transport.unary(
      AppService,
      AppService.methods.getPricing,
      new GetPricingRequest(id ? { appId: id } : {}),
      opts,
    );
  }
}
