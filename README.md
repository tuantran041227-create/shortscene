# ShortScene

**One scene. Play it as a game. Export it as a short.**

ShortScene is a free, open-source browser studio for people who make both games and short-form videos. Write dialogue beats, add player choices, preview an animated 9:16 scene, then export:

- 🎮 a standalone playable HTML game (custom images and effects embedded)
- 🎬 a vertical 1080×1920 WebM short for TikTok, YouTube Shorts or Facebook Reels, recorded at up to 60 FPS
- 🎬 MP4 1080×1920 where the browser's MediaRecorder supports `video/mp4` (the button disables itself elsewhere — use WebM there)
- 🧩 scene JSON for your own engine or pipeline
- 🖼 a 1080×1920 poster PNG
- 👾 a character sprite sheet
- 🔊 auto voice-over (browser SpeechSynthesis, Vietnamese voices preferred) with approximate mouth-flap lip-sync in the studio and the HTML player
- 🧊 GLB/GLTF character preview (three.js from CDN; small GLB stored in the scene, GLTF session-only)
- 🎮 a Godot 4 pack (.zip: project + scene.json + branching player)
- 🎬 a Blender Python script that rebuilds the scene as a vertical shot
- 🤖 script-to-scene drafting: offline rule-based builder (no key), a copy-paste prompt for ChatGPT/Gemini/Claude, JSON import with auto-repair + preview + undo, and an optional OpenAI-compatible API call with your own key

The studio UI is Vietnamese by default with an EN toggle. No account. No upload. No build step. Your project autosaves in your browser.

## Try it

Open the GitHub Pages demo after it is enabled, or run locally:

```bash
git clone https://github.com/tuantran041227-create/shortscene.git
cd shortscene
python3 -m http.server 4173
```

Then visit <http://localhost:4173>.

## Who is it for?

- Indie devs prototyping RPG, visual-novel and adventure cutscenes
- Pixel-story creators making Shorts, Reels and TikTok episodes
- Teachers turning dialogue and quizzes into playable scenes
- Creators testing hooks, choices and endings before full production
- Anyone who wants a shareable mini-game without installing an engine

## How it works

1. Pick a template or write your own beats.
2. Give each beat a speaker, dialogue, action and duration. Optionally upload your own character/background images (PNG/WebP/JPG), set character image scale/flip/offset, and pick per-beat motion, camera, lighting and VFX presets.
3. Add two choices when the viewer/player should decide. Choice buttons and the choice result are drawn on the canvas itself, so they appear in the exported video too.
4. Branch the story: point each choice at a different beat, then let the branches converge again (see below).
5. Playtest with HP and score.
6. Export JSON, playable HTML, poster, sprite sheet or 1080×1920 video. The standalone HTML game uses the exact same renderer as the studio preview — same theme, custom images, motion/camera/lighting/VFX, action animation, choices, results and branches.

Phase 3 drafting, honestly: the offline builder is rule-based, not an AI model — it splits dialogue (`Name: line` or quoted lines), creates characters, and picks motion/camera/lighting/VFX from keywords, so it is fast and free but not creative. Real AI drafting needs either the copy-paste prompt path (free with any AI chat you already use) or your own OpenAI-compatible API key; quality then depends on that model, and API calls may cost quota/money with your provider. Your key is kept only in `sessionStorage` for the tab session, is sent only in the Authorization header to the base URL you enter, and is stripped from scenes/exports. Pasted AI JSON is auto-repaired where safe (missing/duplicate ids, undeclared speakers, broken `next` targets) and previewed before it replaces your scene, with Undo after applying.

Honest limits: voice-over uses the voices installed on the viewer's device/browser and lip-sync is an estimated syllable rhythm, not phoneme-accurate; SpeechSynthesis audio cannot be recorded into the exported WebM/MP4 (the mouth still moves in the video). The 3D preview loads three.js from a CDN, so it needs network once; model files are processed locally. Custom images are embedded as data URLs inside the scene, so keep each under ~1.8 MB and the whole project within the browser's ~5 MB local-storage budget. Video is requested at 60 FPS, but the real frame rate depends on the browser and device; MP4 recording only works where MediaRecorder supports it.

Keyboard: `Space` play/pause, `1`/`2` choose, `R` restart. You can also click the choice buttons drawn on the stage.

## Scene format

Scenes are plain JSON, so they are easy to version, generate with scripts/AI, or import into another engine:

```json
{
  "title": "The Moon Gate",
  "theme": "night",
  "characters": [
    { "id": "mira", "name": "Mira", "emoji": "🧙", "color": "#8b5cf6", "side": "left" },
    { "id": "bram", "name": "Bram", "emoji": "🛡️", "color": "#f59e0b", "side": "right" }
  ],
  "beats": [
    {
      "id": "shadow",
      "speaker": "mira",
      "text": "A shadow blocks the bridge. What do we do?",
      "action": "idle",
      "duration": 3,
      "choices": [
        { "label": "Cast Moonlight", "result": "The shadow melts into fireflies.", "score": 20, "hp": 0, "next": "fireflies" },
        { "label": "Charge through", "result": "You cross, but take damage.", "score": 10, "hp": -15, "next": "bite" }
      ]
    },
    { "id": "fireflies", "speaker": "bram", "text": "The bridge lights itself for us.", "action": "heal", "duration": 2.4, "next": "ending" },
    { "id": "bite", "speaker": "bram", "text": "My shield has teeth marks. Worth it.", "action": "shake", "duration": 2.4, "next": "ending" },
    { "id": "ending", "speaker": "bram", "text": "We made it.", "action": "heal", "duration": 2.6 }
  ]
}
```

Phase 1 fields (all optional, old scenes keep working):

- `scene.backgroundImage` and `beat.backgroundImage`: PNG/WebP/JPG data URL; the beat one wins.
- `character.image`, `character.imageScale` (0.2–3), `character.flip`, `character.offsetX`/`offsetY`.
- `beat.motion`: `none | enter-left | enter-right | hop | shake | zoom-in | fade-in`, with `beat.motionDuration` in seconds.
- `beat.camera`: `none | pan-left | pan-right | zoom-in | zoom-out | shake`.
- `beat.lighting`: `none | day | sunset | night | dark`.
- `beat.vfx`: `none | rain | snow | sparks | flash` (deterministic particles).

Phase 2 fields (all optional):

- `scene.voice`: `{enabled, lang, voiceURI, rate, pitch, readCaption}` for SpeechSynthesis voice-over; `beat.caption` is read when a beat has no dialogue text.
- `character.mouthX`/`mouthY`: mouth overlay position for lip-sync (default character and custom image).
- `character.model`: `{name, format: "glb"|"gltf", sessionOnly, dataUrl, scale, rotationY}`. Small GLB (< ~1.8 MB) is stored as a data URL; GLTF with external files is preview-only for the session. The HTML/Godot/Blender exports do not embed the model binary — use the preview snapshot button to bake a 2D character image.

Branching rules:

- Every beat can carry an `id`. A choice with `"next": "<beatId>"` jumps to that beat; `"next": null` ends the scene.
- A beat itself can also carry `next`, which is how two branches converge on one ending.
- Without any `next`, playback simply falls through to the following beat — scenes written before branching existed keep working unchanged.
- In the editor, use **Beat id**, **Then go to** and each choice's **Then go to (branch)** dropdowns. Validation flags duplicate beat ids and branch targets that do not exist.

See [`examples/`](examples/) for RPG (branching), horror and explainer templates.

## Development

```bash
npm test
npm start
```

The app uses vanilla HTML/CSS/JavaScript and Canvas, with no build step:

- [`app.js`](app.js) — scene editor and playback wiring.
- [`src/i18n.js`](src/i18n.js) — Vietnamese/English UI strings (Vietnamese default).
- [`src/scene.js`](src/scene.js) — scene model, validation and branch resolution; no dependencies, reusable in Node or another web project.
- [`src/render.js`](src/render.js) — the shared canvas renderer (themes, custom images, motion/camera/lighting/VFX, character action animation, on-canvas choice/result overlays) used by the preview, 1080×1920 video recording and standalone HTML export.
- [`src/script-ai.js`](src/script-ai.js) — Phase 3 drafting: offline rule-based script parser, external-AI prompt builder, JSON extraction/auto-repair, undo stack, OpenAI-compatible request builder (key only in the Authorization header).
- [`src/voice.js`](src/voice.js) — SpeechSynthesis voice picking + deterministic mouth-flap timing.
- [`src/model3d.js`](src/model3d.js) — lazy three.js (CDN) GLB/GLTF preview with drag-rotate/zoom and PNG snapshot.
- [`src/engine-export.js`](src/engine-export.js) — Godot 4 pack (store-only ZIP writer included) and Blender Python script generators.
- [`src/export.js`](src/export.js) — JSON, standalone HTML, 1080×1920 poster, sprite sheet and WebM/MP4 (where supported) exporters. The standalone HTML embeds the same renderer functions, so the exported game looks and branches exactly like the preview.

## Roadmap

- [x] Upload custom character/background images
- [x] Branching choices with `next: beatId`
- [x] Motion/camera/lighting/VFX presets per beat
- [x] 1080×1920 video export (WebM; MP4 where the browser supports it)
- [x] Vietnamese UI with English toggle
- [ ] Visual beat-graph editor
- [x] Voice-over (SpeechSynthesis) + approximate lip-sync
- [ ] SRT export
- [x] GLB/GLTF preview, Godot 4 pack + Blender script export
- [ ] Unity importer
- [x] AI script-to-scene drafting (offline rule-based + prompt export + optional own-key API)
- [ ] Caption safe-zone presets
- [ ] Template gallery contributed by the community

## Contributing

Templates, themes, exporters, translations and accessibility fixes are especially welcome. Please run `npm test` before opening a pull request. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. See [LICENSE](LICENSE).

---

## Tiếng Việt

ShortScene là studio miễn phí chạy trên trình duyệt để biến một kịch bản JSON thành **cutscene game chơi được** và **video dọc 1080×1920**. Giao diện tiếng Việt mặc định (có nút EN). Viết thoại, tải nhân vật/bối cảnh riêng (PNG/WebP/JPG, chỉnh độ lớn/lật/vị trí), chọn chuyển động/camera/ánh sáng/VFX cho từng nhịp, thêm lựa chọn rẽ nhánh cho người xem/người chơi, test HP/điểm, rồi xuất JSON, HTML game chơi được, poster 1080×1920, sprite sheet hoặc video WebM/MP4.

Phase 2: lồng tiếng tự động bằng giọng của máy (ưu tiên tiếng Việt), miệng nhấp theo nhịp ước lượng — giọng này không ghi vào video WebM/MP4 xuất ra. Xem trước model GLB/GLTF 3D (GLB nhỏ lưu trong cảnh, GLTF chỉ xem trong phiên; cần mạng tải three.js từ CDN). Xuất gói Godot 4 (.zip) và script Blender (.py). Giới hạn thật: ảnh riêng được nhúng thẳng vào cảnh nên mỗi ảnh nên dưới ~1,8 MB và cả dự án vừa khoảng 5 MB bộ nhớ trình duyệt. Video yêu cầu tối đa 60 FPS nhưng FPS thật tùy trình duyệt/máy; MP4 chỉ ghi được ở trình duyệt hỗ trợ `video/mp4`, nơi khác nút MP4 tự tắt và hãy dùng WebM. Không cần tài khoản, không upload dự án lên máy chủ.

Phase 3: panel **AI dựng từ kịch bản** có 3 đường. (1) Dựng offline ngay trên máy, 0 đồng, không cần key — nhưng đây là rule-based (chia thoại theo `Tên: ...`/dấu ngoặc kép, tạo nhân vật, chọn chuyển động/camera/ánh sáng/VFX theo từ khóa, thêm lựa chọn rẽ nhánh), không phải AI thật nên không sáng tạo bằng model. (2) Tạo prompt kèm schema cảnh để dán sang ChatGPT/Gemini/Claude, rồi dán JSON trả về: app tự bóc code fence, sửa lỗi thường gặp (thiếu/trùng id, người nói chưa khai, `next` sai), xem trước số nhịp/nhân vật/lựa chọn rồi mới áp dụng, có Hoàn tác. (3) Tùy chọn dùng API key OpenAI-compatible của riêng bạn: key chỉ giữ trong phiên trình duyệt (sessionStorage), không lưu lâu dài, không đưa vào cảnh/file xuất; chất lượng phụ thuộc model và gọi API có thể tốn quota/tiền theo nhà cung cấp của bạn.
