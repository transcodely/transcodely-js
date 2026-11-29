import type { PartialMessage } from "@bufbuild/protobuf";

import { PlaybackSigningKeyService } from "../gen/transcodely/v1/playback_connect.js";
import {
  CreatePlaybackSigningKeyRequest,
  type CreatePlaybackSigningKeyResponse,
  DeletePlaybackSigningKeyRequest,
  ListPlaybackSigningKeysRequest,
  type PlaybackSigningKey,
  RotatePlaybackSigningKeyRequest,
  type RotatePlaybackSigningKeyResponse,
} from "../gen/transcodely/v1/playback_pb.js";

import { Page } from "../pagination.js";
import type { CallOptions, Transport } from "../transport/transport.js";

/**
 * Playback signing keys: the secrets that sign playback tokens, which let
 * one viewer watch one video in the hosted player (including a private
 * video). Sign tokens on your own server with {@link signPlaybackToken} (no
 * network call), or mint them with `client.videos.createPlaybackToken`.
 *
 * Keys are app-scoped, at most 5 that have not expired per app. A key's
 * secret (`pss_…`) is shown **once**, in the response to `create` or
 * `rotate`, and can never be read again: store it securely right away.
 *
 * `create` and `rotate` are not retried automatically (the other calls
 * are): if their response is lost, a silent retry could not return the
 * secret, and would mint a second key or answer with an error instead. On a
 * network error or 5xx from either, `list` the keys to see whether the
 * call went through. Pass `maxRetries` in the call options to opt back in.
 */
export class PlaybackSigningKeys {
  constructor(private readonly transport: Transport) {}

  /**
   * Create a playback signing key. Returns the whole response: `key` (the
   * new key, status `active`) and `secret`, which is shown only here and
   * cannot be retrieved again. A sixth key that has not expired is refused
   * with failed_precondition (code `playback_signing_key_limit_reached`).
   * Not retried automatically; see {@link PlaybackSigningKeys}.
   */
  create(
    req: PartialMessage<CreatePlaybackSigningKeyRequest> = {},
    opts?: CallOptions,
  ): Promise<CreatePlaybackSigningKeyResponse> {
    return this.transport.unary(
      PlaybackSigningKeyService,
      PlaybackSigningKeyService.methods.create,
      new CreatePlaybackSigningKeyRequest(req),
      { ...opts, maxRetries: opts?.maxRetries ?? 0 },
    );
  }

  /**
   * The app's playback signing keys, newest first, expired ones included (at
   * most 100, on one page). Secrets are never returned; `secretHint` shows
   * the last four characters.
   */
  list(
    req: PartialMessage<ListPlaybackSigningKeysRequest> = {},
    opts?: CallOptions,
  ): Page<PlaybackSigningKey> {
    return new Page<PlaybackSigningKey>(async () => {
      const res = await this.transport.unary(
        PlaybackSigningKeyService,
        PlaybackSigningKeyService.methods.list,
        new ListPlaybackSigningKeysRequest(req),
        opts,
      );
      return { items: res.keys, nextCursor: undefined };
    });
  }

  /**
   * Rotate a key: creates a NEW key (new id, new secret) and makes the old
   * one expire after `expirePreviousIn` seconds (default 86400, 0 to 604800),
   * so tokens it signed keep working while your servers switch over. Returns
   * the whole response: `key` (the new key), `secret` (shown only here) and
   * `previous` (the old key, now `expiring`, or `expired` with
   * `expirePreviousIn: 0`). Store both the new id and the new secret.
   *
   * Rotating with `expirePreviousIn: 0` is how issued tokens are revoked:
   * new player pages refuse them at once, and a page already open keeps
   * playing until its stream URLs expire (the earlier of the token's expiry
   * and 6 hours after that page load). A key that was already rotated is
   * refused with failed_precondition (code
   * `playback_signing_key_already_rotated`); rotate its replacement. Not
   * retried automatically; see {@link PlaybackSigningKeys}.
   */
  rotate(
    req: PartialMessage<RotatePlaybackSigningKeyRequest>,
    opts?: CallOptions,
  ): Promise<RotatePlaybackSigningKeyResponse> {
    return this.transport.unary(
      PlaybackSigningKeyService,
      PlaybackSigningKeyService.methods.rotate,
      new RotatePlaybackSigningKeyRequest(req),
      { ...opts, maxRetries: opts?.maxRetries ?? 0 },
    );
  }

  /**
   * Delete a key: it expires now, and every token it signed stops opening
   * the player (a page already open keeps playing until its stream URLs
   * expire). The key stays listed with status `expired`; it is returned.
   */
  async delete(id: string, opts?: CallOptions): Promise<PlaybackSigningKey> {
    const res = await this.transport.unary(
      PlaybackSigningKeyService,
      PlaybackSigningKeyService.methods.delete,
      new DeletePlaybackSigningKeyRequest({ id }),
      opts,
    );
    return res.key!;
  }
}
