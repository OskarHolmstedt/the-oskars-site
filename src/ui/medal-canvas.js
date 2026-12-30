/**
 * @file Procedural HTML5 Canvas renderer and hydration for minted director medals.
 * Extracted from src/ui/trophies.js so medal rendering is isolated from trophy card markup.
 */

(function () {
  const medalCanvasCache = new Map();
  const medalReliefCache = new Map();

  /**
   * Renders a minted director medal onto the provided canvas.
   * Applies the user-approved flat low-relief algorithm with single-direction raking light (135°),
   * 3px multi-pass smoothing, 35% relief height, subtle linear metallic field, and 4% sheen.
   * @param {HTMLCanvasElement} canvas Destination canvas.
   * @param {HTMLImageElement} img Loaded portrait image.
   * @param {string} tierKey 'essentialist' | 'completionist' | 'sycophant' (or 'bronze' | 'silver' | 'gold').
   * @param {Object} [options]
   */
  window.renderDirectorMedalCanvas = function (
    canvas,
    img,
    tierKey,
    options = {},
  ) {
    if (!canvas || !img) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width || 180;
    const h = canvas.height || 180;
    const procSize = 180;
    const angle = options.angle ?? 135;
    const reliefHeight = options.reliefHeight ?? 0.35;
    const sheenAmount = options.sheenAmount ?? 0.04;

    const imgKey = img.src || img.currentSrc || "img";
    let reliefCanvas = medalReliefCache.get(imgKey);

    if (!reliefCanvas && typeof document !== "undefined") {
      try {
        const cOff = document.createElement("canvas");
        cOff.width = procSize;
        cOff.height = procSize;
        const ctxOff = cOff.getContext("2d", { willReadFrequently: true });
        if (ctxOff) {
          const natW = img.naturalWidth || img.width || procSize;
          const natH = img.naturalHeight || img.height || procSize;
          const minDim = Math.min(natW, natH);
          const sx = Math.max(0, (natW - minDim) / 2);
          const sy = Math.max(0, Math.min(natH - minDim, natH * 0.05));

          ctxOff.drawImage(
            img,
            sx,
            sy,
            minDim,
            minDim,
            0,
            0,
            procSize,
            procSize,
          );
          const imgData = ctxOff.getImageData(0, 0, procSize, procSize);
          const data = imgData.data;

          const rawGrayscale = new Float32Array(procSize * procSize);
          for (let i = 0; i < procSize * procSize; i++) {
            rawGrayscale[i] =
              0.299 * data[i * 4] +
              0.587 * data[i * 4 + 1] +
              0.114 * data[i * 4 + 2];
          }

          // Broad 3px multi-pass smoothing on grayscale luminance
          let current = rawGrayscale;
          for (let pass = 0; pass < 3; pass++) {
            const next = new Float32Array(procSize * procSize);
            for (let y = 1; y < procSize - 1; y++) {
              const yRow = y * procSize;
              const yPrev = (y - 1) * procSize;
              const yNext = (y + 1) * procSize;
              for (let x = 1; x < procSize - 1; x++) {
                next[yRow + x] =
                  current[yPrev + (x - 1)] * 0.075 +
                  current[yPrev + x] * 0.125 +
                  current[yPrev + (x + 1)] * 0.075 +
                  current[yRow + (x - 1)] * 0.125 +
                  current[yRow + x] * 0.2 +
                  current[yRow + (x + 1)] * 0.125 +
                  current[yNext + (x - 1)] * 0.075 +
                  current[yNext + x] * 0.125 +
                  current[yNext + (x + 1)] * 0.075;
              }
            }
            current = next;
          }

          // Central difference gradients
          const gradX = new Float32Array(procSize * procSize);
          const gradY = new Float32Array(procSize * procSize);
          for (let y = 1; y < procSize - 1; y++) {
            const yRow = y * procSize;
            for (let x = 1; x < procSize - 1; x++) {
              gradX[yRow + x] =
                (current[yRow + (x + 1)] - current[yRow + (x - 1)]) * 0.5;
              gradY[yRow + x] =
                (current[(y + 1) * procSize + x] -
                  current[(y - 1) * procSize + x]) *
                0.5;
            }
          }

          const rad = (angle * Math.PI) / 180;
          const lx = Math.cos(rad);
          const ly = Math.sin(rad);

          reliefCanvas = document.createElement("canvas");
          reliefCanvas.width = procSize;
          reliefCanvas.height = procSize;
          const ctxRelief = reliefCanvas.getContext("2d");
          const reliefData = ctxRelief.createImageData(procSize, procSize);

          for (let i = 0; i < procSize * procSize; i++) {
            const d = (gradX[i] * lx + gradY[i] * ly) * reliefHeight * 12;
            const v = Math.max(95, Math.min(160, 128 + d));
            const idx = i * 4;
            reliefData.data[idx] = v;
            reliefData.data[idx + 1] = v;
            reliefData.data[idx + 2] = v;
            reliefData.data[idx + 3] = 255;
          }

          ctxRelief.putImageData(reliefData, 0, 0);
          medalReliefCache.set(imgKey, reliefCanvas);
        }
      } catch (err) {
        // Graceful fallback on canvas SecurityError or context issue
        reliefCanvas = null;
      }
    }

    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    const r = w / 2 - 4;

    const metal =
      tierKey === "essentialist" || tierKey === "bronze"
        ? "bronze"
        : tierKey === "completionist" || tierKey === "silver"
          ? "silver"
          : "gold";

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    // Subtle linear gradient field across coin
    const rad = (angle * Math.PI) / 180;
    const x1 = cx - r * Math.cos(rad);
    const y1 = cy - r * Math.sin(rad);
    const x2 = cx + r * Math.cos(rad);
    const y2 = cy + r * Math.sin(rad);
    const linGrad = ctx.createLinearGradient(x1, y1, x2, y2);

    if (metal === "bronze") {
      linGrad.addColorStop(0, "#a65e2b");
      linGrad.addColorStop(1, "#663412");
    } else if (metal === "silver") {
      linGrad.addColorStop(0, "#b8c4d2");
      linGrad.addColorStop(1, "#818e9e");
    } else {
      linGrad.addColorStop(0, "#caa232");
      linGrad.addColorStop(1, "#8c6710");
    }

    ctx.fillStyle = linGrad;
    ctx.fillRect(0, 0, w, h);

    // Rim edge bevel
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 1, 0, Math.PI * 2);
    ctx.stroke();

    // Beaded pearl rim
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = 1.3;
    ctx.setLineDash([2.5, 4.5]);
    ctx.beginPath();
    ctx.arc(cx, cy, r - 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Inner groove
    ctx.strokeStyle = "rgba(0, 0, 0, 0.20)";
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 12, 0, Math.PI * 2);
    ctx.stroke();

    // Cameo relief layer blending
    if (reliefCanvas) {
      const innerR = r - 13;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
      ctx.clip();

      const drawSize = innerR * 2.05;
      const drawX = cx - drawSize / 2;
      const drawY = cy - drawSize / 2;

      ctx.globalCompositeOperation = "soft-light";
      ctx.drawImage(reliefCanvas, drawX, drawY, drawSize, drawSize);

      ctx.globalAlpha = 0.35;
      ctx.globalCompositeOperation = "overlay";
      ctx.drawImage(reliefCanvas, drawX, drawY, drawSize, drawSize);
      ctx.restore();
    }

    // Highlight sheen
    if (sheenAmount > 0) {
      const sheen = ctx.createLinearGradient(0, 0, w, h);
      sheen.addColorStop(0, `rgba(255, 255, 255, ${sheenAmount})`);
      sheen.addColorStop(0.5, "rgba(255, 255, 255, 0)");
      sheen.addColorStop(1, `rgba(0, 0, 0, ${sheenAmount * 0.8})`);
      ctx.fillStyle = sheen;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  };

  /**
   * Hydrates all director medal elements within the given root container.
   * @param {HTMLElement|Document} [root]
   */
  window.hydrateTrophyMedals = function (root) {
    if (typeof document === "undefined" || !document.querySelectorAll) return;
    const container = root || document;
    const elements = container.querySelectorAll("[data-trophy-medal-person]");
    if (!elements || !elements.length) return;

    elements.forEach((el) => {
      if (el.querySelector(".trophy-medal-canvas")) return;

      const personId = el.dataset.trophyMedalPerson;
      const tier = el.dataset.trophyMedalTier || "sycophant";
      const portraitUrl = window.resolvePersonPortraitUrl?.(personId);

      if (!portraitUrl) return;

      const cacheKey = `${portraitUrl}::${tier}`;
      const canvas = document.createElement("canvas");
      canvas.className = "trophy-medal-canvas";
      canvas.width = 180;
      canvas.height = 180;
      canvas.setAttribute("aria-hidden", "true");

      if (medalCanvasCache.has(cacheKey)) {
        const cached = medalCanvasCache.get(cacheKey);
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(cached, 0, 0);
          el.appendChild(canvas);
          el.classList.add("has-minted-medal");
        }
        return;
      }

      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        window.renderDirectorMedalCanvas(canvas, img, tier);
        medalCanvasCache.set(cacheKey, canvas);
        el.appendChild(canvas);
        el.classList.add("has-minted-medal");
      };
      img.src = portraitUrl;
    });
  };

  if (
    typeof window !== "undefined" &&
    typeof requestAnimationFrame === "function"
  ) {
    requestAnimationFrame(() => window.hydrateTrophyMedals?.());
  }
})();
