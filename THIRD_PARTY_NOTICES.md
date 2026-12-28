# Third-party notices

The code of the service was written for it. It stands on the packages and programs below, which belong to others and stay under their own licences. Nobody who receives the service receives more rights to them than those licences give.

- [THIRD_PARTY_LICENCES.txt](THIRD_PARTY_LICENCES.txt) holds the licence texts of the packages in every installation, and of the LGPL and GPL for `libvips`, which brings none. It travels inside the app and the keeper together with this page.
- [docs/sbom.cdx.json](docs/sbom.cdx.json) is the software list in the CycloneDX format.
- [docs/images.json](docs/images.json) names each program that runs beside the app, by digest.
- [docs/REUSE.md](docs/REUSE.md) says why each part was chosen.

`npm run notices` writes the tables below and the licence texts. `tests/notices.spec.ts` compares them with the lockfile, with the installed packages and with every image in the recipes, and fails when one differs, when a part brings no licence text, or when a licence appears that nobody has read.

## Parts that ask for something

This is a list of facts for the person who decides, not legal advice.

| Part | Licence | What to know |
| --- | --- | --- |
| Readex Pro, the typeface | OFL-1.1 | Served from the app, unmodified. Its licence travels with it, and the font may not be sold by itself |
| `web-push`, which signs notifications | MPL-2.0 | Used unmodified. The [source](https://github.com/web-push-libs/web-push) is public. Changes to its own files would have to be published |
| `libvips` and the libraries in it, which `sharp` loads | LGPL-3.0-or-later | Used unmodified, as a separate file that can be replaced. The README of the installed `@img` package lists each library with its licence. **Open:** the texts of the smaller libraries on that list, some under BSD and MIT, are only linked there, not collected. [Source](https://github.com/lovell/sharp-libvips) |
| `caniuse-lite`, data about browsers | CC-BY-4.0 | Data from [caniuse.com](https://caniuse.com), used unmodified |
| Redis 8 | A choice of RSALv2, SSPLv1 or AGPLv3 | Runs unmodified on a private network, for the message server only. **Open:** the owner records which of the three applies, and reads the terms again before each update |
| Chatwoot Community | MIT outside its `enterprise` folder | The deployed image is the Community build. Nothing from the `enterprise` folder may be switched on without a paid licence. The names and logos of Chatwoot are not covered. [Its licence](docs/CHATWOOT-LICENSE.txt) |
| Debian and Alpine, under the images | Many, some of them GPL | Used unmodified. Debian images keep the notices under `/usr/share/doc`. **Open:** nobody has listed every system package inside each image |

`@axe-core/playwright` and `axe-core` are MPL-2.0 too, and only test the screens.

The app contains no downloaded artwork, no model weights and no conversations of real people. Screenshots show invented data.

## What is installed

<!-- made:start -->

### Packages in every installation

| Licence | Packages | Which |
| --- | --- | --- |
| (AFL-2.1 OR BSD-3-Clause) | 1 | json-schema@0.4.0 |
| 0BSD | 1 | tslib@2.9.1 |
| Apache-2.0 | 53 | @ai-sdk/anthropic@4.0.127, @ai-sdk/azure@4.0.151, @ai-sdk/deepseek@3.0.104, @ai-sdk/gateway@4.0.179, @ai-sdk/google@4.0.148, @ai-sdk/groq@4.0.101, @ai-sdk/mistral@4.0.106, @ai-sdk/openai-compatible@3.0.111, @ai-sdk/openai@4.0.143, @ai-sdk/provider-utils@5.0.98, @ai-sdk/provider@4.0.43, @ai-sdk/xai@5.0.69, @aws-sdk/checksums@3.1003.0, @aws-sdk/client-s3@3.1195.0, @aws-sdk/core@3.982.2, @aws-sdk/credential-provider-env@3.972.91, @aws-sdk/credential-provider-http@3.973.2, @aws-sdk/credential-provider-ini@3.974.2, @aws-sdk/credential-provider-login@3.973.2, @aws-sdk/credential-provider-node@3.973.2, @aws-sdk/credential-provider-process@3.972.91, @aws-sdk/credential-provider-sso@3.974.2, @aws-sdk/credential-provider-web-identity@3.973.2, @aws-sdk/middleware-sdk-s3@3.972.98, @aws-sdk/nested-clients@3.998.10, @aws-sdk/signature-v4-multi-region@3.996.53, @aws-sdk/token-providers@3.1195.0, @aws-sdk/types@3.975.2, @aws-sdk/xml-builder@3.972.45, @aws/lambda-invoke-store@0.3.0, @electric-sql/pglite@0.6.4, @openrouter/ai-sdk-provider@3.1.0, @playwright/test@1.66.1, @smithy/core@3.43.3, @smithy/credential-provider-imds@4.6.0, @smithy/fetch-http-handler@5.8.1, @smithy/node-http-handler@4.14.2, @smithy/signature-v4@5.7.6, @smithy/types@4.21.0, @swc/helpers@0.5.24, @vercel/cli-config@0.6.1, @vercel/cli-exec@2.0.2, @vercel/oidc@6.0.4, @workflow/serde@4.1.0, ai@7.1.18, baseline-browser-mapping@2.11.46, detect-libc@2.1.2, drizzle-orm@0.45.4, ecdsa-sig-formatter@1.0.11, human-signals@2.1.0, playwright-core@1.66.1, playwright@1.66.1, sharp@0.35.6 |
| BSD-3-Clause | 2 | buffer-equal-constant-time@1.0.1, source-map-js@1.3.0 |
| CC-BY-4.0 | 1 | caniuse-lite@1.0.30001835 |
| ISC | 9 | inherits@2.0.4, isexe@2.0.0, minimalistic-assert@1.0.1, pg-int8@1.0.1, picocolors@1.1.1, semver@7.8.6, signal-exit@3.0.7, split2@4.2.0, which@2.0.2 |
| MIT | 83 | @better-auth/core@1.7.31, @better-auth/drizzle-adapter@1.7.31, @better-auth/kysely-adapter@1.7.31, @better-auth/memory-adapter@1.7.31, @better-auth/mongo-adapter@1.7.31, @better-auth/prisma-adapter@1.7.31, @better-auth/telemetry@1.7.31, @better-auth/utils@0.5.3, @better-fetch/fetch@1.3.3, @img/colour@1.1.0, @next/env@16.5.3, @next/safe-image-optimization@0.0.5, @noble/ciphers@2.5.0, @noble/hashes@2.5.1, @standard-schema/spec@1.1.0, @types/node@26.6.12, @types/pg@8.23.1, agent-base@9.0.0, asn1.js@5.4.1, better-auth@1.7.31, better-call@1.4.6, bn.js@4.12.5, bowser@2.15.1, client-only@0.0.1, cross-spawn@7.1.2, csv-parse@7.0.3, debug@4.4.3, defu@6.1.7, eventsource-parser@3.1.1, execa@5.1.1, framer-motion@15.0.3, get-stream@6.0.1, http_ece@1.2.1, https-proxy-agent@9.1.0, is-stream@2.0.1, jose@6.3.1, jwa@2.0.2, jws@4.0.1, kysely@0.29.10, merge-stream@2.0.0, mimic-fn@2.1.0, motion-dom@15.0.3, motion-utils@15.0.0, motion@15.0.3, ms@2.1.3, nanoid@3.3.20, nanostores@1.5.5, next@16.5.3, npm-run-path@4.0.1, onetime@5.1.2, os-paths@4.4.0, path-key@3.1.1, pg-cloudflare@1.4.1, pg-connection-string@2.14.1, pg-pool@3.14.0, pg-protocol@1.16.1, pg-types@2.2.0, pg@8.23.1, pgpass@1.0.5, postcss@8.5.23, postgres-array@2.0.0, postgres-bytea@1.0.1, postgres-date@1.0.7, postgres-interval@1.2.0, proxy-agent-negotiate@1.1.0, react-dom@19.3.1, react@19.3.1, rou3@0.9.2, safe-buffer@5.2.1, safer-buffer@2.1.2, scheduler@0.28.0, set-cookie-parser@3.2.3, shebang-command@2.0.0, shebang-regex@3.0.0, strip-final-newline@2.0.0, stripe@23.4.0, styled-jsx@5.1.6, undici-types@8.9.0, uqr@0.1.3, xdg-app-paths@5.1.0, xdg-portable@7.3.0, xtend@4.0.2, zod@4.6.7 |
| MIT-0 | 1 | nodemailer@11.1.0 |
| MPL-2.0 | 1 | web-push@4.0.0 |
| OFL-1.1 | 1 | @fontsource-variable/readex-pro@5.3.1 |

### Packages that depend on the machine

npm installs only those that fit the system and processor. The parts of `libvips` bring no licence text, so it stands in THIRD_PARTY_LICENCES.txt. The others on Windows and on a Linux server bring their own.

| Licence | Packages | Which |
| --- | --- | --- |
| Apache-2.0 | 12 | @img/sharp-darwin-arm64@0.35.6, @img/sharp-darwin-x64@0.35.6, @img/sharp-freebsd-wasm32@0.35.6, @img/sharp-linux-arm64@0.35.6, @img/sharp-linux-arm@0.35.6, @img/sharp-linux-ppc64@0.35.6, @img/sharp-linux-riscv64@0.35.6, @img/sharp-linux-s390x@0.35.6, @img/sharp-linux-x64@0.35.6, @img/sharp-linuxmusl-arm64@0.35.6, @img/sharp-linuxmusl-x64@0.35.6, @img/sharp-webcontainers-wasm32@0.35.6 |
| Apache-2.0 AND LGPL-3.0-or-later | 3 | @img/sharp-win32-arm64@0.35.6, @img/sharp-win32-ia32@0.35.6, @img/sharp-win32-x64@0.35.6 |
| Apache-2.0 AND LGPL-3.0-or-later AND MIT | 1 | @img/sharp-wasm32@0.35.6 |
| LGPL-3.0-or-later | 10 | @img/sharp-libvips-darwin-arm64@1.3.5, @img/sharp-libvips-darwin-x64@1.3.5, @img/sharp-libvips-linux-arm64@1.3.5, @img/sharp-libvips-linux-arm@1.3.5, @img/sharp-libvips-linux-ppc64@1.3.5, @img/sharp-libvips-linux-riscv64@1.3.5, @img/sharp-libvips-linux-s390x@1.3.5, @img/sharp-libvips-linux-x64@1.3.5, @img/sharp-libvips-linuxmusl-arm64@1.3.5, @img/sharp-libvips-linuxmusl-x64@1.3.5 |
| MIT | 20 | @emnapi/runtime@1.11.3, @next/safe-image-optimization-darwin-arm64@0.0.5, @next/safe-image-optimization-darwin-x64@0.0.5, @next/safe-image-optimization-freebsd-wasm@0.0.5, @next/safe-image-optimization-linux-arm64-gnu@0.0.5, @next/safe-image-optimization-linux-arm64-musl@0.0.5, @next/safe-image-optimization-linux-riscv64-gnu@0.0.5, @next/safe-image-optimization-linux-x64-gnu@0.0.5, @next/safe-image-optimization-linux-x64-musl@0.0.5, @next/safe-image-optimization-webcontainers-wasm@0.0.5, @next/safe-image-optimization-win32-arm64-msvc@0.0.5, @next/safe-image-optimization-win32-x64-msvc@0.0.5, @next/swc-darwin-arm64@16.5.3, @next/swc-darwin-x64@16.5.3, @next/swc-linux-arm64-gnu@16.5.3, @next/swc-linux-arm64-musl@16.5.3, @next/swc-linux-x64-gnu@16.5.3, @next/swc-linux-x64-musl@16.5.3, @next/swc-win32-arm64-msvc@16.5.3, @next/swc-win32-x64-msvc@16.5.3 |

### Packages used only to build and test

They are removed before the app is shipped.

| Licence | Packages | Which |
| --- | --- | --- |
| Apache-2.0 | 22 | @typescript/typescript-aix-ppc64@7.1.2, @typescript/typescript-android-arm64@7.1.2, @typescript/typescript-darwin-arm64@7.1.2, @typescript/typescript-darwin-x64@7.1.2, @typescript/typescript-freebsd-arm64@7.1.2, @typescript/typescript-freebsd-x64@7.1.2, @typescript/typescript-linux-arm64@7.1.2, @typescript/typescript-linux-arm@7.1.2, @typescript/typescript-linux-loong64@7.1.2, @typescript/typescript-linux-mips64el@7.1.2, @typescript/typescript-linux-ppc64@7.1.2, @typescript/typescript-linux-riscv64@7.1.2, @typescript/typescript-linux-s390x@7.1.2, @typescript/typescript-linux-x64@7.1.2, @typescript/typescript-netbsd-arm64@7.1.2, @typescript/typescript-netbsd-x64@7.1.2, @typescript/typescript-openbsd-arm64@7.1.2, @typescript/typescript-openbsd-x64@7.1.2, @typescript/typescript-sunos-x64@7.1.2, @typescript/typescript-win32-arm64@7.1.2, @typescript/typescript-win32-x64@7.1.2, typescript@7.1.2 |
| MIT | 5 | @types/nodemailer@8.0.2, @types/react-dom@19.3.0, @types/react@19.3.4, csstype@3.2.4, prettier@3.10.3 |
| MPL-2.0 | 2 | @axe-core/playwright@4.14.1, axe-core@4.14.1 |

### Programs that run beside the app

| Program | Licence | What it does here | Image |
| --- | --- | --- | --- |
| Node.js 26.12.1 on Debian 13 | [MIT](https://github.com/nodejs/node/blob/main/LICENSE) | Base of the app and the worker. The keeper takes the program and Debian's libatomic from it | `node:26.12.1-trixie-slim` |
| PostgreSQL 18.7 on Debian 13 | [PostgreSQL](https://www.postgresql.org/about/licence/) | Main database, and base of the keeper, which adds the client tools of PostgreSQL 16 | `postgres:18.7` |
| rclone 1.76.1 | [MIT](https://github.com/rclone/rclone/blob/master/COPYING) | One program, copied into the keeper to send backups away | `rclone/rclone` |
| SeaweedFS 4.59 on Alpine 3.25 | [Apache-2.0](https://github.com/seaweedfs/seaweedfs/blob/4.59/LICENSE) | File store | `chrislusf/seaweedfs:4.59` |
| Chatwoot Community 4.21.0 | [MIT outside its enterprise folder](https://github.com/chatwoot/chatwoot/blob/v4.21.0/LICENSE) | Message server | `chatwoot/chatwoot:v4.21.0-ce` |
| PostgreSQL 16.16 with pgvector | [PostgreSQL](https://github.com/pgvector/pgvector/blob/master/LICENSE) | Database of the message server | `pgvector/pgvector:pg16` |
| Redis 8.12.2 on Alpine 3.23 | [RSALv2, SSPLv1 or AGPLv3, to be chosen](https://github.com/redis/redis/blob/8.12.2/LICENSE.txt) | Queue of the message server, on a private network | `redis:alpine` |
| Mailpit | [MIT](https://github.com/axllent/mailpit/blob/develop/LICENSE) | Private rehearsal only | `axllent/mailpit` |
| Caddy 2.11.9 | [Apache-2.0](https://github.com/caddyserver/caddy/blob/master/LICENSE) | Private rehearsal only | `caddy:2-alpine` |

<!-- made:end -->

## Agent guidance

`.claude/skills/antislop*` contains six instruction files from [anti-slop](https://github.com/miqdadbadjuber/anti-slop) 4.1.4, commit `39f240b9d6fbc435ea77ab640dfd1b1df9dc54af`, under the [MIT licence](.claude/skills/antislop/LICENSE). Parts of the accessibility and performance references are adapted from Addy Osmani's MIT-licensed web-quality-skills. The licence copy sits beside those files. The files guide development and are not shipped in the application. `antislop-pixel`, which copies a supplied reference site, and the optional contrast server were left out because neither is used here.
