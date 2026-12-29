/**
 * Godot 4 + Blender exporters, plus a tiny store-only ZIP writer so
 * the Godot pack downloads as one file without a zip dependency.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Store-only (no compression) ZIP. Files: [{name, content string|Uint8Array}] */
export function createZip(files) {
  const encoder = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const data = typeof file.content === "string" ? encoder.encode(file.content) : file.content;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 filenames; method 0 = stored
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);

    const header = new DataView(new ArrayBuffer(46));
    header.setUint32(0, 0x02014b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(6, 20, true);
    header.setUint16(8, 0x0800, true);
    header.setUint32(16, crc, true);
    header.setUint32(20, data.length, true);
    header.setUint32(24, data.length, true);
    header.setUint16(28, nameBytes.length, true);
    header.setUint32(42, offset, true);
    central.push(new Uint8Array(header.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const centralSize = central.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const zip = new Uint8Array(all.reduce((sum, chunk) => sum + chunk.length, 0));
  let cursor = 0;
  for (const chunk of all) { zip.set(chunk, cursor); cursor += chunk.length; }
  return zip;
}

function cleanSceneForEngine(scene) {
  const copy = JSON.parse(JSON.stringify(scene));
  for (const character of copy.characters || []) {
    // Engine packs stay light: model binaries are not embedded.
    if (character.model) delete character.model.dataUrl;
  }
  return copy;
}

const GODOT_MAIN_GD = `extends Node2D
## ShortScene cutscene player for Godot 4.
## Reads scene.json (same format as the ShortScene studio), shows
## dialogue beats, choice buttons, HP/score and next-beat branching.

var scene_data: Dictionary = {}
var beat_index: int = 0
var hp: int = 100
var score: int = 0
var answered: bool = false

var title_label: Label
var speaker_label: Label
var text_label: Label
var stats_label: Label
var result_label: Label
var choice_box: VBoxContainer
var next_button: Button

func _ready() -> void:
\tvar file := FileAccess.open("res://scene.json", FileAccess.READ)
\tif file == null:
\t\tpush_error("ShortScene: scene.json not found next to main.gd")
\t\treturn
\tscene_data = JSON.parse_string(file.get_as_text())
\t_build_ui()
\t_show_beat(0)

func _make_label(text: String, size: int, y: float) -> Label:
\tvar label := Label.new()
\tlabel.text = text
\tlabel.position = Vector2(40, y)
\tlabel.size = Vector2(1000, 120)
\tlabel.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
\tlabel.add_theme_font_size_override("font_size", size)
\tadd_child(label)
\treturn label

func _build_ui() -> void:
\tvar bg := ColorRect.new()
\tbg.color = Color(0.05, 0.07, 0.16)
\tbg.size = Vector2(1080, 1920)
\tadd_child(bg)
\ttitle_label = _make_label("", 56, 60)
\tstats_label = _make_label("", 40, 160)
\tspeaker_label = _make_label("", 44, 1150)
\ttext_label = _make_label("", 52, 1230)
\tresult_label = _make_label("", 40, 1450)
\tchoice_box = VBoxContainer.new()
\tchoice_box.position = Vector2(90, 700)
\tchoice_box.size = Vector2(900, 400)
\tchoice_box.add_theme_constant_override("separation", 24)
\tadd_child(choice_box)
\tnext_button = Button.new()
\tnext_button.text = "Tiếp ▶"
\tnext_button.position = Vector2(690, 1720)
\tnext_button.size = Vector2(320, 110)
\tnext_button.add_theme_font_size_override("font_size", 44)
\tnext_button.pressed.connect(_on_next_pressed)
\tadd_child(next_button)

func _beats() -> Array:
\treturn scene_data.get("beats", [])

func _speaker_name(speaker_id: String) -> String:
\tfor character in scene_data.get("characters", []):
\t\tif character.get("id", "") == speaker_id:
\t\t\treturn str(character.get("emoji", "")) + " " + str(character.get("name", speaker_id))
\treturn speaker_id

func _show_beat(index: int) -> void:
\tbeat_index = index
\tanswered = false
\tvar beats := _beats()
\tif index < 0 or index >= beats.size():
\t\t_end_scene()
\t\treturn
\tvar beat: Dictionary = beats[index]
\ttitle_label.text = str(scene_data.get("title", "ShortScene"))
\tstats_label.text = "❤️ %d   ⭐ %d" % [hp, score]
\tspeaker_label.text = _speaker_name(str(beat.get("speaker", "")))
\ttext_label.text = str(beat.get("text", beat.get("caption", "")))
\tfor child in choice_box.get_children():
\t\tchild.queue_free()
\tvar choices: Array = beat.get("choices", [])
\tnext_button.visible = choices.is_empty()
\tfor i in choices.size():
\t\tvar choice: Dictionary = choices[i]
\t\tvar button := Button.new()
\t\tbutton.text = "%d. %s" % [i + 1, str(choice.get("label", ""))]
\t\tbutton.custom_minimum_size = Vector2(900, 120)
\t\tbutton.add_theme_font_size_override("font_size", 44)
\t\tbutton.pressed.connect(_on_choice_pressed.bind(i))
\t\tchoice_box.add_child(button)

func _resolve_next(choice: Dictionary) -> int:
\tvar beats := _beats()
\tvar beat: Dictionary = beats[beat_index]
\tvar target = null
\tvar has_target := false
\tif not choice.is_empty() and choice.has("next"):
\t\ttarget = choice["next"]
\t\thas_target = true
\telif beat.has("next"):
\t\ttarget = beat["next"]
\t\thas_target = true
\tif not has_target:
\t\treturn beat_index + 1 if beat_index + 1 < beats.size() else -1
\tif target == null:
\t\treturn -1
\tfor i in beats.size():
\t\tif beats[i].get("id", "") == target:
\t\t\treturn i
\treturn -1

func _advance(choice: Dictionary) -> void:
\tvar next := _resolve_next(choice)
\tif next < 0:
\t\t_end_scene()
\telse:
\t\t_show_beat(next)

func _on_next_pressed() -> void:
\t_advance({})

func _on_choice_pressed(choice_index: int) -> void:
\tif answered:
\t\treturn
\tanswered = true
\tvar choice: Dictionary = _beats()[beat_index]["choices"][choice_index]
\thp = clampi(hp + int(choice.get("hp", 0)), 0, 100)
\tscore = maxi(0, score + int(choice.get("score", 0)))
\tresult_label.text = "✓ " + str(choice.get("result", ""))
\t_advance(choice)

func _end_scene() -> void:
\tspeaker_label.text = ""
\ttext_label.text = "— Hết cảnh —  ❤️ %d  ⭐ %d" % [hp, score]
\tfor child in choice_box.get_children():
\t\tchild.queue_free()
\tnext_button.text = "↺ Chơi lại"
\tnext_button.visible = true
\tif not next_button.pressed.is_connected(_restart):
\t\tnext_button.pressed.disconnect(_on_next_pressed)
\t\tnext_button.pressed.connect(_restart)

func _restart() -> void:
\thp = 100
\tscore = 0
\tresult_label.text = ""
\tnext_button.text = "Tiếp ▶"
\tnext_button.pressed.disconnect(_restart)
\tnext_button.pressed.connect(_on_next_pressed)
\t_show_beat(0)
`;

export function buildGodotFiles(scene) {
  const clean = cleanSceneForEngine(scene);
  return [
    {
      name: "project.godot",
      content: `; ShortScene export — Godot 4.x
config_version=5

[application]
config/name=${JSON.stringify(clean.title || "ShortScene")}
run/main_scene="res://main.tscn"

[display]
window/size/viewport_width=1080
window/size/viewport_height=1920
window/stretch/mode="canvas_items"
window/stretch/aspect="keep"
`,
    },
    {
      name: "main.tscn",
      content: `[gd_scene load_steps=2 format=3 uid="uid://shortscene_main"]

[ext_resource type="Script" path="res://main.gd" id="1"]

[node name="ShortScene" type="Node2D"]
script = ExtResource("1")
`,
    },
    { name: "main.gd", content: GODOT_MAIN_GD },
    { name: "scene.json", content: JSON.stringify(clean, null, 2) + "\n" },
    {
      name: "README.md",
      content: `# ${clean.title || "ShortScene"} — Godot 4 pack

Xuất từ ShortScene. Cách chạy:

1. Giải nén thư mục này.
2. Mở Godot 4.x → Import → chọn \`project.godot\`.
3. Bấm Play (F5). Cảnh dọc 1080×1920, bấm **Tiếp** hoặc chọn lựa chọn; rẽ nhánh \`next\`, HP và điểm hoạt động như trong studio.

Muốn sửa nội dung: sửa \`scene.json\` (đúng định dạng ShortScene) rồi chạy lại, không cần sửa code.
Nhân vật hiện là chữ/emoji placeholder — thay bằng sprite/model của bạn trong \`main.gd\` khi làm bản thật.

---

Exported from ShortScene. Unzip, import \`project.godot\` in Godot 4.x, press Play.
Edit \`scene.json\` to change dialogue/choices/branches without touching code.
Characters are text placeholders; swap in your own sprites/models in \`main.gd\`.
`,
    },
  ];
}

export function buildGodotZip(scene) {
  return createZip(buildGodotFiles(scene));
}

const THEME_RGB = {
  village: [0.49, 0.83, 0.99],
  night: [0.07, 0.09, 0.16],
  dungeon: [0.12, 0.16, 0.22],
  space: [0.01, 0.02, 0.09],
  sunset: [0.98, 0.57, 0.24],
};

function hexToRgb(hex) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!match) return [0.49, 0.36, 1];
  const value = parseInt(match[1], 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

/** Blender Python script that rebuilds the scene as a vertical shot. */
export function buildBlenderScript(scene) {
  const clean = cleanSceneForEngine(scene);
  const fps = 30;
  let frame = 1;
  const beatFrames = (clean.beats || []).map((beat) => {
    const start = frame;
    frame += Math.max(1, Math.round(Number(beat.duration || 2) * fps));
    return { id: beat.id || "", start, end: frame - 1 };
  });
  const data = {
    title: clean.title || "ShortScene",
    themeRgb: THEME_RGB[clean.theme] || THEME_RGB.night,
    fps,
    endFrame: frame,
    characters: (clean.characters || []).map((character) => ({
      id: character.id,
      name: character.name,
      side: character.side || "left",
      rgb: hexToRgb(character.color),
      modelName: character.model?.name || "",
    })),
    beats: (clean.beats || []).map((beat, index) => ({
      id: beat.id || `beat-${index + 1}`,
      speaker: beat.speaker,
      text: beat.text || beat.caption || "",
      action: beat.action || "idle",
      motion: beat.motion || "none",
      camera: beat.camera || "none",
      choices: (beat.choices || []).map((choice) => ({
        label: choice.label,
        result: choice.result,
        next: choice.next ?? null,
      })),
      start: beatFrames[index].start,
      end: beatFrames[index].end,
    })),
  };
  return `# ShortScene -> Blender
# Cách chạy: mở Blender, vào workspace "Scripting", Open file này, bấm Run Script.
# How to run: open Blender, go to the Scripting workspace, open this file, Run Script.
# Tạo: camera dọc 1080x1920, plane bối cảnh theo theme, nhân vật placeholder
# (thay bằng model GLB của bạn nếu có), chữ thoại từng beat + keyframe
# chuyển động/camera cơ bản. Đây là bản dựng khung để bạn hoàn thiện.
import bpy
import json
import math

SCENE = json.loads(r'''${JSON.stringify(data)}''')
FPS = SCENE["fps"]

# --- Clear the default scene ---
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)

scene = bpy.context.scene
scene.frame_start = 1
scene.frame_end = SCENE["endFrame"]
scene.render.fps = FPS
scene.render.resolution_x = 1080
scene.render.resolution_y = 1920
scene.render.resolution_percentage = 100

def make_material(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
    return mat

# --- Background plane (theme colour) ---
bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 2.5, 2.2))
backdrop = bpy.context.object
backdrop.name = "ShortScene_Backdrop"
backdrop.rotation_euler = (math.radians(90), 0, 0)
backdrop.data.materials.append(make_material("Theme", SCENE["themeRgb"]))

# --- Vertical camera ---
bpy.ops.object.camera_add(location=(0, -9.5, 1.7), rotation=(math.radians(90), 0, 0))
camera = bpy.context.object
camera.name = "ShortScene_Camera"
camera.data.lens = 32
scene.camera = camera

# --- Light ---
bpy.ops.object.light_add(type="SUN", location=(3, -4, 6))
bpy.context.object.data.energy = 3.0

# --- Character placeholders (swap in your GLB models here) ---
characters = {}
for char in SCENE["characters"]:
    x = -1.5 if char["side"] == "left" else 1.5
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(x, 0, 0.9))
    body = bpy.context.object
    body.name = "Char_" + char["id"]
    body.scale = (0.55, 0.4, 0.95)
    body.data.materials.append(make_material("Char_" + char["id"], char["rgb"]))
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.42, location=(x, 0, 2.15))
    head = bpy.context.object
    head.name = "Head_" + char["id"]
    head.parent = body
    characters[char["id"]] = body

# --- Dialogue text object, keyframed per beat ---
bpy.ops.object.text_add(location=(0, -0.6, -0.55), rotation=(math.radians(90), 0, 0))
dialogue = bpy.context.object
dialogue.name = "ShortScene_Dialogue"
dialogue.data.align_x = "CENTER"
dialogue.data.size = 0.34
dialogue.data.materials.append(make_material("Dialogue", [1, 1, 1]))

def keyframe(obj, frame):
    obj.keyframe_insert(data_path="location", frame=frame)
    obj.keyframe_insert(data_path="rotation_euler", frame=frame)

for beat in SCENE["beats"]:
    start, end = beat["start"], beat["end"]
    scene.frame_set(start)
    speaker = characters.get(beat["speaker"])
    dialogue.data.body = beat["text"]
    dialogue.keyframe_insert(data_path="location", frame=start)
    # NOTE: text body changes are not keyframeable in Blender; the last
    # beat text stays visible. Split into one text object per beat if
    # you need every line in the render.
    if speaker is not None:
        base = speaker.location.copy()
        if beat["motion"] == "enter-left":
            speaker.location.x = base.x - 3.0
            keyframe(speaker, start)
            speaker.location.x = base.x
            keyframe(speaker, min(end, start + FPS))
        elif beat["motion"] == "enter-right":
            speaker.location.x = base.x + 3.0
            keyframe(speaker, start)
            speaker.location.x = base.x
            keyframe(speaker, min(end, start + FPS))
        elif beat["action"] == "hop" or beat["motion"] == "hop":
            keyframe(speaker, start)
            speaker.location.z = base.z + 0.55
            keyframe(speaker, (start + end) // 2)
            speaker.location.z = base.z
            keyframe(speaker, end)
        elif beat["action"] == "attack":
            keyframe(speaker, start)
            speaker.rotation_euler.z = 0.35
            keyframe(speaker, (start + end) // 2)
            speaker.rotation_euler.z = 0.0
            keyframe(speaker, end)
        speaker.location = base
        speaker.rotation_euler.z = 0.0
    # Camera moves
    cam_base = (0, -9.5, 1.7)
    camera.location = cam_base
    keyframe(camera, start)
    if beat["camera"] == "zoom-in":
        camera.location = (0, -7.6, 1.7)
    elif beat["camera"] == "zoom-out":
        camera.location = (0, -11.5, 1.7)
    elif beat["camera"] == "pan-left":
        camera.location = (-0.8, -9.5, 1.7)
    elif beat["camera"] == "pan-right":
        camera.location = (0.8, -9.5, 1.7)
    keyframe(camera, end)
    camera.location = cam_base

scene.frame_set(1)
print("ShortScene: built", SCENE["title"], "beats:", len(SCENE["beats"]),
      "frames:", SCENE["endFrame"])
`;
}
