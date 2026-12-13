import { stageSize, fit } from './model.mjs';

export function outputRect(canvas, grid) {
  const stage = fit(stageSize.width, stageSize.height, { x: 0, y: 0, width: canvas.width, height: canvas.height });
  return grid ? fit(grid.width, grid.height, stage) : stage;
}

export function syncCanvas(canvas) {
  const bounds = canvas.getBoundingClientRect();
  const width = Math.max(1, Math.round(bounds.width * devicePixelRatio));
  const height = Math.max(1, Math.round(bounds.height * devicePixelRatio));
  if (canvas.width === width && canvas.height === height) return false;
  canvas.width = width;
  canvas.height = height;
  return true;
}

export class PixelDisplay {
  constructor(canvas) {
    this.canvas = canvas;
    this.source = document.createElement('canvas');
    this.dots = document.createElement('canvas');
    this.mask = document.createElement('canvas');
  }

  setMask(width, height, shape) {
    this.maskKey = `${width}/${height}/${shape}`;
    const pitch = 8;
    this.mask.width = this.dots.width = width * pitch;
    this.mask.height = this.dots.height = height * pitch;
    const ctx = this.mask.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const left = x * pitch, top = y * pitch;
        if (shape === 'round') {
          ctx.moveTo(left + 7.45, top + 4);
          ctx.arc(left + 4, top + 4, 3.45, 0, 2 * Math.PI);
        } else ctx.rect(left + 0.55, top + 0.55, 6.9, 6.9);
      }
    }
    ctx.fill();
  }

  paint(frame, preview = false) {
    syncCanvas(this.canvas);
    const ctx = this.canvas.getContext('2d');
    ctx.fillStyle = preview ? '#111720' : '#000';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!frame) return;
    const { width, height, shape, data } = frame;
    if (this.source.width !== width || this.source.height !== height) {
      this.source.width = width;
      this.source.height = height;
    }
    const rgb = this.source.getContext('2d');
    rgb.putImageData(new ImageData(data, width, height), 0, 0);
    if (this.maskKey !== `${width}/${height}/${shape}`) this.setMask(width, height, shape);
    const dots = this.dots.getContext('2d');
    dots.clearRect(0, 0, this.dots.width, this.dots.height);
    if (preview && frame.drawing) {
      dots.fillStyle = '#26303c';
      dots.fillRect(0, 0, this.dots.width, this.dots.height);
    }
    dots.imageSmoothingEnabled = false;
    dots.drawImage(this.source, 0, 0, this.dots.width, this.dots.height);
    dots.globalCompositeOperation = 'destination-in';
    dots.drawImage(this.mask, 0, 0);
    dots.globalCompositeOperation = 'source-over';
    const stage = outputRect(this.canvas);
    const grid = outputRect(this.canvas, frame);
    ctx.fillStyle = '#000';
    ctx.fillRect(stage.x, stage.y, stage.width, stage.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(this.dots, grid.x, grid.y, grid.width, grid.height);
  }
}
