# Hollow Wake 2.0: how to get that look

A space horror game for the browser that [TokenGremlin](https://x.com/TokenGremlin/status/2132350678731215344) published on December 14, made with GPT-6.3 Astra and two prompts. Iñaki and Kevin want to mix that way of working with what was already planned in [GAMES.md](GAMES.md).

[Play it](https://hollow-wake.tokengremlin.chatgpt.site/) · [The two prompts](prompts/hollow-wake-original.md) · [Technical report](https://x.com/TokenGremlin/status/2132351489318289583)

## Where each part comes from

**Hollow Wake shows how to make what players see. It does not solve what the brief scores.** So:

| Part | Where it comes from |
|---|---|
| Look: map, weapon, light, fog, effects and sound | The Hollow Wake method, with GPT-6.3 Astra |
| How it plays: first person, shooting, bots and phone | Ours, from scratch |
| Lobby, market and end of match | Mini Royale, kept simple |
| Kills on KUB, skins with USDT and rooms with several players | Ours |
| Characters and cover | Higgsfield |

The first two parts move at the same time and meet in `manifest.json`: until the nice version arrives, you play with grey dummies.

## What we take

- **Two prompts with different jobs.** The first one builds and the second one only improves what already works.
- **The AI makes the models with Python scripts in Blender.** It uses no Higgsfield credits, and repeating is changing the script.
- **The AI looks at what it makes.** The prompt forces it to render, inspect and correct in a loop.
- **Sound is generated in the browser**, with no files: shots, steps, machines and ambience.
- **Quality levels.** The lowest one removes reflections, lowers the resolution and reduces the fog. That is where the phone starts.
- **Automatic players** that run through the match and report if something breaks.
- **The look:** worn metal, white lights, fog and light segments on the armor. It fits the interior of The Forge Arena, with more light so rivals can be seen.

## What it lacks to be Killpot

| Hollow Wake | Killpot needs |
|---|---|
| One player, no server | Rooms, with kills decided by the server |
| A computer with a good graphics card. Its author says phones are not supported | Opening and playing on a phone |
| Keyboard and mouse | Touch controls too |
| Third person | First person, with the weapon and hands very close |
| Enemies that attack up close, at fixed moments | Rivals that shoot and move around the room |
| Seven zones of 24 meters | One small arena |
| Nothing on chain | KUB and USDT |

Its prompts also ask to put realism above development time. With a 17:40 deadline we have to say the opposite.

## What was tested on December 15

- It opens without errors on a computer, in 8 seconds, and downloads 17 MB.
- On an **emulated** phone it also opens and looks good, but it cannot be played: there are no touch buttons.
- We did not play a full match or see the enemies.

According to its author: 45 minutes in total (25 for the first prompt and 20 for the second), with the model on Ultra, from ChatGPT Work and not from Codex, and 8% of the quota. In the replies, someone says that on High it goes wrong three times out of four.

## How our prompts differ

The Killpot ones are [build](prompts/3-look-build.md) and [refine](prompts/5-look-refine.md). They keep as much of the original text as possible. What changes:

| In the originals | In ours |
|---|---|
| "Third-person survival horror" | First person arena shooter |
| Colossal ship | Two halls, a corridor and a bridge |
| The whole game | Only visuals and sound. They do not touch network, rules or chain |
| Extreme detail | The triangle and size limits in [ASSETS.md](ASSETS.md), and a quality level for phones |
| "Over development time" | A deadline, and something that works before improving it |
| One HTML with everything inside | `.glb` files with their line in `manifest.json` |

## Split with Higgsfield

Decided by Iñaki on December 15. Kevin runs both:

- **GPT-6.3 Astra:** the weapon with gloves, the same weapon alone, the gold skin, the map, the light, the effects and the sound.
- **Higgsfield:** the characters, which come with skeleton and animation, and the cover.

**Plan B, only if it fails:** if the map does not look right inside the game at 14:15, Iñaki and Kevin decide whether to build it with the free pieces in [ASSETS.md](ASSETS.md). If the weapon fails, it goes to Higgsfield.
