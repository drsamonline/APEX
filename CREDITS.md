# Credits

## Runtime dependencies

- **three.js** — MIT — https://github.com/mrdoob/three.js
- **Rapier** (`@dimforge/rapier3d-compat`) — Apache-2.0 — https://github.com/dimforge/rapier.js
- **wasm-bindgen** — MIT / Apache-2.0 — https://github.com/wasm-bindgen/wasm-bindgen

## Build dependencies

- **Vite** — MIT — https://github.com/vitejs/vite
- **TypeScript** — Apache-2.0 — https://github.com/microsoft/TypeScript
- **puppeteer-core** — Apache-2.0 — used only by the headless smoke test

## Referenced but not yet bundled

Each is listed with its licence in [docs/REPOS.md](docs/REPOS.md). Nothing from these projects is copied into this repository.

`@three.ez/instanced-mesh`, `AskAlice/threejs-worldgen`, `CK42BB/procedural-landscapes-threejs`, `SkyeShark/SeedThree`, `dgreenheck/ez-tree`, `SkyeShark/Eanpa-Sky`, `owenyuwono/poseidon`, `Spiri0/Threejs-WebGPU-IFFT-Ocean`, `Humpalumps/Ultra-Water`, `pmndrs/postprocessing`, `ToxSam/open-source-3D-assets`, `majidmanzarpour/vibe-coding-starter-pack-3d-multiplayer`.

## Code ported from the author's own repositories

| Source | Licence | What came across |
| :--- | :--- | :--- |
| [`drsamonline/Hellgate`](https://github.com/drsamonline/Hellgate) | MIT | The WebAudio synthesiser in `src/audio/sfx.ts` — master limiter, positional panning with occlusion, breathing drone, ambient beds, and the idea that the mix carries tension. Rewritten in TypeScript with a vocabulary of footsteps and flight instead of gunfire. |

## Character

The player figure is built from primitives in `src/render/character.ts`. Its palette — skin, hair, jacket, trousers — is sampled from a photograph of the author, by quantising the portrait to five colours per region. It is a stylised figure in those colours; it is not a portrait and does not attempt a likeness.

## Assets

No third-party art is bundled. The sky dome, terrain, obstacles, player capsule and every sound are generated in code. When CC0 assets arrive in Batch 7, each source is credited here with its licence.

## Deliberately not used

`aiira-co/three-particles` — no licence file. `larvuz2/physics-character-controller-3d` — no licence file. Both are described in [docs/DECISIONS.md](docs/DECISIONS.md) D6 and [docs/REPOS.md](docs/REPOS.md).
