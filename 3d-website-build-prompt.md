# Build prompt: scroll-driven 3D launch site for {{APP_NAME}}

You are a senior creative developer who specialises in real-time 3D product pages. Build a production-ready launch website for my app. The page is one continuous 3D film controlled by scroll: a high-end computer setup, a small smart display (the "hub") sitting under the monitor, and a camera that dives into the hub to tour the app's three tabs: **Deck**, **Display** and **Panel**. It ends on a download button.

---

## 1. Project facts

I fill these in. Treat them as the only source of truth about the product.

| Field | Value |
|---|---|
| App name | {{APP_NAME}} |
| One-line description | {{WHAT_THE_APP_DOES_IN_ONE_SENTENCE}} |
| Hub device | 7-inch smart display, 1024 x 600 screen, same proportions as a Nest Hub (2nd gen) |
| **Deck** tab does | {{DECK, e.g. grid of shortcut buttons that launch apps and actions on the PC}} |
| **Display** tab does | {{DISPLAY, e.g. full-screen glanceable view such as clock or media}} |
| **Panel** tab does | {{PANEL, e.g. live PC stats: temperatures, CPU and GPU usage}} |
| Real screenshots of the tabs | `/reference/deck.png`, `/reference/display.png`, `/reference/panel.png` |
| Download file or release URL | {{DOWNLOAD_URL}} |
| Version, file size, supported OS | {{VERSION}}, {{SIZE}}, {{OS}} |
| App source code, if available | {{REPO_PATH_OR_URL}} |

**If a value is still in `{{ }}`:** look for it in the repo and screenshots first. Then ask me for everything missing in one message. If I tell you to continue anyway, use the example shown, mark it `TODO` in `content/site.ts`, and list it at the end.

**Never invent** user counts, reviews, ratings, awards, benchmarks, compatibility or features.

## 2. Files and references

**Attached files. Read both completely before planning.**
- `DESIGN.md`: the visual system (type scale, colour, spacing, radii, components) based on the Apple TV 4K page.
- `SKILL.md`: how to apply that system.

**Screen recordings. Watch them fully before planning.**
- `/reference/app-demo.mp4`: my real app running on the hub. This is the source of truth for how Deck, Display and Panel look, behave and move. If it disagrees with an example in this prompt, follow the video.
- `/reference/site-motion.mp4` (if provided): the reference sites being scrolled. Use it for pacing, camera feel and transitions only, not for content.

If you cannot play video, extract frames with ffmpeg (about 2 per second, and 10 per second around transitions) and study those. In Phase 1, list what you saw with timestamps: each screen, each interaction and each transition. Tell me about anything unclear instead of guessing.

Rebuild the app's interface from the recording for the 3D screens and the "Try it yourself" demo. Do not simply play the raw recording on the hub, because it cannot follow scroll, morph or be clicked. Short, compressed clips may be used only for content that is itself video. Blur or replace any personal information visible in the recording.

If the attached files conflict with this prompt, `DESIGN.md` wins on visual style and this prompt wins on structure, story, motion and performance.

**Reference sites. Open them in a browser and scroll slowly through both if you can.**

1. https://exhibition.ofhorse.se is the reference for **structure and 3D storytelling**. Take these ideas:
   - One persistent 3D subject that the whole page revolves around
   - A percentage loader that opens into the scene
   - Numbered chapters (`00 / Interaction`, `01 / Arena Care`) with previous and next controls
   - An overview chapter that introduces every feature, then one chapter per feature
   - Very little text per chapter: a small label, a short heading, one sentence
   - Optional "tap to learn more" detail, so the main scroll stays clean
2. https://www.apple.com/in/apple-tv-4k/ is the reference for **polish and product presentation**. Take these ideas:
   - Slim sticky local nav with the product name on the left and one main button on the right
   - A small eyebrow label above a large, confident headline
   - One hardware frame that is reused while the content on its screen changes
   - Calm backgrounds, large product, generous empty space

Use the techniques only. Do not copy their code, images, 3D models, text, logos or licensed fonts. If `DESIGN.md` names SF Pro, use the system font stack with Inter as the web fallback.

**Technique reading:**
- https://tympanus.net/codrops/2025/11/19/how-to-build-cinematic-3d-scroll-experiences-with-gsap/
- https://tympanus.net/codrops/2026/07/07/building-a-scroll-driven-3d-gallery-using-a-blender-camera-path-with-three-js-and-gsap/
- https://tympanus.net/codrops/2026/07/15/the-architecture-behind-trionn-coordinating-gsap-three-js-lenis-and-web-audio/

If your environment supports skills, look for and use ones covering frontend design, Three.js / React Three Fiber, GSAP and web performance.

## 3. The core idea

**The hub is the hero, and the PC is its world.** Everything that happens on the hub has a visible effect on the setup behind it. Press a tile on the hub and the monitor reacts. Load rises on the PC and the hub's readings climb. This cause and effect is what the visitor should remember.

**Signature moment:** the app's interface lifts off the hub's glass as real 3D tiles. Those same tiles then *morph* between the three tabs: Deck's key grid flows together into Display's single surface, which splits into Panel's readings. They must be the same objects changing shape, not three layouts fading in and out.

Spend the most effort here. Keep everything around it quiet.

## 4. Site navigation

Sticky, translucent local nav:

`{{APP_NAME}}` | Overview | Deck | Display | Panel | How it works | **Download**

- Each item scrolls smoothly to its chapter, and the active item follows the scroll position.
- The Download button is visible at all times.
- A small chapter indicator (`05 / Deck`) with previous and next buttons sits at the edge of the screen.
- On mobile: app name, Download button and a menu.

## 5. Scroll storyboard

One fixed full-screen canvas with HTML text above it. Units are metres, with the desk surface at y = 0. Camera values are starting points, so tune them by eye.

| # | Chapter | Scroll length | Camera | What happens |
|---|---|---|---|---|
| 00 | Arrival | 120vh | Front, wide. `(0, 0.42, 1.9)` looking at `(0, 0.26, 0)`, FOV 28 | Loader opens into the setup. The hub's screen wakes first, then the monitor. Headline and Download button. |
| 01 | The setup | 130vh | Slow arc to three-quarter view, about `(1.15, 0.55, 1.25)` | Light moves across the monitor, PC case, keyboard and mouse. It settles so the hub draws the eye. |
| 02 | Before / After | 200vh | Returns to front, `(0, 0.35, 1.45)` | A vertical divider wipes across the 3D scene. See section 6. |
| 03 | The dive | 180vh | Pushes in from the desk to the hub until its screen faces the camera squarely and fills about 60% of the width | Background falls out of focus and the room light dims. This is the biggest camera move on the page. |
| 04 | Three tabs | 80vh | Holds | Deck, Display and Panel are introduced together, each with one line. |
| 05 | **Deck** | 220vh | Slight tilt so tile depth is visible | Demo tour, section 7 |
| 06 | **Display** | 220vh | Square on, then slightly back | Demo tour, section 7 |
| 07 | **Panel** | 220vh | Low angle with the PC case visible behind | Demo tour, section 7 |
| 08 | Try it yourself | 100vh | Holds square on | Scroll animation rests. The hub becomes a real, clickable demo. |
| 09 | How it works | 150vh | Pulls out sideways to show PC and hub together | A line of light travels between PC and hub. Three real setup steps appear, taken from the app's documentation. |
| 10 | Download | 130vh | Back to the opening shot, now fully alive | Final headline and large Download button. |
| 11 | Details | Normal page | No 3D | Requirements, FAQ, release notes, footer. |

**Rules for the whole sequence**
- The camera follows one continuous path. No cuts and no jumps between chapters.
- Every chapter has a resting zone, roughly its middle third, where the camera nearly stops so the text can be read.
- Scrolling backwards plays everything in reverse perfectly.
- Only one important thing moves at a time. If the camera moves, the text rests.
- Never hijack the scroll. The scrollbar, keyboard, trackpad and touch must all behave normally.

## 6. Before / After

Same camera and same desk, in two states:

- **Before:** the monitor is crowded with overlapping windows and small monitoring overlays, the hub is idle, and the light is flat.
- **After:** the monitor shows one clean full-screen window, the hub runs {{APP_NAME}}, and the light is warm and shaped.

Adjust the "before" state to the real problem the app solves.

**Implementation:** render the scene twice per frame with the same camera, using the renderer's scissor test on each side of the divider, so it is real 3D and not two images. Scroll moves the divider from right to left. When it comes to rest, the visitor can drag it by mouse, touch or arrow keys. Render both sides only while this chapter is on screen.

## 7. Demo tour of the three tabs

Each tab chapter has three beats, with one short caption per beat.

**Deck**
1. Tiles rise out of the glass as thin 3D keys with soft shadows.
2. One key presses down, and the matching app opens on the monitor behind it.
3. The keys flip in a wave to show a second page of shortcuts.

**Display**
1. Deck's keys flow together and melt into one full surface.
2. The Display view plays through its main real states.
3. The room darkens and the view adapts, showing how it looks at night.

**Panel**
1. The surface splits into separate readings.
2. The PC comes under load: case fans speed up, a soft glow builds inside the case, and the readings climb in sync.
3. Load drops and everything settles.

If a beat shows something the app cannot do, replace it with a real feature from section 1 and tell me what you changed.

**Also build**
- **Play tour button:** scrolls through chapters 04 to 07 automatically. Any wheel, touch or key input stops it immediately.
- **Learn more:** each tab has a small button that opens a detail sheet with its full feature list.
- **Try it yourself (chapter 08):** an HTML version of the app's interface with working tab switching, pressable Deck keys and simulated Panel readings, labelled "Demo data".

## 8. 3D models

| Model | Notes | Quality |
|---|---|---|
| Hub | 7-inch screen on a fabric-covered base, about 178 x 120 mm, screen leaning back slightly. No Google logo. | Highest. Seen in extreme close-up: bevelled glass edge, fabric normal map, subtle reflections |
| Monitor | 34-inch ultrawide on an arm, bottom edge about 160 mm above the desk so the hub fits below | High |
| PC case | Glass side panel, visible GPU, cooler and separate fan meshes that can spin | High |
| Keyboard and mouse | Low-profile keyboard with instanced keycaps | Medium |
| Desk, desk mat, lamp, headphones on stand, small plant | Supporting objects | Low to medium |
| App tiles | Rounded boxes made in code, instanced, able to change size, corner radius and position | Highest |

**Sourcing, in this order**
1. Model simple objects in code or with a Blender script. This covers the hub, monitor, desk, tiles and keyboard.
2. Use CC0 assets from Poly Haven or similar for materials, HDRI lighting and props.
3. Use CC-BY models only if necessary, and record author, link and licence in `CREDITS.md`.

Give every mesh a clear name such as `hub_screen`, `monitor_screen` or `case_fan_01`, so animation code can find it. If a final model is not ready, use a correctly sized placeholder and keep going.

**Look:** a realistic, premium studio. Neutral surfaces, one large soft key light, a gentle rim light, contact shadows and physically based materials. No rainbow RGB lighting.

## 9. Screens inside the 3D scene

This decides whether the site feels real, so follow it closely.

- **From a distance:** the hub and monitor screens are textures drawn from the real app screenshots or a canvas, with correct colour space and maximum anisotropy.
- **At full zoom:** swap to a real HTML interface so text is perfectly sharp and clickable. End the dive with the camera exactly perpendicular to the hub screen, project the screen's four corners to pixels, place the HTML on that rectangle, then crossfade. The visitor must not notice the swap.
- Recalculate the rectangle on resize.
- Build the interface once and share its data between the texture and HTML versions so they always match.

## 10. Motion and glass

- Camera and object movement is tied directly to scroll. Text reveals play on their own when a chapter arrives.
- Use smooth ease-in-out for the camera and quick ease-out for interface elements. No bounce or elastic effects.
- Text reveal: a short upward move with a fade, line by line. Use the same reveal everywhere.
- Use glass in three places only: the nav, caption pills and the 3D tiles. Elsewhere, use solid surfaces.
- Fake most glass with roughness, reflections and a fresnel edge. Use real transmission only on tiles in close-up, because it is expensive.
- Page tone follows the story: light studio at the start, darker during the dive and tabs, light again at Download. Text must stay readable throughout.

## 11. Tech stack

- Next.js (App Router, static export), TypeScript, Tailwind CSS
- Three.js with React Three Fiber and drei
- GSAP with ScrollTrigger and SplitText, and Lenis for smooth scrolling
- Zustand for app state, and a small post-processing setup

Use current stable versions and check that they are compatible with each other before installing.

**Architecture rules**
- `content/site.ts` holds all text, links, version and download data.
- `experience/chapters.ts` holds each chapter's scroll range, camera position, target and light values. Changing the story should mean editing this file only.
- One master timeline produces one progress value. Store it in a ref and read it inside the render loop. **Never set React state on every frame.**
- Drive Lenis from GSAP's ticker, and use `scrub: true` rather than a number, so scrolling is not smoothed twice.
- Use one canvas and one WebGL context for the whole page.
- Render on demand and pause when the canvas is off screen or the browser tab is hidden.
- Clean up timelines, geometries, materials and textures on unmount.

```
app/            layout, page, metadata
content/        site.ts
experience/     Canvas, CameraRig, Lights, chapters.ts, scenes/, models/, materials/
components/     nav, captions, before-after, demo-ui/, download, faq, fallback/
lib/            scroll, device tier, hooks
public/         models/, textures/, posters/
```

## 12. Download section

- Reads its URL, version, size and OS from `content/site.ts`.
- Shows the visitor's operating system when it is supported. If it is not, say which systems are.
- On a phone, offer "Copy link" or "Send to my PC" in place of a file they cannot use.
- If the URL is missing, show a disabled "Coming soon" button. Never ship a dead link.
- Show version, size, requirements and a release notes link in small text under the button.

## 13. Draft copy

Use this tone: short, plain and specific. Improve it once the real features are confirmed.

- **Hero:** "Your PC, at a glance." / "{{APP_NAME}} turns the small screen on your desk into part of your setup."
- **Before / After:** "Less on your monitor. More on your desk."
- **Three tabs:** "One screen. Three ways to use it."
- **Deck:** "Press it. It happens."
- **Display:** "The view you want, always on."
- **Panel:** "See what your PC is doing."
- **Try it:** "Go ahead, touch it."
- **Download:** "Put it on your desk."

## 14. Performance, mobile and accessibility

| Area | Target |
|---|---|
| Frame rate | 60 fps on a mid-range laptop, at least 30 fps on a mid-range phone |
| First view | Poster image and headline appear before the 3D loads, LCP under 2.5 s |
| 3D download | Under 5 MB for the first scene on desktop, under 2.5 MB on mobile |
| Draw calls | Under 150 per frame, excluding the Before / After chapter |
| Pixel ratio | Capped at 2 on desktop and 1.5 on mobile, reduced automatically if frames drop |

- Compress geometry with Meshopt or Draco and textures with KTX2. Load hub close-up textures after the first scene.
- Bake shadows and ambient occlusion for objects that do not move.
- The loader shows real progress and never blocks the page for more than a few seconds. After that, continue with the poster.
- **Mobile:** recompose the camera for portrait, shorten the scroll lengths, use simpler materials and place text below the hub.
- **Reduced motion:** replace camera travel with still renders and simple fades. All content must remain available.
- **No WebGL:** show a complete static version of the page using rendered images.
- Use real HTML headings and text, full keyboard access, visible focus styles and AA contrast. Mark the canvas as decorative and describe each chapter in text.
- Include page metadata, a social share image rendered from the 3D scene, and a favicon.

## 15. Avoid the generic AI look

Do not use purple or blue gradients, neon glow, floating particles, rows of identical icon cards, emoji, fake testimonials, a "trusted by" strip, oversized pill badges, or phrases such as "unleash", "elevate", "seamless" and "next-level". Every element should be there because it helps explain the app.

## 16. How to work

Work in phases. At the end of each one, run the project, look at it in a browser, fix what is wrong, then show me the result.

1. **Plan (stop here and wait for my approval).** Summarise `DESIGN.md` and both reference sites. Then give me the final chapter list, the model list with a source for each, the motion plan, the file structure, risks, and any missing facts.
2. **Grey-box.** The complete scroll journey using simple shapes: full camera path, chapter timing, nav and placeholder text. The pacing must feel right before any detail is added.
3. **Hub and tabs.** Final hub model, the texture-to-HTML swap, tile morphing and all three tab tours.
4. **World.** Final setup models, materials, lighting and Before / After.
5. **Interface.** Text, Play tour, Try it yourself, Learn more sheets, Download, FAQ and footer.
6. **Finish.** Performance, mobile, reduced motion, no-WebGL fallback, accessibility and metadata.

Do not leave empty functions, unexplained `TODO`s or "add your model here" comments. If something cannot be done, say so and offer the closest alternative.

## 17. Final checklist

Confirm each item by testing it, and report anything that fails.

- [ ] Scrolling down and back up is smooth, continuous and fully reversible
- [ ] The dive into the hub has no visible jump when the texture becomes HTML
- [ ] Deck, Display and Panel morph using the same tiles
- [ ] Actions on the hub visibly affect the PC and monitor
- [ ] Before / After works by scroll, drag, touch and keyboard
- [ ] Play tour stops as soon as the visitor interacts
- [ ] Nav links land in each chapter's resting zone
- [ ] Download works, or clearly says "Coming soon"
- [ ] Checked at 390, 768, 1440 and 2560 px wide
- [ ] Reduced motion and no-WebGL versions are complete
- [ ] Performance targets measured, with the numbers reported
- [ ] No invented claims, and `CREDITS.md` lists every third-party asset

**Start with Phase 1 now. Do not write code until I approve the plan.**
