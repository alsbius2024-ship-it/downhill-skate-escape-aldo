# DOWNHILL: SKATE ESCAPE

A browser downhill skateboarding game built on Three.js. Everything you see and hear (terrain, road, trees, rider, cars, textures, sound, music) is generated in code at load, so there are no asset files.

- Play: open `dist/index.html` in a desktop browser with hardware acceleration on.
- Rebuild after editing `src/`: `npm install && npm run build`
- Check the physics without a browser: `npm test` (an autopilot rides the full course, then each trick and bail is scripted)

| File | What it holds |
| --- | --- |
| `src/tracks.js` | Course definitions: layout, set pieces, light and colour theme |
| `src/track.js` | Course geometry, height field, ramps, the collapse, the bridge |
| `src/physics.js` | Board dynamics, tricks, balance, crashes, the autopilot |
| `src/rider.js` | Rider and board models, poses, ragdoll |
| `src/world.js`, `src/materials.js` | Scenery, sky, light, ground and road shaders |
| `src/coast.js` | Ocean, headlands, arch bridge, rock gallery, lighthouse, village, gulls, boats |
| `src/jungle.js` | River, waterfalls, mist, cave, suspension bridge, temple ruins, tropical planting |
| `src/city.js` | Buildings, skyline, sidewalks, tunnel, street furniture, people |
| `src/entities.js` | Hazards, traffic, trail markers |
| `src/post.js`, `src/fx.js`, `src/audio.js` | Post-processing, particles, sound |
| `src/main.js` | Input, camera, modes, HUD |

Four courses are built: alpine, coast, jungle and urban. A new track is another definition in `tracks.js`: a list of `[length, turn, grade]` segments, its features and a theme. Test one with `node test/bot.mjs coast`.

People on the city crossings wait at the kerb, or stand still if they are already on the road, once the rider is about two seconds away.
