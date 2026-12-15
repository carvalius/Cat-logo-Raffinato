import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const SETTINGS = Object.freeze({
  modelUrl: new URL("../imagens/cha-branco-home-mist.glb", import.meta.url).href,
  modelHeight: 2.28,
  cameraDistance: 4.15,
  cameraFov: 36,
  idleLift: 0.045,
  idleRotation: 0.085,
  pointerTilt: 0.095,
  scrollTilt: 0.16,
  introDuration: 1900,
  desktopPixelRatio: 1.5,
  mobilePixelRatio: 1.2,
  mobileFrameRate: 30
});

function createStudioEnvironment() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  const base = context.createLinearGradient(0, 0, 0, canvas.height);
  base.addColorStop(0, "#fffaf0");
  base.addColorStop(0.48, "#e7ddc9");
  base.addColorStop(1, "#a79a80");
  context.fillStyle = base;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const panels = [
    [82, 72, 50, "rgba(255,255,255,.98)"],
    [218, 38, 30, "rgba(255,249,233,.92)"],
    [422, 105, 54, "rgba(255,255,255,.82)"],
    [296, 215, 35, "rgba(255,255,255,.7)"]
  ];
  panels.forEach(([x, y, width, color]) => {
    const glow = context.createRadialGradient(x, y, 1, x, y, width);
    glow.addColorStop(0, color);
    glow.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = glow;
    context.fillRect(x - width, y - width, width * 2, width * 2);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function disposeScene(root, environment, renderer) {
  const textures = new Set();
  root.traverse((object) => {
    object.geometry?.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.filter(Boolean).forEach((material) => {
      Object.values(material).forEach((value) => {
        if (value?.isTexture) textures.add(value);
      });
      material.dispose();
    });
  });
  textures.forEach((texture) => {
    if (typeof ImageBitmap !== "undefined" && texture.image instanceof ImageBitmap) texture.image.close();
    texture.dispose();
  });
  environment.dispose();
  renderer.setAnimationLoop(null);
  renderer.dispose();
}

export async function mountHeroBottle(host) {
  const canvas = host.querySelector(".hero3d-canvas");
  const status = host.querySelector(".hero3d-status");
  const shadow = host.querySelector(".hero3d-shadow");
  const maxDpr = window.matchMedia("(max-width: 760px)").matches
    ? SETTINGS.mobilePixelRatio
    : SETTINGS.desktopPixelRatio;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: false,
      powerPreference: "high-performance",
      failIfMajorPerformanceCaveat: true
    });
  } catch (error) {
    console.warn("WebGL não está disponível neste dispositivo; mantendo a prévia estática.", error);
    status.textContent = "A prévia estática do catálogo está sendo exibida neste dispositivo.";
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setClearColor(0x000000, 0);
  renderer.transmissionResolutionScale = 0.68;

  const scene = new THREE.Scene();
  const environment = createStudioEnvironment();
  scene.environment = environment;
  scene.environmentIntensity = 0.8;

  scene.add(new THREE.AmbientLight(0xfff8ec, 1.35));
  const keyLight = new THREE.DirectionalLight(0xfffbf1, 2.1);
  keyLight.position.set(-3.5, 4, 4.5);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0xf1dfbd, 1.15);
  fillLight.position.set(4, 0.8, 3.5);
  scene.add(fillLight);
  const rimLight = new THREE.DirectionalLight(0xffffff, 2.6);
  rimLight.position.set(1.5, 3, -3.2);
  scene.add(rimLight);

  const camera = new THREE.PerspectiveCamera(SETTINGS.cameraFov, 1, 0.1, 40);
  camera.position.set(0, 0, SETTINGS.cameraDistance);
  camera.lookAt(0, 0, 0);

  const productRoot = new THREE.Group();
  scene.add(productRoot);

  const resize = () => {
    const bounds = host.getBoundingClientRect();
    const width = Math.max(1, Math.round(bounds.width));
    const height = Math.max(1, Math.round(bounds.height));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.position.z = SETTINGS.cameraDistance + (width < 520 ? 0.48 : 0);
    camera.updateProjectionMatrix();
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  resize();

  const pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  const onPointerMove = (event) => {
    const bounds = host.getBoundingClientRect();
    pointer.targetX = THREE.MathUtils.clamp(((event.clientX - bounds.left) / bounds.width - 0.5) * 2, -1, 1);
    pointer.targetY = THREE.MathUtils.clamp(((event.clientY - bounds.top) / bounds.height - 0.5) * 2, -1, 1);
  };
  const resetPointer = () => {
    pointer.targetX = 0;
    pointer.targetY = 0;
  };
  if (finePointer.matches) {
    host.addEventListener("pointermove", onPointerMove, { passive: true });
    host.addEventListener("pointerleave", resetPointer, { passive: true });
  }

  let visible = false;
  let lastFrame = 0;
  let readyAt = 0;
  let disposed = false;
  const lowPower = window.matchMedia("(max-width: 760px)").matches;
  const visibilityObserver = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    renderer.setAnimationLoop(visible && !document.hidden && !disposed ? render : null);
  }, { threshold: 0.02 });
  visibilityObserver.observe(host);

  const onVisibilityChange = () => {
    renderer.setAnimationLoop(visible && !document.hidden && !disposed ? render : null);
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  function render(now) {
    if (lowPower && now - lastFrame < 1000 / SETTINGS.mobileFrameRate) return;
    lastFrame = now;
    if (!productRoot.children.length) return;

    const elapsed = Math.max(0, now - readyAt);
    const progress = THREE.MathUtils.clamp(elapsed / SETTINGS.introDuration, 0, 1);
    const eased = 1 - (1 - progress) ** 4;
    const time = now * 0.001;
    pointer.x += (pointer.targetX - pointer.x) * 0.055;
    pointer.y += (pointer.targetY - pointer.y) * 0.055;

    const heroRect = host.getBoundingClientRect();
    const scrollProgress = THREE.MathUtils.clamp(
      (window.innerHeight - heroRect.top) / (window.innerHeight + heroRect.height), 0, 1
    );
    const scrollTilt = (scrollProgress - 0.34) * SETTINGS.scrollTilt;

    productRoot.scale.setScalar(SETTINGS.modelHeight * (0.92 + 0.08 * eased));
    productRoot.position.y = -0.14 * (1 - eased) + Math.sin(time * 0.88) * SETTINGS.idleLift;
    productRoot.rotation.x = pointer.y * SETTINGS.pointerTilt * 0.55 + Math.sin(time * 0.47) * 0.022;
    productRoot.rotation.y = Math.sin(progress * Math.PI) * 0.16 + Math.sin(time * 0.39) * SETTINGS.idleRotation + pointer.x * SETTINGS.pointerTilt + scrollTilt;
    productRoot.rotation.z = -pointer.x * SETTINGS.pointerTilt * 0.24 + Math.sin(time * 0.58) * 0.018;
    camera.position.x += ((pointer.x * 0.035) - camera.position.x) * 0.025;
    camera.position.y += ((-pointer.y * 0.025) - camera.position.y) * 0.025;
    camera.position.z = (SETTINGS.cameraDistance + (host.clientWidth < 520 ? 0.48 : 0)) - Math.sin(scrollProgress * Math.PI) * 0.11;
    camera.lookAt(0, 0, 0);
    shadow.style.transform = `translateX(-50%) scale(${1 + Math.sin(time * 0.88) * 0.05})`;
    renderer.render(scene, camera);
  }

  try {
    status.textContent = "Carregando o frasco interativo de Água Perfumada Chá Branco.";
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(SETTINGS.modelUrl);

    const model = gltf.scene;
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    model.position.sub(center);
    const uniformScale = 1 / Math.max(size.x, size.y, size.z);
    model.scale.setScalar(uniformScale);
    model.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = false;
      object.receiveShadow = false;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.filter(Boolean).forEach((material) => {
        if ("envMapIntensity" in material) material.envMapIntensity = 1.05;
      });
    });
    productRoot.add(model);
    readyAt = performance.now();
    canvas.removeAttribute("aria-hidden");
    host.classList.add("is-ready");
    status.textContent = "Frasco 3D interativo carregado. Movimente o cursor para explorar.";
  } catch (error) {
    console.warn("Não foi possível carregar o GLB; mantendo a prévia estática.", error);
    status.textContent = "A prévia estática do catálogo está sendo exibida. O frasco interativo não carregou.";
    disposed = true;
    visibilityObserver.disconnect();
    resizeObserver.disconnect();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    renderer.setAnimationLoop(null);
    environment.dispose();
    renderer.dispose();
    return;
  }

  const cleanup = (event) => {
    if (event.persisted) return;
    if (disposed) return;
    disposed = true;
    visibilityObserver.disconnect();
    resizeObserver.disconnect();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    host.removeEventListener("pointermove", onPointerMove);
    host.removeEventListener("pointerleave", resetPointer);
    disposeScene(scene, environment, renderer);
  };
  window.addEventListener("pagehide", cleanup, { once: true });
}
