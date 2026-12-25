# Third-party notices

No upstream application source was vendored. The npm lockfile and [CycloneDX SBOM](docs/sbom.cdx.json) inventory the application packages. Direct dependencies use MIT, MIT-0, Apache-2.0, OFL-1.1 for the typeface, or MPL-2.0 for `web-push`, which is used unmodified. Its source is at [web-push](https://github.com/web-push-libs/web-push). Preserve the notices and licences included with the resolved npm packages when distributing them.

The optional local Chatwoot Community container is referenced by digest. Its upstream copyright and licence terms are recorded in [CHATWOOT-LICENSE.txt](docs/CHATWOOT-LICENSE.txt). The Chatwoot source licence distinguishes Community code, Enterprise code and third-party components. The application uses the documented Community HTTP surface, with no Chatwoot source modifications. A container-layer licence inventory and review of third-party, hosted, branding and commercial distribution terms are pending.

Optional SeaweedFS storage verification used an unmodified, digest-checked Apache-2.0 Windows binary. It is a development fixture service and is excluded from distribution here. The AWS SDK S3 client and CSV Parse dependency retain their upstream notices in the locked dependency inventory. [Upstream decisions](docs/REUSE.md)

The UI uses installed system fonts and contains no downloaded artwork, commercial logos, model weights, or third-party sample conversations. The included screenshots were produced from synthetic browser data. See [upstream decisions](docs/REUSE.md) for the other evaluated repositories and their revisions.

## Agent guidance

`.claude/skills/antislop*` contains six instruction files from [anti-slop](https://github.com/miqdadbadjuber/anti-slop) 4.1.4, commit `39f240b9d6fbc435ea77ab640dfd1b1df9dc54af`, under the [MIT licence](.claude/skills/antislop/LICENSE). Parts of the accessibility and performance references are adapted from Addy Osmani's MIT-licensed web-quality-skills. The licence copy sits beside those files. The files guide development and are not shipped in the application. `antislop-pixel`, which copies a supplied reference site, and the optional contrast server were left out because neither is used here.
