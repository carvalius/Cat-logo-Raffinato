import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";

const SETTINGS = Object.freeze({
  modelUrl: new URL("../imagens/cha-branco-home-mist.glb", import.meta.url).href,
  environmentUrl: new URL("../imagens/studio_small_09_1k.hdr", import.meta.url).href,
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

async function createStudioEnvironment(renderer) {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();
  let hdrTexture;
  try {
    hdrTexture = await new RGBELoader().loadAsync(SETTINGS.environmentUrl);
    return pmremGenerator.fromEquirectangular(hdrTexture);
  } finally {
    hdrTexture?.dispose();
    pmremGenerator.dispose();
  }
}

function disposeScene(root, environmentTarget, renderer) {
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
  environmentTarget?.dispose();
  renderer.setAnimationLoop(null);
  renderer.dispose();
}

export async function mountHeroBottle(host, { reducedMotion = false } = {}) {
  const canvas = host.querySelector(".hero3d-canvas");
  const status = host.querySelector(".hero3d-status");
  const shadow = host.querySelector(".hero3d-shadow");
  const lowPower = window.matchMedia("(max-width: 760px)").matches;
  const maxDpr = lowPower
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
  renderer.transmissionResolutionScale = lowPower ? 0.42 : 0.68;

  const scene = new THREE.Scene();
  let environmentTarget = null;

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
  let visible = false;
  let disposed = false;

  const resize = () => {
    const bounds = host.getBoundingClientRect();
    const width = Math.max(1, Math.round(bounds.width));
    const height = Math.max(1, Math.round(bounds.height));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.position.z = SETTINGS.cameraDistance + (width < 520 ? 0.48 : 0);
    camera.updateProjectionMatrix();
    if (reducedMotion && visible && !document.hidden && !disposed) renderStatic();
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
  if (finePointer.matches && !reducedMotion) {
    host.addEventListener("pointermove", onPointerMove, { passive: true });
    host.addEventListener("pointerleave", resetPointer, { passive: true });
  }

  let lastFrame = 0;
  let readyAt = 0;
  const visibilityObserver = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncRendering();
  }, { threshold: 0.02 });
  visibilityObserver.observe(host);

  const onVisibilityChange = () => {
    syncRendering();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  function renderStatic() {
    if (!productRoot.children.length) return;
    productRoot.scale.setScalar(SETTINGS.modelHeight);
    productRoot.position.set(0, 0, 0);
    productRoot.rotation.set(0, 0, 0);
    camera.position.set(0, 0, SETTINGS.cameraDistance + (host.clientWidth < 520 ? 0.48 : 0));
    camera.lookAt(0, 0, 0);
    shadow.style.transform = "translateX(-50%)";
    renderer.render(scene, camera);
  }

  function syncRendering() {
    const canDraw = visible && !document.hidden && !disposed;
    if (!canDraw || reducedMotion) {
      renderer.setAnimationLoop(null);
      if (canDraw && reducedMotion) renderStatic();
      return;
    }
    renderer.setAnimationLoop(render);
  }

  function render(now) {
    if (lowPower && lastFrame > 0 && now - lastFrame < 1000 / SETTINGS.mobileFrameRate) return;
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
    const scrollTravel = THREE.MathUtils.smoothstep(scrollProgress, 0.22, 0.92);
    const scrollTilt = (scrollProgress - 0.34) * SETTINGS.scrollTilt;

    productRoot.scale.setScalar(SETTINGS.modelHeight * (0.92 + 0.08 * eased));
    productRoot.position.x = scrollTravel * 0.075;
    productRoot.position.y = -0.14 * (1 - eased) + Math.sin(time * 0.88) * SETTINGS.idleLift - scrollTravel * 0.12;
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
    const [modelResult, environmentResult] = await Promise.allSettled([
      loader.loadAsync(SETTINGS.modelUrl),
      createStudioEnvironment(renderer)
    ]);
    if (environmentResult.status === "fulfilled") {
      environmentTarget = environmentResult.value;
      scene.environment = environmentTarget.texture;
      scene.environmentIntensity = 0.82;
    } else {
      console.warn("O HDRI não carregou; usando a iluminação do estúdio como alternativa.", environmentResult.reason);
    }
    if (modelResult.status === "rejected") throw modelResult.reason;
    const gltf = modelResult.value;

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
      object.material = materials.filter(Boolean).map((material) => {
        const polishedMaterial = new THREE.MeshPhysicalMaterial({
          name: material.name,
          color: material.color?.clone(),
          map: material.map,
          metalnessMap: material.metalnessMap,
          roughnessMap: material.roughnessMap,
          normalMap: material.normalMap,
          normalScale: material.normalScale?.clone() ?? new THREE.Vector2(1, 1),
          aoMap: material.aoMap,
          aoMapIntensity: material.aoMapIntensity,
          emissive: material.emissive?.clone(),
          emissiveMap: material.emissiveMap,
          emissiveIntensity: material.emissiveIntensity,
          alphaMap: material.alphaMap,
          alphaTest: material.alphaTest,
          transparent: material.transparent,
          opacity: material.opacity,
          side: material.side,
          vertexColors: material.vertexColors,
          flatShading: material.flatShading
        });
        polishedMaterial.metalness = Math.min(material.metalness ?? 0, 0.06);
        polishedMaterial.roughness = Math.min(material.roughness ?? 0.48, 0.42);
        polishedMaterial.clearcoat = 0.62;
        polishedMaterial.clearcoatRoughness = 0.17;
        polishedMaterial.ior = 1.46;
        polishedMaterial.transmission = lowPower ? 0.035 : 0.09;
        polishedMaterial.thickness = 0.12;
        polishedMaterial.envMapIntensity = 1.05;
        return polishedMaterial;
      });
    });
    productRoot.add(model);
    readyAt = performance.now();
    canvas.removeAttribute("aria-hidden");
    host.classList.add("is-ready");
    status.textContent = reducedMotion
      ? "Frasco 3D carregado em modo estático conforme sua preferência de movimento reduzido."
      : "Frasco 3D interativo carregado. Movimente o cursor para explorar.";
    const heroBounds = host.getBoundingClientRect();
    visible = heroBounds.bottom > 0 && heroBounds.top < window.innerHeight
      && heroBounds.right > 0 && heroBounds.left < window.innerWidth;
    syncRendering();
    if (visible && !document.hidden && !reducedMotion) render(performance.now());
  } catch (error) {
    console.warn("Não foi possível carregar o GLB; mantendo a prévia estática.", error);
    status.textContent = "A prévia estática do catálogo está sendo exibida. O frasco interativo não carregou.";
    disposed = true;
    visibilityObserver.disconnect();
    resizeObserver.disconnect();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    renderer.setAnimationLoop(null);
    environmentTarget?.dispose();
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
    disposeScene(scene, environmentTarget, renderer);
  };
  window.addEventListener("pagehide", cleanup, { once: true });
}
