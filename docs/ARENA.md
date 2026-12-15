# The arena

Original Killpot layout: two equal halls, mirrored, joined by three paths. Every part uses it as it is, so the map, the collisions and the bots fit together without waiting for each other.

![Layout seen from above](arena.png)

- **Three paths:** a low corridor, the center with the pot and a bridge 3 meters up. There is always another way in.
- **The pot in the middle.** It is the first thing you see and where everyone crosses.
- **You walk up** a staircase in each hall, with no forced jumps. That matters on a phone.

Checked on the layout before building anything: the eight spawn points are free, and you can walk to all of them, to the bridge, to the corridor and to both sides of the pot.

## Measurements

Everything in meters. `x` goes from side to side, `z` from top to bottom in the drawing, `y` is the height. The floor is at `y = 0` and the origin is at the pot.

Each box goes from minimum to maximum. **Mirror:** there is an identical one with `x` changed to `-x`.

| Box | x | y | z | Mirror |
|---|---|---|---|---|
| `west_wall` | -18.5 to -18 | 0 to 7 | -9.5 to 9.5 | Yes |
| `north_wall` | -18 to 18 | 0 to 7 | -9.5 to -9 | |
| `south_wall` | -18 to 18 | 0 to 7 | 9 to 9.5 | |
| `north_block` | -4 to 4 | 0 to 7 | -5 to -2.5 | |
| `south_block` | -4 to 4 | 0 to 7 | 2.5 to 5 | |
| `bridge` | -4 to 4 | 0 to 3 | 5 to 9 | |
| `corridor_ceiling` | -4 to 4 | 3.2 to 7 | -9 to -5 | |
| `center_ceiling` | -4 to 4 | 4.5 to 7 | -2.5 to 2.5 | |
| `catwalk` | -18 to -4 | 2.7 to 3 | 6 to 9 | Yes |
| `railing_1` | -14 to -10 | 3 to 4 | 5.9 to 6 | Yes |
| `railing_2` | -8 to -4 | 3 to 4 | 5.9 to 6 | Yes |
| `center_crate` | -12.5 to -10.5 | 0 to 1.3 | -1 to 1 | Yes |
| `pillar` | -9 to -8 | 0 to 7 | -5.5 to -4.5 | Yes |
| `container` | -16.5 to -13.5 | 0 to 2.6 | -7 to -5.5 | Yes |
| `south_crate` | -7.5 to -6 | 0 to 1.3 | 2.5 to 4 | Yes |
| `pot` | -1 to 1 | 0 to 2.4 | -1 to 1 | |

**Stairs**, also mirrored: 12 steps at `x` from -18 to -16. Step `i`, from 1 to 12, goes from `y` 0 to `0.25 * i`, and from `z` `1.2 + 0.4 * (i - 1)` to `1.6 + 0.4 * (i - 1)`.

That makes 48 boxes counting the mirrors. Plus a ceiling at 7 meters over everything.

**Spawn points**, `(x, y, z)`:

| | Hall A | | Hall B |
|---|---|---|---|
| 1 | (-16.5, 0, -3) | 5 | (16.5, 0, -3) |
| 2 | (-15, 0, -8) | 6 | (15, 0, -8) |
| 3 | (-6, 0, 7.5) | 7 | (6, 0, 7.5) |
| 4 | (-12, 3, 7.5) | 8 | (12, 3, 7.5) |

Some see each other (2 and 6 through the corridor, 4 and 8 over the bridge). That is why the server picks the one farthest from the rivals, and whoever spawns has 1.5 seconds of protection.

**Player:** radius 0.4, height 1.8, eyes at 1.6. Walks up steps of up to 0.35 and jumps 1.1.

## If something has to change

The boxes win over what you see. The nice map can have relief, pipes or cables of up to 10 centimeters, but nothing that looks like cover and is not. If a measurement does not work when playing, change it here and in `shared/`, and say so.
