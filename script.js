"use strict";

const canvas = document.getElementById("portrait");
const ctx = canvas.getContext("2d", { alpha: false });
const loading = document.getElementById("loading");

const FINAL_WIDTH = 1820;
const FINAL_HEIGHT = 2072;
const DESKTOP_COLUMNS = 260;
const DESKTOP_ROWS = 296;
const MOBILE_COLUMNS = 180;
const MOBILE_ROWS = 198;
const CUSTOM_DESKTOP_COLUMNS = 300;
const CUSTOM_DESKTOP_ROWS = 342;
const CUSTOM_MOBILE_COLUMNS = 220;
const CUSTOM_MOBILE_ROWS = 250;
const EYE_CENTER_X = FINAL_WIDTH * 0.56;
const EYE_CENTER_Y = FINAL_HEIGHT * 0.34;

let particles = [];
let pointer = { x: -10000, y: -10000, active: false };
let scatterUntil = 0;
let phaseStart = performance.now();
let lastTime = phaseStart;
let lastFrameTime = 0;
let formedCache = null;
let animationStarted = false;
let random = mulberry32(0x0d17d511);
let currentCustomPhoto = false;
let portraitLoadId = 0;
let activeObjectUrl = null;
const SAVED_PHOTO_KEY = "digit-smile-custom-photo";
const SAVED_PHOTO_LOCAL_KEY = "digit-smile-custom-photo-local";

function mulberry32(seed) {
  return function random() {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawToProcessingCanvas(image, customPhoto = false) {
  const sourceWidth = image.naturalWidth;
  const sourceHeight = image.naturalHeight;

  if (customPhoto) {
    const processing = document.createElement("canvas");
    processing.width = FINAL_WIDTH;
    processing.height = FINAL_HEIGHT;
    const processingCtx = processing.getContext("2d", { willReadFrequently: true });
    processingCtx.fillStyle = "#07070c";
    processingCtx.fillRect(0, 0, processing.width, processing.height);

    const scale = Math.max(
      processing.width / sourceWidth,
      processing.height / sourceHeight
    );
    const fittedWidth = sourceWidth * scale;
    const fittedHeight = sourceHeight * scale;
    const dx = (processing.width - fittedWidth) / 2;
    const dy = (processing.height - fittedHeight) / 2;
    processingCtx.drawImage(image, dx, dy, fittedWidth, fittedHeight);

    const imageData = processingCtx.getImageData(0, 0, processing.width, processing.height);
    const pixels = imageData.data;

    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = Math.max(0, Math.min(255, (pixels[i] - 128) * 1.45 + 128));
      pixels[i + 1] = Math.max(0, Math.min(255, (pixels[i + 1] - 128) * 1.45 + 128));
      pixels[i + 2] = Math.max(0, Math.min(255, (pixels[i + 2] - 128) * 1.45 + 128));
    }

    const sharp = new Uint8ClampedArray(pixels);
    for (let y = 1; y < processing.height - 1; y++) {
      for (let x = 1; x < processing.width - 1; x++) {
        const index = (y * processing.width + x) * 4;
        for (let channel = 0; channel < 3; channel++) {
          const top = pixels[index - processing.width * 4 + channel];
          const left = pixels[index - 4 + channel];
          const center = pixels[index + channel];
          const right = pixels[index + 4 + channel];
          const bottom = pixels[index + processing.width * 4 + channel];
          sharp[index + channel] = Math.max(
            0,
            Math.min(255, center * 5 - top - left - right - bottom)
          );
        }
      }
    }
    imageData.data.set(sharp);
    processingCtx.putImageData(imageData, 0, 0);
    return processing;
  }

  const sx = Math.round(sourceWidth * 0.25);
  const sy = 0;
  const sw = Math.round(sourceWidth * 0.50);
  const sh = Math.round(sourceHeight * 0.80);

  const processing = document.createElement("canvas");
  processing.width = sw;
  processing.height = sh;
  const processingCtx = processing.getContext("2d", { willReadFrequently: true });
  processingCtx.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);

  const imageData = processingCtx.getImageData(0, 0, sw, sh);
  const pixels = imageData.data;

  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = Math.max(0, Math.min(255, (pixels[i] - 128) * 1.45 + 128));
    pixels[i + 1] = Math.max(0, Math.min(255, (pixels[i + 1] - 128) * 1.45 + 128));
    pixels[i + 2] = Math.max(0, Math.min(255, (pixels[i + 2] - 128) * 1.45 + 128));
  }

  const sharp = new Uint8ClampedArray(pixels);
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const index = (y * sw + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const top = pixels[index - sw * 4 + channel];
        const left = pixels[index - 4 + channel];
        const center = pixels[index + channel];
        const right = pixels[index + 4 + channel];
        const bottom = pixels[index + sw * 4 + channel];
        sharp[index + channel] = Math.max(
          0,
          Math.min(255, center * 5 - top - left - right - bottom)
        );
      }
    }
  }
  imageData.data.set(sharp);
  processingCtx.putImageData(imageData, 0, 0);
  return processing;
}

function averageBlock(pixels, sourceWidth, x0, y0, x1, y1) {
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * sourceWidth + x) * 4;
      r += pixels[i];
      g += pixels[i + 1];
      b += pixels[i + 2];
      count++;
    }
  }

  if (!count) return { r: 0, g: 0, b: 0 };
  return { r: r / count, g: g / count, b: b / count };
}

function buildParticles(processing, customPhoto = false) {
  const isMobile = window.innerWidth < 768;
  const columns = customPhoto
    ? (isMobile ? CUSTOM_MOBILE_COLUMNS : CUSTOM_DESKTOP_COLUMNS)
    : (isMobile ? MOBILE_COLUMNS : DESKTOP_COLUMNS);
  const rows = customPhoto
    ? (isMobile ? CUSTOM_MOBILE_ROWS : CUSTOM_DESKTOP_ROWS)
    : (isMobile ? MOBILE_ROWS : DESKTOP_ROWS);
  const sourceCtx = processing.getContext("2d", { willReadFrequently: true });
  const sourceWidth = processing.width;
  const sourceHeight = processing.height;
  const pixels = sourceCtx.getImageData(0, 0, sourceWidth, sourceHeight).data;
  const nextParticles = [];
  let zeros = 0;
  let ones = 0;
  let red = 0;

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const x0 = Math.floor((x * sourceWidth) / columns);
      const x1 = Math.floor(((x + 1) * sourceWidth) / columns);
      const y0 = Math.floor((y * sourceHeight) / rows);
      const y1 = Math.floor(((y + 1) * sourceHeight) / rows);
      const { r, g, b } = averageBlock(pixels, sourceWidth, x0, y0, x1, y1);

      const brightness = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const isSkin = r > g && g > b && (r - b) >= 15 && (r - b) <= 140 && r > 75;

      const ex = ((x / columns) - 0.57) / 0.36;
      const ey = ((y / rows) - 0.36) / 0.44;
      const distance = Math.sqrt(ex * ex + ey * ey);
      const mask = distance < 0.85
        ? 1
        : Math.max(0.04, 1 - (distance - 0.85) * 2.2);

      let probability = (Math.pow(brightness, 1.35) * 1.05 + 0.03) * mask;
      if (isSkin) probability = Math.min(1, probability + 0.35);
      if (!isSkin && g >= r - 5) probability *= 0.25;
      if (!isSkin && brightness < 0.18) probability *= 0.5;
      if (!isMobile) {
        probability = Math.min(1, probability * (customPhoto ? 2.05 : 2.25));
      }

      if (random() < probability) {
        const character = random() < 0.5 ? "0" : "1";
        const finalX = (x + 0.5) * (FINAL_WIDTH / columns);
        const finalY = (y + 0.5) * (FINAL_HEIGHT / rows);

        let alpha = 35 + 220 * Math.pow(brightness, 1.1);
        if (isSkin) alpha += 30;
        alpha = Math.min(255, alpha);

        let color;
        if (r > 130 && g < 75 && b < 90 && r > g * 2.2) {
          color = "rgb(255,35,50)";
          red++;
        } else {
          color = `rgb(${Math.round(alpha)},${Math.round(alpha)},${Math.round(Math.min(255, alpha + 12))})`;
        }

        character === "0" ? zeros++ : ones++;
        const startX = random() * FINAL_WIDTH;
        const startY = random() * FINAL_HEIGHT;
        nextParticles.push({
          character,
          finalX,
          finalY,
          x: startX,
          y: startY,
          vx: 0,
          vy: 0,
          startX,
          startY,
          delay: (x / (columns - 1)) * 4.15 + random() * 0.05,
          duration: 0.7 + random() * 0.15,
          phase: random() * Math.PI * 2,
          color
        });
      }
    }
  }

  particles = nextParticles;
  const photoCount = document.getElementById("photo-count");
  if (photoCount) {
    photoCount.textContent = `${zeros + ones} dígitos · ${zeros} ceros · ${ones} unos`;
  }
  console.log(`[digit-smile] 0s: ${zeros}`);
  console.log(`[digit-smile] 1s: ${ones}`);
  console.log(`[digit-smile] total: ${zeros + ones}`);
  console.log(`[digit-smile] red headband digits: ${red}`);
  console.log(`[digit-smile] mode: ${isMobile ? "mobile" : "desktop"}; grid: ${columns}x${rows}`);
}

function setPointer(event) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * FINAL_WIDTH;
  pointer.y = ((event.clientY - rect.top) / rect.height) * FINAL_HEIGHT;
  pointer.active = true;
}

canvas.addEventListener("pointermove", setPointer);
canvas.addEventListener("pointerleave", () => {
  pointer.active = false;
});

function disperse() {
  scatterUntil = performance.now() + 950;
  for (const particle of particles) {
    particle.vx += (random() - 0.5) * 18;
    particle.vy += (random() - 0.5) * 18;
  }
}

canvas.addEventListener("pointerdown", (event) => {
  setPointer(event);
  disperse();
});

function animate(now) {
  const elapsedBeforeFrame = (now - phaseStart) / 1000;
  const renderInterval = elapsedBeforeFrame >= 5.8
    ? 1000 / 60
    : (particles.length > 22000 ? 1000 / 30 : 1000 / 60);
  if (now - lastFrameTime < renderInterval) {
    requestAnimationFrame(animate);
    return;
  }
  lastFrameTime = now;

  const elapsed = (now - phaseStart) / 1000;
  const delta = Math.min(2, (now - lastTime) / 16.667);
  lastTime = now;

  ctx.fillStyle = "#07070c";
  ctx.fillRect(0, 0, FINAL_WIDTH, FINAL_HEIGHT);

  let cameraScale = 1;
  let cameraX = 0;
  let cameraY = 0;
  if (elapsed > 5.5) {
    const zoomTime = Math.min(1, (elapsed - 5.5) / 10);
    const zoomEase = zoomTime * zoomTime * (3 - 2 * zoomTime);
    cameraScale = 1 + zoomEase * 0.16;
    cameraX = (FINAL_WIDTH * 0.5 - cameraScale * EYE_CENTER_X) * zoomEase;
    cameraY = (FINAL_HEIGHT * 0.5 - cameraScale * EYE_CENTER_Y) * zoomEase;
  }

  ctx.save();
  ctx.translate(cameraX, cameraY);
  ctx.scale(cameraScale, cameraScale);

  if (elapsed >= 5.8) {
    if (!formedCache) {
      formedCache = document.createElement("canvas");
      formedCache.width = FINAL_WIDTH;
      formedCache.height = FINAL_HEIGHT;
      const cacheCtx = formedCache.getContext("2d", { alpha: false });
      cacheCtx.fillStyle = "#07070c";
      cacheCtx.fillRect(0, 0, FINAL_WIDTH, FINAL_HEIGHT);
      cacheCtx.font = "700 7px monospace";
      cacheCtx.textBaseline = "top";
      cacheCtx.textAlign = "left";
      for (const particle of particles) {
        cacheCtx.fillStyle = particle.color;
        cacheCtx.fillText(particle.character, particle.finalX - 3.5, particle.finalY - 3.5);
      }
    }

    ctx.drawImage(formedCache, 0, 0);
    ctx.font = "700 7px monospace";
    ctx.textBaseline = "top";
    ctx.textAlign = "left";

    const isScattering = now < scatterUntil;
    if (isScattering) {
      for (let i = 0; i < particles.length; i += 8) {
        const particle = particles[i];
        if (!particle.scatterX) {
          particle.scatterX = random() * FINAL_WIDTH;
          particle.scatterY = random() * FINAL_HEIGHT;
        }
        ctx.fillStyle = particle.color;
        ctx.fillText(particle.character, particle.scatterX - 3.5, particle.scatterY - 3.5);
      }
    } else if (pointer.active) {
      for (const particle of particles) {
        const dx = particle.finalX - pointer.x;
        const dy = particle.finalY - pointer.y;
        const distanceSquared = dx * dx + dy * dy;
        const radius = 48;
        if (distanceSquared < radius * radius && distanceSquared > 0.01) {
          const distance = Math.sqrt(distanceSquared);
          const force = (radius - distance) * 0.16;
          ctx.fillStyle = particle.color;
          ctx.fillText(
            particle.character,
            particle.finalX - 3.5 + (dx / distance) * force,
            particle.finalY - 3.5 + (dy / distance) * force
          );
        }
      }
    }

    ctx.restore();
    requestAnimationFrame(animate);
    return;
  }

  ctx.font = "700 7px monospace";
  ctx.textBaseline = "top";
  ctx.textAlign = "left";

  const isScattering = now < scatterUntil;

  for (const particle of particles) {
    let targetX = particle.finalX;
    let targetY = particle.finalY;

    if (elapsed < particle.delay) {
      continue;
    }

    if (elapsed < particle.delay + particle.duration) {
      const raw = (elapsed - particle.delay) / particle.duration;
      const t = Math.max(0, Math.min(1, raw));
      const eased = 1 - Math.pow(1 - t, 3);
      particle.x = particle.startX * (1 - eased) + particle.finalX * eased;
      particle.y = particle.startY * (1 - eased) + particle.finalY * eased;
    } else if (isScattering) {
      if (!particle.scatterX) {
        particle.scatterX = random() * FINAL_WIDTH;
        particle.scatterY = random() * FINAL_HEIGHT;
      }
      targetX = particle.scatterX;
      targetY = particle.scatterY;
    } else {
      particle.scatterX = undefined;
      particle.scatterY = undefined;
      const floatX = Math.sin(now * 0.00055 + particle.phase) * 0.55;
      const floatY = Math.cos(now * 0.00048 + particle.phase) * 0.45;
      targetX = particle.finalX + floatX;
      targetY = particle.finalY + floatY;
    }

    const physicsScale = particles.length > 22000 ? 0.012 : 0.018;
    particle.vx += (targetX - particle.x) * physicsScale * delta;
    particle.vy += (targetY - particle.y) * physicsScale * delta;

    if (pointer.active) {
      const dx = particle.x - pointer.x;
      const dy = particle.y - pointer.y;
      const distanceSquared = dx * dx + dy * dy;
      const radius = 48;
      if (distanceSquared < radius * radius && distanceSquared > 0.01) {
        const distance = Math.sqrt(distanceSquared);
        const force = (radius - distance) * 0.16;
        particle.vx += (dx / distance) * force * delta;
        particle.vy += (dy / distance) * force * delta;
      }
    }

    particle.vx *= Math.pow(0.82, delta);
    particle.vy *= Math.pow(0.82, delta);
    particle.x += particle.vx * delta;
    particle.y += particle.vy * delta;

    ctx.fillStyle = particle.color;
    ctx.fillText(particle.character, particle.x - 3.5, particle.y - 3.5);
  }

  if (elapsed <= 5) {
    const sweepX = Math.min(FINAL_WIDTH, (elapsed / 5) * FINAL_WIDTH);
    const sweep = ctx.createLinearGradient(sweepX - 48, 0, sweepX + 48, 0);
    sweep.addColorStop(0, "rgba(255,255,255,0)");
    sweep.addColorStop(0.5, "rgba(255,255,255,0.16)");
    sweep.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sweep;
    ctx.fillRect(sweepX - 48, 0, 96, FINAL_HEIGHT);
  }

  ctx.restore();
  requestAnimationFrame(animate);
}

function loadPortrait(source, objectUrl = null, customPhoto = false) {
  const loadId = ++portraitLoadId;
  loading.textContent = "Cargando retrato...";
  loading.classList.remove("is-hidden");
  formedCache = null;
  currentCustomPhoto = customPhoto;
  random = mulberry32(0x0d17d511);
  scatterUntil = 0;
  pointer.active = false;

  ctx.fillStyle = "#07070c";
  ctx.fillRect(0, 0, FINAL_WIDTH, FINAL_HEIGHT);
  if (activeObjectUrl && activeObjectUrl !== objectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
  }
  if (objectUrl) activeObjectUrl = objectUrl;

  const image = new Image();
  image.onload = () => {
    if (loadId !== portraitLoadId) return;
    const processing = drawToProcessingCanvas(image, customPhoto);
    buildParticles(processing, customPhoto);
    loading.classList.add("is-hidden");
    phaseStart = performance.now();
    lastTime = phaseStart;
    lastFrameTime = 0;
    if (!animationStarted) {
      animationStarted = true;
      requestAnimationFrame(animate);
    }
  };
  image.onerror = () => {
    if (loadId !== portraitLoadId) return;
    loading.textContent = "No se pudo cargar la foto";
  };
  image.src = source;
}

const photoInput = document.getElementById("photo-input");
const photoButton = document.getElementById("photo-button");
const photoName = document.getElementById("photo-name");

photoButton.addEventListener("click", () => photoInput.click());
photoInput.addEventListener("change", () => {
  const file = photoInput.files && photoInput.files[0];
  if (!file) return;
  photoName.textContent = file.name;
  const reader = new FileReader();
  reader.onload = () => {
    const sourceImage = new Image();
    sourceImage.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(sourceImage.naturalWidth, sourceImage.naturalHeight));
      const normalized = document.createElement("canvas");
      normalized.width = Math.max(1, Math.round(sourceImage.naturalWidth * scale));
      normalized.height = Math.max(1, Math.round(sourceImage.naturalHeight * scale));
      const normalizedCtx = normalized.getContext("2d");
      normalizedCtx.drawImage(sourceImage, 0, 0, normalized.width, normalized.height);
      const dataUrl = normalized.toDataURL("image/jpeg", 0.92);
      try {
        sessionStorage.setItem(SAVED_PHOTO_KEY, dataUrl);
        localStorage.setItem(SAVED_PHOTO_LOCAL_KEY, dataUrl);
      } catch (_) {}
      loadPortrait(dataUrl, null, true);
    };
    sourceImage.src = reader.result;
  };
  reader.readAsDataURL(file);
});

let savedPhoto = null;
try {
  savedPhoto = localStorage.getItem(SAVED_PHOTO_LOCAL_KEY)
    || sessionStorage.getItem(SAVED_PHOTO_KEY);
} catch (_) {}
loadPortrait(savedPhoto || "foto.jpg?v=20", null, Boolean(savedPhoto));
