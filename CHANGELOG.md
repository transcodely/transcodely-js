# Changelog

All notable changes to the Transcodely JavaScript / TypeScript SDK will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Breaking changes are allowed on minor bumps until 1.0.0.

## [0.3.35](https://github.com/transcodely/transcodely-js/compare/v0.3.34...v0.3.35) (2027-01-01)


### Features

* add videos.getMultipartUpload to resume multipart uploads ([#139](https://github.com/transcodely/transcodely-js/issues/139)) ([c76bc09](https://github.com/transcodely/transcodely-js/commit/c76bc0927711d04278cf573ffa78351bb553b2db))

## [0.3.34](https://github.com/transcodely/transcodely-js/compare/v0.3.33...v0.3.34) (2026-12-25)


### Bug Fixes

* **cli:** login in a terminal, import start after a preview, and upload flags ([#136](https://github.com/transcodely/transcodely-js/issues/136)) ([2ed8dff](https://github.com/transcodely/transcodely-js/commit/2ed8dff53fdf7484c3e709358000bc43253146b6))
* keep watch streams open, reconnect, and report typed errors ([#135](https://github.com/transcodely/transcodely-js/issues/135)) ([df91855](https://github.com/transcodely/transcodely-js/commit/df9185588bb6486c34472e11e6fbe0092f0dc7d4))

## [0.3.33](https://github.com/transcodely/transcodely-js/compare/v0.3.32...v0.3.33) (2026-12-23)


### Features

* source fetch progress on jobs ([#133](https://github.com/transcodely/transcodely-js/issues/133)) ([74e0914](https://github.com/transcodely/transcodely-js/commit/74e091479d5da28f654d59ecdf7a660617ec77b5))


### Documentation

* clarify source fetch progress comments ([#134](https://github.com/transcodely/transcodely-js/issues/134)) ([3ea27a2](https://github.com/transcodely/transcodely-js/commit/3ea27a20f96dfca38b658684e4c5dd8f460e43fc))
* sync proto comments for multipart upload size limit ([#132](https://github.com/transcodely/transcodely-js/issues/132)) ([2b2e747](https://github.com/transcodely/transcodely-js/commit/2b2e747022e5abc909a31103bafaac011a07048e))
* sync proto comments for output download url and webhook api_version ([#130](https://github.com/transcodely/transcodely-js/issues/130)) ([02f6387](https://github.com/transcodely/transcodely-js/commit/02f63877b69f6fcd69a62cfac5a82a875917123b))

## [0.3.32](https://github.com/transcodely/transcodely-js/compare/v0.3.31...v0.3.32) (2026-12-10)


### Features

* upload without processing, output download urls and video expiry ([#127](https://github.com/transcodely/transcodely-js/issues/127)) ([811f7dc](https://github.com/transcodely/transcodely-js/commit/811f7dc9cee25e9bf2e3e5ea5ef82ea5904bcf71))

## [0.3.31](https://github.com/transcodely/transcodely-js/compare/v0.3.30...v0.3.31) (2026-12-08)


### Features

* sync api 5.55 (viewer ticket on private videos) ([#125](https://github.com/transcodely/transcodely-js/issues/125)) ([cc32f73](https://github.com/transcodely/transcodely-js/commit/cc32f73bdc734dc9265e8f2b0bdb0b1a4e7e2daa))

## [0.3.30](https://github.com/transcodely/transcodely-js/compare/v0.3.29...v0.3.30) (2026-12-04)


### Features

* source download links, playback series and video list filters ([#123](https://github.com/transcodely/transcodely-js/issues/123)) ([ea29a5d](https://github.com/transcodely/transcodely-js/commit/ea29a5d6ec522fcc0a69b37c3d7e1f821401e27d))

## [0.3.29](https://github.com/transcodely/transcodely-js/compare/v0.3.28...v0.3.29) (2026-12-03)


### Features

* typed idempotent replay errors, default list page size, no signed urls in upload errors ([#121](https://github.com/transcodely/transcodely-js/issues/121)) ([f07fa89](https://github.com/transcodely/transcodely-js/commit/f07fa898d84d310b3f310ba6414fd341288e2301))

## [0.3.28](https://github.com/transcodely/transcodely-js/compare/v0.3.27...v0.3.28) (2026-12-03)


### Features

* add a player component, a custom element and wait helpers ([#118](https://github.com/transcodely/transcodely-js/issues/118)) ([6f56606](https://github.com/transcodely/transcodely-js/commit/6f566069d91fe2c398e071efbf5c6751425618bc))

## [0.3.27](https://github.com/transcodely/transcodely-js/compare/v0.3.26...v0.3.27) (2026-11-29)


### Features

* playback signing keys, viewer progress and api 5.52 additions ([#117](https://github.com/transcodely/transcodely-js/issues/117)) ([507385b](https://github.com/transcodely/transcodely-js/commit/507385bda7560b36d1bd5d1fee0611f4ad84dea3))


### Bug Fixes

* **cli:** require the sdk version that has imports ([#115](https://github.com/transcodely/transcodely-js/issues/115)) ([5e35d69](https://github.com/transcodely/transcodely-js/commit/5e35d69edad5412d57fcb0561b50e9e08375d0c5))

## [0.3.26](https://github.com/transcodely/transcodely-js/compare/v0.3.25...v0.3.26) (2026-11-28)


### Features

* imports, caption file upload and correct handling of limit refusals ([#113](https://github.com/transcodely/transcodely-js/issues/113)) ([f7e3102](https://github.com/transcodely/transcodely-js/commit/f7e3102e6d3346945c15c1c19787819d45a6ff63))

## [0.3.25](https://github.com/transcodely/transcodely-js/compare/v0.3.24...v0.3.25) (2026-11-28)


### Features

* **cli:** ship the command-line tool inside @transcodely/sdk as transcodely-sdk ([#109](https://github.com/transcodely/transcodely-js/issues/109)) ([4048fdd](https://github.com/transcodely/transcodely-js/commit/4048fdd0a72fac7d9b36fa24eb34c6f5d65e4110))
* **upload:** resumable browser uploads and a react upload component ([#112](https://github.com/transcodely/transcodely-js/issues/112)) ([1fd868d](https://github.com/transcodely/transcodely-js/commit/1fd868d78628ca66b4c4cbe557f88065f8187450))

## [0.3.24](https://github.com/transcodely/transcodely-js/compare/v0.3.23...v0.3.24) (2026-11-23)


### Features

* delivery regions on hosting config and per-region delivery usage ([#107](https://github.com/transcodely/transcodely-js/issues/107)) ([cd55ca8](https://github.com/transcodely/transcodely-js/commit/cd55ca87590222e9743223e41bb006b11c8cb88f))

## [0.3.23](https://github.com/transcodely/transcodely-js/compare/v0.3.22...v0.3.23) (2026-11-15)


### Features

* sync protos for api 5.47.0 (translation minimum, AI pricing docs) ([842fdc4](https://github.com/transcodely/transcodely-js/commit/842fdc425fd76b34b1cb8cc8afefbc8874c8f6ba))
* sync protos for api 5.47.0 (translation minimum, AI pricing docs) ([3b093d9](https://github.com/transcodely/transcodely-js/commit/3b093d9d6179b1605c936f224255d3ddc7c919ae))

## [0.3.22](https://github.com/transcodely/transcodely-js/compare/v0.3.21...v0.3.22) (2026-11-09)


### Features

* free captions trial (GetFreeTrial) ([f041881](https://github.com/transcodely/transcodely-js/commit/f04188192823d45b31fe1d230c65fdeb9d8be48d))
* free captions trial and videos.getFreeTrial ([e5e3e1a](https://github.com/transcodely/transcodely-js/commit/e5e3e1a7813011e9ed826f2566102a8a23fc935f))

## [0.3.21](https://github.com/transcodely/transcodely-js/compare/v0.3.20...v0.3.21) (2026-11-08)


### Features

* caption style variants (SetDefaultCaptionStyle, DeleteCaptionStyle) ([25fe792](https://github.com/transcodely/transcodely-js/commit/25fe79237f89ba61ca04fe5a7b40c7c2ab5e647f))
* caption style variants and videos.setDefaultCaptionStyle / deleteCaptionStyle ([163c051](https://github.com/transcodely/transcodely-js/commit/163c0510c7a4e4cf4dee72c874658cf95f83cf5d))

## [0.3.20](https://github.com/transcodely/transcodely-js/compare/v0.3.19...v0.3.20) (2026-11-08)


### Features

* caption cue styles and RestyleCaptions ([bc7006d](https://github.com/transcodely/transcodely-js/commit/bc7006d6ef91e34c3a27983063496e9bc89165da))
* caption cue styles and videos.restyleCaptions ([6f0cefb](https://github.com/transcodely/transcodely-js/commit/6f0cefb1b79ed66d9d7b6345dcf94f7f9059b93b))

## [0.3.19](https://github.com/transcodely/transcodely-js/compare/v0.3.18...v0.3.19) (2026-11-07)


### Features

* protos for api 5.38.0 (guide page, caption glossary, caption translation contract) ([312de4f](https://github.com/transcodely/transcodely-js/commit/312de4fd643ce3546313842d00b73df7edb2c6b7))
* resync protos for api 5.38.0 — guide page, caption translation, glossary ([14c8327](https://github.com/transcodely/transcodely-js/commit/14c8327077beca655b915faf4e0a89666be13e7f))


### Bug Fixes

* **errors:** classify failed_precondition as PreconditionError ([35a064d](https://github.com/transcodely/transcodely-js/commit/35a064dcdc998eecd36d9fbd2d1bd246332bc439))
* **errors:** classify failed_precondition as PreconditionError ([d99e93d](https://github.com/transcodely/transcodely-js/commit/d99e93de7b1571a627b3679b4bd3a30ce3323b65)), closes [#59](https://github.com/transcodely/transcodely-js/issues/59)
* **proto:** sync protos from api 3137f067 (label pattern, insights correction docs, highlights billing) ([4bae362](https://github.com/transcodely/transcodely-js/commit/4bae362976a9dd9c43bdd43a7f2d82883b5a2818))
* **proto:** sync protos from api 3137f067 (label pattern, insights correction docs, highlights billing) ([02fcfe0](https://github.com/transcodely/transcodely-js/commit/02fcfe04ef49a77c675c6c494db62566faf5b392))

## [0.3.18](https://github.com/transcodely/transcodely-js/compare/v0.3.17...v0.3.18) (2026-11-02)


### Features

* resync protos for source retention (api v5.33.0) ([35041fa](https://github.com/transcodely/transcodely-js/commit/35041fa3bce70b562c74841a2c5ff3747a56e138))
* source retention — sourcePinned at creation, Video.sourceExpiresAt, retained-source usage ([5265a2c](https://github.com/transcodely/transcodely-js/commit/5265a2c4554580343dab2478c64129dc796352f3))

## [0.3.17](https://github.com/transcodely/transcodely-js/compare/v0.3.16...v0.3.17) (2026-10-31)


### Features

* highlight clips — videos.generateHighlights, VideoHighlight, two webhook events ([7d5ccef](https://github.com/transcodely/transcodely-js/commit/7d5ccef4d23fec40f2ca6122548e487d36b9250c))
* resync protos for highlights (api v5.31.0) ([8119a45](https://github.com/transcodely/transcodely-js/commit/8119a45398a8f94faa2c0923cf8d7afac80254ff))

## [0.3.16](https://github.com/transcodely/transcodely-js/compare/v0.3.15...v0.3.16) (2026-10-31)


### Features

* resync protos — auto_abr accepted, tone-mapping refusal rule, validation error envelope ([8f88507](https://github.com/transcodely/transcodely-js/commit/8f8850782adc63ef789ec852a5feac5aeebb1c12))
* resync protos — auto_abr accepted, tone-mapping refusal rule, validation error envelope ([de3f67b](https://github.com/transcodely/transcodely-js/commit/de3f67b48ffc8c472674bc5f03850616d796d41a))


### Bug Fixes

* read the ErrorDetails detail by type, and document type as the Connect code ([f6af4e9](https://github.com/transcodely/transcodely-js/commit/f6af4e9c80398768f8fe5883d18e199ca746b386))


### Documentation

* describe the validation error envelope and pin it with a test ([1c44049](https://github.com/transcodely/transcodely-js/commit/1c4404907b4a01577960e1d832c9c25928fc5db3))

## [0.3.15](https://github.com/transcodely/transcodely-js/compare/v0.3.14...v0.3.15) (2026-10-30)


### Features

* resync protos to api master — usage hosting_estimated_from, encoding_mode echo ([f1f6bee](https://github.com/transcodely/transcodely-js/commit/f1f6bee811da5c86e3a74021ba42fcab8bffb6a8))

## [0.3.14](https://github.com/transcodely/transcodely-js/compare/v0.3.13...v0.3.14) (2026-10-27)


### Features

* rate cards — GetPricing (your effective prices) and resynced protos ([b9554f3](https://github.com/transcodely/transcodely-js/commit/b9554f31612b8080e51de75f055c061fa1f661ac))
* sync protos for rate cards; add getPricing ([e7d5591](https://github.com/transcodely/transcodely-js/commit/e7d5591eff446ccb70c3f32207f17a74ca3f2ac0))

## [0.3.13](https://github.com/transcodely/transcodely-js/compare/v0.3.12...v0.3.13) (2026-10-26)


### Features

* generate_insights from existing captions (api 5.26.0) ([#82](https://github.com/transcodely/transcodely-js/issues/82)) ([a3b4a8d](https://github.com/transcodely/transcodely-js/commit/a3b4a8da9db11748db6f9b9dd34900fb18b5e2be))

## [0.3.12](https://github.com/transcodely/transcodely-js/compare/v0.3.11...v0.3.12) (2026-10-25)


### Features

* auto_insights upload option (api 5.25.0) ([#80](https://github.com/transcodely/transcodely-js/issues/80)) ([fccd526](https://github.com/transcodely/transcodely-js/commit/fccd52644fb83d347be99621ed5de93f40612584))

## [0.3.11](https://github.com/transcodely/transcodely-js/compare/v0.3.10...v0.3.11) (2026-10-25)


### Features

* transcripts & insights surface (proto sync) ([#77](https://github.com/transcodely/transcodely-js/issues/77)) ([554a81f](https://github.com/transcodely/transcodely-js/commit/554a81f80d0360d81c7e5670c45b6c49ea57f2e1))

## [0.3.10](https://github.com/transcodely/transcodely-js/compare/v0.3.9...v0.3.10) (2026-09-22)


### Features

* **proto:** per-title search curve — seed_crf, met_target, probes (api 5.23.0) ([#74](https://github.com/transcodely/transcodely-js/issues/74)) ([62deaf2](https://github.com/transcodely/transcodely-js/commit/62deaf2d94fd01af0982a93f5de8d85da04a87a3))

## [0.3.9](https://github.com/transcodely/transcodely-js/compare/v0.3.8...v0.3.9) (2026-09-15)


### Bug Fixes

* **cli:** publish the CLI — drop private, pin @transcodely/sdk ^0.3.8 ([#71](https://github.com/transcodely/transcodely-js/issues/71)) ([7f2957a](https://github.com/transcodely/transcodely-js/commit/7f2957a1c9e94da97f32347f2143d618d8ee2e6f))

## [0.3.8](https://github.com/transcodely/transcodely-js/compare/v0.3.7...v0.3.8) (2026-09-15)


### Features

* **proto:** sync content-analysis report (per-title) ([#68](https://github.com/transcodely/transcodely-js/issues/68)) ([e010f10](https://github.com/transcodely/transcodely-js/commit/e010f1010e78ad86cace86a3b67216669198cb39))
* **proto:** sync IngestRuleService (ingest rules) ([#63](https://github.com/transcodely/transcodely-js/issues/63)) ([af8992a](https://github.com/transcodely/transcodely-js/commit/af8992ade9d01ccaa314869198a20dab54e7af16))
* **proto:** sync OutputReport (job output facts + verdict) ([#61](https://github.com/transcodely/transcodely-js/issues/61)) ([4bf7f6c](https://github.com/transcodely/transcodely-js/commit/4bf7f6c2c26c462f62b2f269f93c22f5c94fcd2c))
* **proto:** sync protos to api 5.21.0 — optional app_id, per-title accepted, rule clear flags ([#69](https://github.com/transcodely/transcodely-js/issues/69)) ([1ad04ae](https://github.com/transcodely/transcodely-js/commit/1ad04aefc4ec6851b76e38adcea02ee78ded1043))
* **uploads:** client.uploads.putFile + the npx transcodely CLI ([#64](https://github.com/transcodely/transcodely-js/issues/64)) ([e3e7d58](https://github.com/transcodely/transcodely-js/commit/e3e7d58756492183c966e2eeb3ece4e4eaf7fc6a))


### Bug Fixes

* **types:** export HealthStatus and guard every enum against proto drift ([#67](https://github.com/transcodely/transcodely-js/issues/67)) ([d30da94](https://github.com/transcodely/transcodely-js/commit/d30da9462fbf5a68ac18884c5990de93b3c0d2f2))

## [0.3.7](https://github.com/transcodely/transcodely-js/compare/v0.3.6...v0.3.7) (2026-08-16)


### Features

* **billing:** budgets, outstanding balance, and mid-cycle settlement ([#56](https://github.com/transcodely/transcodely-js/issues/56)) ([9bafa6e](https://github.com/transcodely/transcodely-js/commit/9bafa6ea293ae14fd6b802ff3b7cfed2353c8ac9))
* sync protos from api 5.5.0 — player config + caption styling ([#53](https://github.com/transcodely/transcodely-js/issues/53)) ([7d4e3f2](https://github.com/transcodely/transcodely-js/commit/7d4e3f20cca210a1c4338070a2f27d6ec0674bcb))

## [0.3.6](https://github.com/transcodely/transcodely-js/compare/v0.3.5...v0.3.6) (2026-08-11)


### Features

* billing profile + portal sessions from api 4.13.0 ([#49](https://github.com/transcodely/transcodely-js/issues/49)) ([e6d6fbf](https://github.com/transcodely/transcodely-js/commit/e6d6fbf55b5d129a188054739e0f7a937d341b8c))
* billing standing from api 4.15.0 ([#51](https://github.com/transcodely/transcodely-js/issues/51)) ([f873881](https://github.com/transcodely/transcodely-js/commit/f8738814ea3ed61117177bf6a6ae8d842cda50c5))

## [0.3.5](https://github.com/transcodely/transcodely-js/compare/v0.3.4...v0.3.5) (2026-08-08)


### Features

* job cost breakdown + video_id from api 4.9.0 ([#46](https://github.com/transcodely/transcodely-js/issues/46)) ([efe79e2](https://github.com/transcodely/transcodely-js/commit/efe79e24e0e7115d591722a303e2bd3986ceeeae))

## [0.3.4](https://github.com/transcodely/transcodely-js/compare/v0.3.3...v0.3.4) (2026-08-02)


### Features

* **client:** auto_captions on video uploads + captions_cost on Video ([dfaa6c8](https://github.com/transcodely/transcodely-js/commit/dfaa6c876fc236c7c3565ebe1f5140d865e8b00d))

## [0.3.3](https://github.com/transcodely/transcodely-js/compare/v0.3.2...v0.3.3) (2026-08-02)


### Features

* **client:** animated preview fps up to 30 + mp4-only format ([13afa4a](https://github.com/transcodely/transcodely-js/commit/13afa4a1626dc12a742ac820a77510457aa38695))

## [0.3.2](https://github.com/transcodely/transcodely-js/compare/v0.3.1...v0.3.2) (2026-08-02)


### Features

* **client:** surface signed CDN asset URLs on job reads ([911bac9](https://github.com/transcodely/transcodely-js/commit/911bac99a5fd47bcc427291e2261e8fe219e0d02))

## [0.3.1](https://github.com/transcodely/transcodely-js/compare/v0.3.0...v0.3.1) (2026-07-29)


### Features

* expose daily usage buckets and webhook endpoint health + event object-id filtering ([#26](https://github.com/transcodely/transcodely-js/issues/26)) ([28d3c77](https://github.com/transcodely/transcodely-js/commit/28d3c775c04dea4d3f8ff5c35b232072e40144f2))
* post-launch feature program integration (transcodely-js) ([#38](https://github.com/transcodely/transcodely-js/issues/38)) ([c8705ca](https://github.com/transcodely/transcodely-js/commit/c8705ca411d6ad0a0a221fb4d61461b9f963f49a))
* sync protos with api 3.10 — billing, captions text tracks, app suspension ([#39](https://github.com/transcodely/transcodely-js/issues/39)) ([a0e158c](https://github.com/transcodely/transcodely-js/commit/a0e158ce19f40c0f983ee9bc018f53073b6bdba4))


### Bug Fixes

* add working eslint setup, correct create-job example shape ([#24](https://github.com/transcodely/transcodely-js/issues/24)) ([d2e40bd](https://github.com/transcodely/transcodely-js/commit/d2e40bd922cd1b453eba903e63e67cacb512c25b))
* **webhooks:** restore WebhookEvent narrowing via type guards ([#40](https://github.com/transcodely/transcodely-js/issues/40)) ([c5913a3](https://github.com/transcodely/transcodely-js/commit/c5913a311a6efde2d9a29fb53a9ef0f76d5f904a))


### Documentation

* note content-aware encoding is rejected at create ([#30](https://github.com/transcodely/transcodely-js/issues/30)) ([a7da4ec](https://github.com/transcodely/transcodely-js/commit/a7da4ec9474e9754aa30269e5cdeb1dd40af8815))
* set managed on the README quick start create-job ([#32](https://github.com/transcodely/transcodely-js/issues/32)) ([5cef326](https://github.com/transcodely/transcodely-js/commit/5cef326f2788262204fb1d986eb284f38870dffc))

## [0.3.0](https://github.com/transcodely/transcodely-js/compare/v0.2.0...v0.3.0) (2026-07-15)


### ⚠ BREAKING CHANGES

* App.webhook, CreateAppRequest.webhook, and UpdateAppRequest.webhook (WebhookConfig / CreateWebhookConfig / UpdateWebhookConfig) are removed. App-level webhook configuration is superseded by the WebhookService endpoints API, already exposed in this SDK as client.webhookEndpoints (create / update / rotateSecret / list / sendTest) and client.webhooks.constructEvent for signature verification.

### Features

* sync protos — explicit app scoping; remove legacy app webhook config ([#21](https://github.com/transcodely/transcodely-js/issues/21)) ([10b65fe](https://github.com/transcodely/transcodely-js/commit/10b65fece1c090c0298f24ff9f34554fdfbe9bd5))

## [0.2.0](https://github.com/transcodely/transcodely-js/compare/v0.1.4...v0.2.0) (2026-07-12)


### ⚠ BREAKING CHANGES

* The APIKeyEnvironment enum and its API-key `environment` field are removed, and webhook events no longer expose `livemode`. Code that read `event.livemode` or referenced `APIKeyEnvironment` must be updated.

### Features

* proto resync (rotation + measured output metrics), null request.id vector, wire-type docs ([#15](https://github.com/transcodely/transcodely-js/issues/15)) ([b50fac9](https://github.com/transcodely/transcodely-js/commit/b50fac9a5778642ab5887347bd117fed32ac5a2d))
* remove API-key environment and webhook livemode ([#18](https://github.com/transcodely/transcodely-js/issues/18)) ([80d05ab](https://github.com/transcodely/transcodely-js/commit/80d05ab5a45a592e8b42487c420074d23f2228e1))


### Documentation

* commit CLAUDE.md (was untracked — the routine fleet reads it via the GitHub API) ([3a494f3](https://github.com/transcodely/transcodely-js/commit/3a494f36d7f2416984097ec9cec72a58efb6ea37))

## [0.1.4](https://github.com/transcodely/transcodely-js/compare/v0.1.3...v0.1.4) (2026-07-07)


### Documentation

* **examples:** add S3-compatible (custom-endpoint) origin example ([#11](https://github.com/transcodely/transcodely-js/issues/11)) ([1d262f7](https://github.com/transcodely/transcodely-js/commit/1d262f7193fefd09f63279921d8781c6f45ae14f))

## [0.1.3](https://github.com/transcodely/transcodely-js/compare/v0.1.2...v0.1.3) (2026-07-02)


### Features

* resync proto — thumbnail path_template + accumulated drift ([#9](https://github.com/transcodely/transcodely-js/issues/9)) ([b304946](https://github.com/transcodely/transcodely-js/commit/b30494607e4b969014654e75fc7e3832bc4ad79e))


### Bug Fixes

* **webhooks:** accept null request.id in envelope ([#8](https://github.com/transcodely/transcodely-js/issues/8)) ([b1c2b70](https://github.com/transcodely/transcodely-js/commit/b1c2b7073b814b8aba4ac2e4c438d291ae7461ca))

## [0.1.2](https://github.com/transcodely/transcodely-js/compare/v0.1.1...v0.1.2) (2026-07-01)


### Features

* **origins:** add Cloudflare R2 as a first-class provider ([#4](https://github.com/transcodely/transcodely-js/issues/4)) ([6807153](https://github.com/transcodely/transcodely-js/commit/680715334e43a4b9968df52ab1a8d1c86fb0ac03))
* **webhooks:** add verify helper, typed events, and endpoint resources ([#6](https://github.com/transcodely/transcodely-js/issues/6)) ([97a4f3a](https://github.com/transcodely/transcodely-js/commit/97a4f3ade9ab0e7e90abf09eb414d03526e78d96))


### Bug Fixes

* **webhooks:** expand simplified enums when decoding event data ([#7](https://github.com/transcodely/transcodely-js/issues/7)) ([f05b487](https://github.com/transcodely/transcodely-js/commit/f05b487d72a77aa831e580591eebbc6b14e8af7b))

## [0.1.1](https://github.com/transcodely/transcodely-js/compare/v0.1.0...v0.1.1) (2026-05-05)


### Features

* initial 0.1.0 alpha release ([0f1d870](https://github.com/transcodely/transcodely-js/commit/0f1d87035d3dc510510bbdb5df1643089d6db6e0))

## [0.1.0] — Alpha

Initial public alpha. Covers 100% of the public RPC surface (56 RPCs across 10 services). Stripe-style facade: lazy resource namespaces, auto-pagination, auto-idempotency on `create` mutations, typed error hierarchy (1 base + 8 concrete), Watch streams with auto-reconnect, calendar-versioned API.
