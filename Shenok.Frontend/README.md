# Shenok Mobile

React Native / Expo implementation of the Persian, RTL Shenok mobile design. The app follows the Stitch project at [Shenok Stitch](https://stitch.google.com/projects/7899993151646112928) and uses the API contract in `../FrontEndInstructions.md`.

## Run locally

1. Install the dependencies with `npm install`.
2. Start the backend Aspire AppHost so the Gateway is listening on port 5080.
3. Set `EXPO_PUBLIC_API_BASE_URL` for the target device. Android emulator default is `http://10.0.2.2:5080`; iOS simulator default is `http://localhost:5080`; a physical device needs the development machine's LAN address. See `.env.example`.
4. Run `npm start`, then open the project in an Expo development build or Expo Go. Camera scanning, secure storage, and HLS behavior should be checked on a native device/simulator.

`android.usesCleartextTraffic` is enabled for local HTTP development. Use HTTPS and revisit that setting for production builds.

## Implemented flows

- Sign-in, registration, email/phone OTP confirmation, and secure session storage.
- Published page discovery and title-only search, page details, follows, and page favorites.
- Camera/gallery waveform scans and signed HLS playback, with playback progress and resume position reporting.
- Following, favorites, playlists, download-request history, profile updates, password changes, and logout.
- Limited creator tools for creating a page, uploading a voice, registering/revoking a waveform, and publishing. Existing creator drafts and packaging status cannot be fetched from the current backend.

## Stitch home screen

The home page follows the current **صفحه اصلی - شنوک** screen (`4e56356ce5044d7b965a51971cb7c66f`) imported through Stitch MCP on December 4, 2026. Original artwork and the licensed Vazirmatn regular/bold fonts are bundled locally; rendering does not require Google image or font URLs.

- `src/screens/HomeScreen.tsx` owns discovery, refresh/error/empty states, preview sheets, and the sample audio preview/mini-player.
- `src/components/home/HomeCards.tsx` provides reusable feature, category, topic, podcast, collection, and ranked-row components.
- `src/components/home/CatalogCategoryPages.tsx` provides paginated category and feed-section sheets, preserving each section's server ordering when “View all” is selected.
- `src/components/AppIcon.tsx` provides native SVG icons; `BottomDock.tsx` provides the floating navigation and scan action with safe-area spacing.
- `src/content/editorial.ts` contains the explicitly labeled editorial previews from the design. They are separate from published backend Pages and do not claim playable episodes, ratings, or personal recommendations. Category tiles use the live taxonomy when available and otherwise browse this preview collection. The search bar searches actual published page names.

Published cards, follower counts, latest, popular, trending, and editor selections come from `GET /home/feed`. Nonpersonalized recommendation results are described as popular suggestions. Live categories use `GET /categories` and paginated `GET /categories/{id}/pages`. These Discovery cards use `pageId`/`coverImageUrl`, distinct from the legacy `/pages` contract. Only a missing discovery endpoint (404/501) falls back to `/pages`; its local follower ordering is labeled as limited to the received collection. Feed failures retain a visible retry state.

When demo content is enabled, the waveform card plays a real bundled synthetic soundscape, and its mini-player reflects actual playback progress. Opening the full player or leaving Home disposes the local preview.

The design's store shortcut is represented by the existing working search shortcut in the dock. Store product details remain accessible through the existing playback notice flow; checkout is not implemented by the backend. Notifications explain their unavailable state and link to the real library.

Run `npm run web` for browser development, or the native commands above. The existing authentication and secure-storage flows are intended for native devices; browser home-screen QA can mount `MainApp` in an isolated fixture without altering the production authentication gate.

## Validate

- `npm run typecheck`
- `npm run export:android`

## Sample pages and audio

Home includes a **برای امتحان کردن شنوک** section with three sample pages: آغاز آرام, شهر بعد از باران, and یادداشت‌های باغ. Each page has original cover art, a description, and two short, bundled soundscape clips. Open a card, choose an episode, and use the regular player to test play/pause, seeking, playback speed, and replay.

The samples work offline after the app bundle is loaded. They do not create backend Pages or Voices, require a scan/unlock, or send playback progress, follows, favorites, or download requests to the server. Authentication and the published backend catalog continue to use the existing API. These samples exercise local listening and UI behavior; they do not exercise server HLS delivery.

The shelf is visible by default in development. Set `EXPO_PUBLIC_ENABLE_DEMO_CONTENT=true` in `.env` to include it in a demo/release build, or `false` to hide it. Restart Expo after changing that setting. The current local `.env` opts in so the sample cards also appear when exporting a test build.

The images and audio are generated specifically for this project, with no external media URLs. See [assets/demo/README.md](./assets/demo/README.md) and [scripts/generate-demo-assets.py](./scripts/generate-demo-assets.py) for regeneration details.

## Backend API gaps

See [BACKEND_API_GAPS.md](./BACKEND_API_GAPS.md) for Stitch-design features that cannot be backed by the current Gateway and proposed endpoint contracts.
