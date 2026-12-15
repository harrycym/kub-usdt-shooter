# Rift

Rift is an original Killpot arena. Its 18 reusable modules come from the free Standard edition of the [Modular SciFi MegaKit by Quaternius](https://quaternius.com/packs/modularscifimegakit.html). The included License_Standard.txt contains the CC0 1.0 dedication. The art library uses static bind poses, vertex colors and 8 compressed color textures. The client supplies the lighting, containment glass, suspended specimens, signs and skyline.

The game ships with the baked library and thumbnail. To rebuild the library, download the [Standard ZIP](https://quaternius.itch.io/modular-sci-fi-megakit), extract it, and run the following from the repository root with the project dependencies installed.

```sh
node assets-src/rift/pack.mjs "/path/to/extracted/Standard"
node --test server/test/rift.test.ts
```

The source ZIP SHA-256 is `6fae60cf5189e44dff0bd91097f094a765acc6d57d64a85a0cc0dd56e03035e3`. The GLB and WebP files belong in client/public/maps. Select Rift in the lobby or open /?map=rift. The preview route is /look.html?map=rift&view=1. Foundry remains the default. Client and server must both use the shared map registry.

The 32 by 24 metre arena has 12 spawn positions and two walkways at 2.65 metres. Each of the four stairs rises in 12 steps. Collision, bot navigation and the render use the same shared bounds. The renderer keeps a simplified hull visible until the mesh library arrives.
