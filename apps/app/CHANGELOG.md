# Changelog

## [2.1.2](https://github.com/aranlucas/box/compare/v2.1.1...v2.1.2) (2027-01-01)


### Bug Fixes

* keep other members' changes when saving a box, and fix two printing faults ([#91](https://github.com/aranlucas/box/issues/91)) ([eb512aa](https://github.com/aranlucas/box/commit/eb512aab39658df809468bfa1a101bf5f6fbc62a))
* **search:** find boxes by printed bag labels ([#82](https://github.com/aranlucas/box/issues/82)) ([17f6fc9](https://github.com/aranlucas/box/commit/17f6fc9cd4efeb2e00203a7fb36fbccc364afc8d))

## [2.1.1](https://github.com/aranlucas/box/compare/v2.1.0...v2.1.1) (2026-12-26)


### Bug Fixes

* check D30 media before printing locally ([#76](https://github.com/aranlucas/box/issues/76)) ([d4b27a2](https://github.com/aranlucas/box/commit/d4b27a2041819247b536976dbf321757bad18096))

## [2.1.0](https://github.com/aranlucas/box/compare/v2.0.0...v2.1.0) (2026-12-23)


### Features

* let owners rename a house, and check everything with one local command ([#58](https://github.com/aranlucas/box/issues/58)) ([7b3f74b](https://github.com/aranlucas/box/commit/7b3f74b061e2e7da7605f2ecf7f103bae1bc5f39))

## [2.0.0](https://github.com/aranlucas/box/compare/v1.8.0...v2.0.0) (2026-12-16)


### ⚠ BREAKING CHANGES

* **android:** Release APKs are now signed with Box's production key ([#44](https://github.com/aranlucas/box/issues/44)), and Android won't update an app signed with a different key. Uninstall Box 1.8.0 or earlier before installing this release. Your boxes stay on the server; sign in again and choose your printer, label style and house.

### Features

* **auth:** use Better Auth for shared sign-in and D1 sessions ([#40](https://github.com/aranlucas/box/issues/40)) ([d79418b](https://github.com/aranlucas/box/commit/d79418be9d72653cfc36634d216a34f07b5cab73))


### Bug Fixes

* **auth:** restore fresh-checkout CI and make Android logout retryable ([#41](https://github.com/aranlucas/box/issues/41)) ([956e030](https://github.com/aranlucas/box/commit/956e03034f58d499fce3dfd10265606109483fbe))
* **auth:** restrict labels and photos to house members and verify shared ID tokens ([#38](https://github.com/aranlucas/box/issues/38)) ([d76519f](https://github.com/aranlucas/box/commit/d76519fe0b73a6bb85004ed028d11d0efa73b91b))


### Documentation

* **android:** describe how release APKs are built and signed ([#45](https://github.com/aranlucas/box/issues/45)) ([af35872](https://github.com/aranlucas/box/commit/af35872d87fb0fd8c604225f335175c18af46a18))

## [1.8.0](https://github.com/aranlucas/box/compare/v1.7.0...v1.8.0) (2026-12-16)


### Features

* label bags inside boxes and match spice-label fonts from a photo ([#34](https://github.com/aranlucas/box/issues/34)) ([e3c2b27](https://github.com/aranlucas/box/commit/e3c2b277212d1b169a22bf8d1e2033792e54e97f))


### Bug Fixes

* **app:** recover shared label status after a disconnect ([#32](https://github.com/aranlucas/box/issues/32)) ([9a67150](https://github.com/aranlucas/box/commit/9a6715043186bc30dd9a3bd8a54e7548223057ef))
* **app:** resolve React Doctor findings ([#29](https://github.com/aranlucas/box/issues/29)) ([e6cd230](https://github.com/aranlucas/box/commit/e6cd230c1e969ab8471b02f4a48e1eb99fe823bb))
* keep the house name visible during entry ([#27](https://github.com/aranlucas/box/issues/27)) ([359f499](https://github.com/aranlucas/box/commit/359f4997a3ef5c59cf1bb72a58c3b22afdcb7827))

## [1.7.0](https://github.com/aranlucas/box/compare/v1.6.0...v1.7.0) (2026-11-19)


### Features

* **app:** rebrand as Box ([4feff09](https://github.com/aranlucas/box/commit/4feff094e3926a8cb649f190b937412d3d3621dc))

## [1.6.0](https://github.com/aranlucas/box/compare/v1.5.1...v1.6.0) (2026-11-19)


### Features

* **app:** browse box photos in a gallery ([#24](https://github.com/aranlucas/box/issues/24)) ([6a85de6](https://github.com/aranlucas/box/commit/6a85de6e93836f136bc51fe098af6ab5e22c0cf9))


### Bug Fixes

* **app:** centre the Boxes list in the page column on web ([#22](https://github.com/aranlucas/box/issues/22)) ([9a9a3a8](https://github.com/aranlucas/box/commit/9a9a3a86e205097649ab47613eb00afd4ee72131))

## [1.5.1](https://github.com/aranlucas/box/compare/v1.5.0...v1.5.1) (2026-11-19)


### Bug Fixes

* **app:** speed up lists and preference storage ([#17](https://github.com/aranlucas/box/issues/17)) ([c3d6df5](https://github.com/aranlucas/box/commit/c3d6df5e40507f6c58a3d943464f1303b2b846f9))

## [1.5.0](https://github.com/aranlucas/box/compare/v1.4.1...v1.5.0) (2026-11-19)


### Features

* **app:** keyboard-aware Android forms and FlashList; add CI and Release Please releases ([#15](https://github.com/aranlucas/box/issues/15)) ([260001e](https://github.com/aranlucas/box/commit/260001e168f644e3a848ed564415c085d161ae14))
* **printer:** check label media before printing ([#10](https://github.com/aranlucas/box/issues/10)) ([70fbb6e](https://github.com/aranlucas/box/commit/70fbb6eb2157a99d9588a9e58624e93f714dd98f))


### Bug Fixes

* **app:** default native requests to the Worker URL ([#9](https://github.com/aranlucas/box/issues/9)) ([0507fdc](https://github.com/aranlucas/box/commit/0507fdc6d65956d8b8bb05afab53f1e970418c5c))
