import { describe, expect, it } from "vitest";
import { DOC_OPTS, PHOTO_OPTS, needsCompression, targetDimensions } from "../imageCompress";

const MB = 1024 * 1024;

describe("targetDimensions", () => {
  it("achica por el lado más largo y respeta la proporción", () => {
    // Una foto de iPhone en horizontal.
    expect(targetDimensions(4032, 3024, 1600)).toEqual({ width: 1600, height: 1200 });
    // La misma en vertical.
    expect(targetDimensions(3024, 4032, 1600)).toEqual({ width: 1200, height: 1600 });
  });

  it("no agranda una imagen que ya es chica", () => {
    expect(targetDimensions(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });

  it("una imagen muy alargada no se queda en 0 px", () => {
    const r = targetDimensions(10000, 3, 1600);
    expect(r.width).toBe(1600);
    expect(r.height).toBe(1);
  });

  it("tolera medidas inválidas", () => {
    expect(targetDimensions(0, 0, 1600)).toEqual({ width: 0, height: 0 });
    expect(targetDimensions(NaN, 100, 1600)).toEqual({ width: 0, height: 0 });
  });
});

describe("needsCompression", () => {
  it("agarra la foto de teléfono que antes no dejaba subir", () => {
    expect(needsCompression({ type: "image/jpeg", size: 8 * MB }, PHOTO_OPTS)).toBe(true);
  });

  it("deja pasar los PDF sin tocarlos", () => {
    expect(needsCompression({ type: "application/pdf", size: 9 * MB }, DOC_OPTS)).toBe(false);
  });

  it("no toca un PNG que ya entra, para no aplanar su transparencia", () => {
    expect(needsCompression({ type: "image/png", size: 200 * 1024 }, PHOTO_OPTS)).toBe(false);
    // Uno grande sí se recomprime: pesa demasiado para la tienda.
    expect(needsCompression({ type: "image/png", size: 6 * MB }, PHOTO_OPTS)).toBe(true);
  });

  it("no rompe los GIF animados", () => {
    expect(needsCompression({ type: "image/gif", size: 6 * MB }, PHOTO_OPTS)).toBe(false);
  });

  it("un JPEG chico igual pasa por el canvas (corrige la rotación de la cámara)", () => {
    expect(needsCompression({ type: "image/jpeg", size: 120 * 1024 }, PHOTO_OPTS)).toBe(true);
  });

  it("los documentos aguantan más peso que las fotos de producto", () => {
    const receipt = { type: "image/jpeg", size: 1200 * 1024 };
    expect(needsCompression(receipt, PHOTO_OPTS)).toBe(true);
    expect(DOC_OPTS.maxBytes).toBeGreaterThan(PHOTO_OPTS.maxBytes);
    expect(DOC_OPTS.maxDim).toBeGreaterThan(PHOTO_OPTS.maxDim);
  });
});
