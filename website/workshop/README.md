# Workshop

Makes everything the website shows. Needs Node 20.11 or later, Python with Pillow and NumPy, and Chrome.

```powershell
npm install
node download.mjs                        # the free scans, into downloads/
python fabric.py out                     # the hub's fabric       -> out/tex
python textures.py downloads out/tex     # all other textures     -> out/tex
python photos.py downloads out           # photographs for the monitor and the wallpaper -> out/photos
python room.py downloads ../public/textures/room.webp   # the room that glass and metal mirror
(cd ..; node tests/pictures.mjs)         # pictures of the hub   -> ../public/textures
(cd ..; node tests/window.mjs monitor)   # the app and this website, for the monitor -> out (needs a build)
node screens.mjs                         # pictures of the monitor -> ../public/textures
node pack.mjs                            # shapes and textures    -> out/raw
node bake.mjs                            # light and shadows, desktop set -> ../public (90 s)
node bake.mjs phone                      # the lighter set for phones     -> ../public (40 s)
node check.mjs                           # checks both sets; "faults" has to be empty
node look.mjs                            # photographs them       -> out/looks
node measure.mjs                         # speed on each graphics card of this PC
```

`node bake.mjs draft` is a quick look after a change.

| File | What is in it |
|---|---|
| `models/*.js` | The shapes, in metres. The desk's surface is at y = 0. `setup.js` says where everything stands, `backdrop.js` is the wall with its lamps, `devices.js` the sideboard with the other screens (their order and sizes are in `../experience/row.js`) |
| `materials.js` | Every surface with its textures and their real size |
| `textures.py`, `fabric.py` | How the textures are made |
| `pack.js` | What keeps its own name for the website (`hub_screen`, `monitor_screen`, `case_fan_01` to `08`, `card_fan_1` to `3`, `wall_strip_left_1`, `sign_glow` ...). The rest is joined |
| `bake.mjs`, `rays.js` | Follows the light once and stores it in the models. The sun itself is not stored: `../experience/materials/sun.js` draws it and its shadows live |
| `../experience/materials/` | How the finished models are drawn. The website and `look.mjs` use the same files |
| `pictures/` | What the monitor shows: HubMods' own window, this website, its code, and the beginning of `docs/SCREENS.md`. Nothing on it is invented except the readings. The pictures of the hub are photographs of the website's own page (`../tests/pictures.mjs`) |
| `posters.json`, `shots.json` | Cameras and light for the pictures of `look.mjs` and `measure.mjs` |

`../reference/` has recordings of the real app. It is not in git: `deck.webm` and `display.webm` show HubMods' own page with a painted Windows screen, `panel.webm` the public demo of PhoneBox.
