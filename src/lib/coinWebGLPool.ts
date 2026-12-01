import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getDevicePerfProfile } from './perfTier';

/**
 * Persistent Singleton 3D WebGL Brass Coin Renderer Pool.
 *
 * - Compiles PBR shaders & dark-studio PMREM softboxes ONCE (warmed silently on idle),
 *   eliminating the 250-600ms tap freeze on mid/low-end Android devices.
 * - Uses monotonic session IDs so React StrictMode double-mounts or rapid coin taps
 *   can NEVER detach or hide an active session's WebGL canvas.
 * - Automatically self-heals if Android Chrome evicts a background WebGL context.
 */

export interface CoinWebGLSession {
  sessionId: number;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  wrapper: THREE.Group;
  portraitMat: THREE.MeshStandardMaterial | null;
  defaultPortraitMap: THREE.Texture | null;
}

const FOV = 34;
const CAM_Z = 6.2;

let nextSessionId = 1;
let cachedTemplatePromise: Promise<THREE.Group> | null = null;
let cachedDefaultPortraitMap: THREE.Texture | null = null;

interface PooledStage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  envTex: THREE.Texture;
  wrapper: THREE.Group;
  portraitMat: THREE.MeshStandardMaterial | null;
  modelAttached: boolean;
  compiled: boolean;
  activeSessionId: number;
}

let pool: PooledStage | null = null;

export function getDefaultBrassPortraitMap(): THREE.Texture | null {
  return cachedDefaultPortraitMap;
}

export function preloadBrassCoinModel(): Promise<THREE.Group> {
  if (!cachedTemplatePromise) {
    cachedTemplatePromise = new Promise<THREE.Group>((resolve, reject) => {
      const loader = new GLTFLoader();
      loader.load(
        '/assets/brass-coin.glb?v=3',
        (gltf) => {
          const root = gltf.scene;
          root.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const mesh = child as THREE.Mesh;
              if (mesh.name === 'Coin_Portrait_Face') {
                const mat = mesh.material as THREE.MeshStandardMaterial;
                if (mat.map && !cachedDefaultPortraitMap) {
                  cachedDefaultPortraitMap = mat.map;
                }
              }
            }
          });
          resolve(root);
        },
        undefined,
        (err) => {
          cachedTemplatePromise = null;
          reject(err);
        }
      );
    });
  }
  return cachedTemplatePromise;
}

/** Build a high-contrast jewelry-photography dark-studio softbox environment matching wreath-studio-final.jpg 1:1 */
export function createDarkStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b0e0e);

  const room = new THREE.Mesh(
    new THREE.BoxGeometry(18, 18, 18),
    new THREE.MeshBasicMaterial({ color: 0x101414, side: THREE.BackSide })
  );
  envScene.add(room);

  const keySoftbox = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 5.4),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.1, 2.75, 2.05) })
  );
  keySoftbox.position.set(-4.6, 4.4, 4.8);
  keySoftbox.lookAt(0, 0, 0);
  envScene.add(keySoftbox);

  const topStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(7.0, 1.1),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.3, 1.6) })
  );
  topStrip.position.set(0.0, 6.2, 1.8);
  topStrip.lookAt(0, 0, 0);
  envScene.add(topStrip);

  const rimStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 6.8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.7, 1.95, 0.72) })
  );
  rimStrip.position.set(5.6, -0.3, 2.0);
  rimStrip.lookAt(0, 0, 0);
  envScene.add(rimStrip);

  const backSoftbox = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 4.8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 2.2, 1.6) })
  );
  backSoftbox.position.set(3.4, 3.8, -5.0);
  backSoftbox.lookAt(0, 0, 0);
  envScene.add(backSoftbox);

  const floorBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(8.5, 8.5),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.28, 0.22, 0.12) })
  );
  floorBounce.position.set(0, -5.8, 1.4);
  floorBounce.lookAt(0, 0, 0);
  envScene.add(floorBounce);

  const envRT = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  return envRT.texture;
}

/** Build a fallback procedural 3D coin if GLB is unavailable */
export function createFallbackCoin(): THREE.Group {
  const group = new THREE.Group();
  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0xd9b664,
    metalness: 0.94,
    roughness: 0.24,
  });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.18, 64), bezelMat);
  body.rotation.x = Math.PI / 2;
  group.add(body);

  const frontMat = new THREE.MeshStandardMaterial({
    color: 0xc9a452,
    metalness: 0.8,
    roughness: 0.28,
  });
  const front = new THREE.Mesh(new THREE.CircleGeometry(0.74, 64), frontMat);
  front.name = 'Coin_Portrait_Face';
  front.position.z = 0.095;
  group.add(front);
  return group;
}

/** Build a crisp 512x512 recessed portrait dish texture for the 3D brass coin front face */
export function loadPortraitCanvasTexture(photoUrl: string): Promise<THREE.CanvasTexture> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('No 2D context'));
        return;
      }

      ctx.fillStyle = '#2B2415';
      ctx.fillRect(0, 0, size, size);

      const iw = img.naturalWidth || size;
      const ih = img.naturalHeight || size;
      const scale = Math.max(size / iw, size / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      const dx = (size - dw) / 2;
      const dy = (size - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);

      const shadowGrad = ctx.createRadialGradient(
        size / 2,
        size / 2,
        size * 0.36,
        size / 2,
        size / 2,
        size * 0.5
      );
      shadowGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      shadowGrad.addColorStop(0.75, 'rgba(0, 0, 0, 0.14)');
      shadowGrad.addColorStop(1, 'rgba(12, 9, 4, 0.52)');
      ctx.fillStyle = shadowGrad;
      ctx.fillRect(0, 0, size, size);

      const sheenGrad = ctx.createLinearGradient(0, 0, size, size);
      sheenGrad.addColorStop(0, 'rgba(255, 244, 214, 0.16)');
      sheenGrad.addColorStop(0.42, 'rgba(255, 255, 255, 0)');
      sheenGrad.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
      ctx.fillStyle = sheenGrad;
      ctx.fillRect(0, 0, size, size);

      const tex = new THREE.CanvasTexture(canvas);
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      resolve(tex);
    };
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = photoUrl;
  });
}

function ensurePool(): PooledStage {
  // Self-heal automatically if mobile browser reclaimed WebGL context in background!
  if (pool) {
    try {
      if (pool.renderer.getContext().isContextLost()) {
        pool.envTex.dispose();
        pool.renderer.dispose();
        pool = null;
      }
    } catch {
      pool = null;
    }
  }
  if (pool) return pool;

  const perf = getDevicePerfProfile();
  const renderer = new THREE.WebGLRenderer({
    antialias: perf.webglAntialias,
    alpha: true,
    powerPreference: perf.tier === 'low' ? 'default' : 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, perf.webglMaxDpr));
  renderer.setSize(390, 844, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 390 / 844, 0.1, 40);
  camera.position.set(0, 0, CAM_Z);

  const envTex = createDarkStudioEnvironment(renderer);
  scene.environment = envTex;
  scene.environmentIntensity = 0.92;

  const ambient = new THREE.AmbientLight(0xfff1d6, 0.18);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xfff0cc, 1.45);
  keyLight.position.set(-3.2, 4.0, 5.2);
  scene.add(keyLight);

  const goldRim = new THREE.DirectionalLight(0xf6b946, 1.35);
  goldRim.position.set(4.5, -0.8, 2.6);
  scene.add(goldRim);

  const backFill = new THREE.DirectionalLight(0xffe6a8, 1.05);
  backFill.position.set(1.6, 2.4, -4.5);
  scene.add(backFill);

  const wrapper = new THREE.Group();
  scene.add(wrapper);

  pool = {
    renderer,
    scene,
    camera,
    envTex,
    wrapper,
    portraitMat: null,
    modelAttached: false,
    compiled: false,
    activeSessionId: 0,
  };
  return pool;
}

function attachCoinToPool(p: PooledStage, template: THREE.Group): void {
  if (p.modelAttached) return;
  const coin = template.clone(true);
  coin.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map((m) => m.clone());
      } else if (mesh.material) {
        mesh.material = mesh.material.clone();
      }
      if (mesh.name === 'Coin_Portrait_Face') {
        p.portraitMat = mesh.material as THREE.MeshStandardMaterial;
      }
    }
  });
  p.wrapper.clear();
  p.wrapper.add(coin);
  p.modelAttached = true;

  if (!p.compiled) {
    try {
      p.renderer.compile(p.scene, p.camera);
    } catch {
      // non-fatal
    }
    p.compiled = true;
  }
}

function mountPoolIntoHost(
  p: PooledStage,
  hostEl: HTMLElement,
  width: number,
  height: number,
  sessionId: number
): CoinWebGLSession {
  // Never let a superseded async mount (e.g. StrictMode Mount #1) steal or reset a newer session!
  if (sessionId < p.activeSessionId) {
    return {
      sessionId,
      renderer: p.renderer,
      scene: p.scene,
      camera: p.camera,
      wrapper: p.wrapper,
      portraitMat: p.portraitMat,
      defaultPortraitMap: cachedDefaultPortraitMap,
    };
  }
  const perf = getDevicePerfProfile();
  p.activeSessionId = sessionId;

  if (p.renderer.domElement.parentNode !== hostEl) {
    hostEl.appendChild(p.renderer.domElement);
  }
  p.renderer.domElement.style.width = '100%';
  p.renderer.domElement.style.height = '100%';
  p.renderer.domElement.style.display = 'block';

  p.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, perf.webglMaxDpr));
  p.renderer.setSize(width, height, false);
  p.camera.aspect = width / height;
  p.camera.updateProjectionMatrix();

  if (p.portraitMat) {
    p.portraitMat.map = cachedDefaultPortraitMap;
    p.portraitMat.metalness = 0.82;
    p.portraitMat.roughness = 0.24;
    p.portraitMat.envMapIntensity = 1.0;
    p.portraitMat.color.setHex(0xffffff);
    p.portraitMat.needsUpdate = true;
  }

  p.wrapper.visible = true;
  return {
    sessionId,
    renderer: p.renderer,
    scene: p.scene,
    camera: p.camera,
    wrapper: p.wrapper,
    portraitMat: p.portraitMat,
    defaultPortraitMap: cachedDefaultPortraitMap,
  };
}

/** Silently pre-warm WebGL context, PMREM environment, brass-coin.glb & shaders on idle! */
export async function warmCoinWebGLStage(): Promise<void> {
  try {
    const tpl = await preloadBrassCoinModel();
    const p = ensurePool();
    attachCoinToPool(p, tpl);
  } catch {
    // fallback handled on acquire
  }
}

/** Claim a unique session ID immediately (StrictMode-safe!) */
export function allocateCoinSessionId(): number {
  return nextSessionId++;
}

/**
 * Synchronous 0ms fast-path if brass-coin.glb & WebGL pool are already warmed.
 * Returns null if GLB hasn't finished loading yet (caller then uses acquireCoinWebGLStage).
 */
export function acquireCoinWebGLStageSync(
  hostEl: HTMLElement,
  width: number,
  height: number,
  sessionId: number
): CoinWebGLSession | null {
  const p = ensurePool();
  if (!p.modelAttached) return null;
  return mountPoolIntoHost(p, hostEl, width, height, sessionId);
}

/** Async acquire fallback if user taps before idle warm completes (strictly sessionId-checked!) */
export async function acquireCoinWebGLStage(
  hostEl: HTMLElement,
  width: number,
  height: number,
  sessionId: number
): Promise<CoinWebGLSession> {
  const p = ensurePool();
  if (!p.modelAttached) {
    try {
      const tpl = await preloadBrassCoinModel();
      attachCoinToPool(p, tpl);
    } catch {
      attachCoinToPool(p, createFallbackCoin());
    }
  }
  return mountPoolIntoHost(p, hostEl, width, height, sessionId);
}

/** Detach canvas cleanly ONLY if this exact sessionId is still the active owner (immune to StrictMode double-mount!) */
export function releaseCoinWebGLStage(sessionId: number, hostEl: HTMLElement): void {
  if (!pool) return;
  if (pool.activeSessionId !== sessionId) return;
  pool.activeSessionId = 0;
  pool.wrapper.visible = false;
  pool.renderer.clear();
  if (pool.renderer.domElement.parentNode === hostEl) {
    hostEl.removeChild(pool.renderer.domElement);
  }
}
