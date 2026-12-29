/**
 * Optional GLB/GLTF character preview.
 *
 * three.js is loaded lazily from a CDN (needs network the first time);
 * the model file itself is processed locally and never uploaded.
 * GLB files small enough are stored as a data URL inside the scene.
 * GLTF usually references external .bin/texture files, so it is
 * preview-only for the current session.
 */

export const MAX_MODEL_FILE_BYTES = 1_900_000;

export function modelFormatFromName(name) {
  const lower = String(name || "").toLowerCase();
  if (lower.endsWith(".glb")) return "glb";
  if (lower.endsWith(".gltf")) return "gltf";
  return null;
}

/** Decide how an uploaded model can be kept. Pure + testable. */
export function planModelStorage(file) {
  const format = modelFormatFromName(file?.name);
  if (!format) return { ok: false, reason: "bad-type", format: null, sessionOnly: false };
  if (format === "gltf") {
    return { ok: true, reason: "gltf-session", format, sessionOnly: true };
  }
  if (Number(file.size || 0) > MAX_MODEL_FILE_BYTES) {
    return { ok: true, reason: "glb-too-large", format, sessionOnly: true };
  }
  return { ok: true, reason: "glb-stored", format, sessionOnly: false };
}

let threePromise = null;
export function loadThree() {
  if (!threePromise) {
    threePromise = Promise.all([
      import("three"),
      import("three/addons/loaders/GLTFLoader.js"),
    ]).then(([THREE, loaderModule]) => ({
      THREE,
      GLTFLoader: loaderModule.GLTFLoader,
    }));
    // Allow a retry after a network failure instead of caching it.
    threePromise.catch(() => { threePromise = null; });
  }
  return threePromise;
}

/**
 * Create a small orbit-able preview inside `container`.
 * Drag to rotate, wheel to zoom. Returns controls or throws when the
 * CDN cannot be reached / the model cannot be parsed.
 */
export async function createModelPreview(container, source, options = {}) {
  const { THREE, GLTFLoader } = await loadThree();
  container.innerHTML = "";
  const width = Math.max(240, container.clientWidth || 320);
  const height = 300;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
  container.appendChild(renderer.domElement);

  const scene3d = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
  camera.position.set(0, 1.2, 5.2);
  scene3d.add(new THREE.HemisphereLight(0xffffff, 0x334155, 2.4));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(3, 5, 4);
  scene3d.add(key);

  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(source);
  const model = gltf.scene;
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const fit = 2.6 / Math.max(size.x, size.y, size.z, 0.001);
  model.position.sub(center.multiplyScalar(fit));
  const pivot = new THREE.Group();
  pivot.add(model);
  scene3d.add(pivot);

  let userScale = Number(options.scale || 1);
  let rotationY = Number(options.rotationY || 0);
  let rotationX = 0;
  let distance = 5.2;
  let disposed = false;

  function apply() {
    pivot.scale.setScalar(fit * userScale);
    pivot.rotation.y = (rotationY * Math.PI) / 180;
    pivot.rotation.x = rotationX;
    camera.position.z = distance;
    camera.lookAt(0, 0, 0);
  }
  function render() {
    if (disposed) return;
    apply();
    renderer.render(scene3d, camera);
  }
  render();

  let dragging = null;
  const canvas = renderer.domElement;
  canvas.style.touchAction = "none";
  canvas.addEventListener("pointerdown", (event) => {
    dragging = { x: event.clientX, y: event.clientY };
    canvas.setPointerCapture?.(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    rotationY += (event.clientX - dragging.x) * 0.6;
    rotationX = Math.max(-1.1, Math.min(1.1, rotationX + (event.clientY - dragging.y) * 0.01));
    dragging = { x: event.clientX, y: event.clientY };
    options.onRotate?.(Math.round(rotationY));
    render();
  });
  canvas.addEventListener("pointerup", () => { dragging = null; });
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    distance = Math.max(2.4, Math.min(10, distance + Math.sign(event.deltaY) * 0.4));
    render();
  }, { passive: false });

  return {
    setScale(value) { userScale = Number(value || 1); render(); },
    setRotationY(degrees) { rotationY = Number(degrees || 0); render(); },
    getRotationY() { return Math.round(rotationY); },
    /** PNG data URL of the current view: 2D fallback for the stage. */
    snapshotPng() {
      render();
      return renderer.domElement.toDataURL("image/png");
    },
    dispose() {
      disposed = true;
      renderer.dispose();
      container.innerHTML = "";
    },
  };
}
