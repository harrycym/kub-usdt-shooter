# 5. The look, second pass

**Who:** the same GPT-6.3 Astra conversation. **When:** around 14:15, only if the first pass already shows inside the game. **Ends:** 15:30.

This is the [second Hollow Wake prompt](hollow-wake-original.md), turned into Killpot.

```text
Perform an uncompromising AAA production-quality refinement of the existing look and sound of Killpot. Preserve its foundations, but dramatically elevate every visual, auditory, and physical aspect. Build nothing new and break nothing. You have until 15:30.

Run git pull --rebase origin main and play a real match, on desktop and on an emulated phone at 844x390. Take screenshots from the eight spawn points, the bridge, the corridor, next to the pot and while shooting. Look at them as a harsh critic who wants to prove this is a browser game, and write down the ten most visible flaws, ordered by how much screen they take and not by how easy they are. Then fix them one by one, in this order of attention:

1. The weapon and the gloves. Rebuild whatever looks procedural: intricate geometry, segmented armor, worn edges, believable fingers, and fluid, physically convincing recoil and reload. Eliminate all cartoonish, procedural-looking, or artificial-looking elements.
2. Light and the pot. Push the atmosphere through piercing white industrial lights, volumetric light scattering, wet surfaces, environmental reflections and cinematic color grading, with the amber hologram as the strongest thing in the room. Never through darkness on the routes: this is a shooter.
3. Walls and floor at eye level. Micro-surface imperfections, grime, leaks, scratches, stencils and cables where the eye lands.
4. Sound. Overhaul spatial audio with metallic reverberation, distant machinery, footsteps, environmental ambience, and visceral combat feedback. The shot, the hit and the kill must feel good with your eyes closed.
5. Everything else.

Use Blender, Three.js, custom shaders and all available computational resources. Generate everything from scratch.

After each fix, take the same screenshot before and after. If the difference is not visible at a glance, or it got worse, undo it. Check that a rival stands out from the background at every point, in the shade and on the phone. If in doubt, add light behind them.

Continuously render, visually inspect, test, and refine the actual game until it approaches the production quality of Dead Space (2023). Prioritize photorealism, artistic coherence, physical realism, and immersion. Do not settle for anything resembling an indie prototype.

Limits, which win over everything above: do not change measurements, collisions, file names or the Look interface. Stay under 150,000 triangles, 100 draw calls and 10 MB, measure them again and log them. If something is not clearly better at 15:15, keep the previous version.

Push each improvement on its own, with the commit in English. When you finish, leave the five best images at 1920x1080 in submission/screenshots/ and tell your human, in Spanish, what changed and what you measured.
```
