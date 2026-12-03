/**
 * `@transcodely/sdk/player/element`: importing it defines
 * `<transcodely-player>` in a browser (and does nothing on a server). The one
 * module of the package with an import-time side effect.
 */
import { register } from "@transcodely/sdk/player";

register();

export type { TranscodelyPlayerElement, TranscodelyPlayerEventMap } from "@transcodely/sdk/player";
