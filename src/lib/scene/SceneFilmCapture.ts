import type { PerspectiveCamera, WebGLRenderer } from 'three';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import type { CinematicFrame } from './CinematicTour';
import { sampleCinematicTour } from './CinematicTour';

interface FilmAccess {
  renderer: WebGLRenderer;
  composer: EffectComposer;
  camera: PerspectiveCamera;
  apply: (frame: CinematicFrame, time: number) => void;
  render: () => void;
  restore: () => void;
}

/** 使用现有场景逐帧绘制，输出时间与浏览器实际帧率无关。 */
export class SceneFilmCapture {
  private canvas = document.createElement('canvas');
  private context: CanvasRenderingContext2D;
  private closed = false;
  private busy = false;
  constructor(private access: FilmAccess, width = 1920, height = 1080) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 320 || height < 180 || width > 2560 || height > 1440)
      throw new Error('视频画面尺寸无效');
    this.canvas.width = width;
    this.canvas.height = height;
    const context = this.canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('无法创建视频画布');
    this.context = context;
    access.renderer.setPixelRatio(1);
    access.renderer.setSize(width, height, false);
    access.composer.setPixelRatio(1);
    access.composer.setSize(width, height);
    access.camera.aspect = width / height;
    access.camera.updateProjectionMatrix();
  }
  private draw(time: number): HTMLCanvasElement {
    const frame = sampleCinematicTour(time);
    this.access.apply(frame, time);
    this.access.render();
    // 在同一任务里复制 WebGL 画面，不依赖 preserveDrawingBuffer 或下一次 RAF。
    this.context.drawImage(this.access.renderer.domElement, 0, 0);
    if (frame.fade > 0) {
      this.context.fillStyle = `rgba(12,18,24,${frame.fade})`;
      this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    return this.canvas;
  }
  /** 返回复用画布；调用方须在下一帧前立即创建 VideoFrame 快照。 */
  drawFrame(time: number): HTMLCanvasElement {
    if (this.closed || this.busy || !Number.isFinite(time)) throw new Error('视频捕获状态无效');
    this.busy = true;
    try { return this.draw(time); }
    catch (cause) { this.close(); throw cause; }
    finally { this.busy = false; }
  }
  async frame(time: number): Promise<Blob> {
    if (this.closed || this.busy || !Number.isFinite(time)) throw new Error('视频捕获状态无效');
    this.busy = true;
    try {
      this.draw(time);
      const blob = await new Promise<Blob>((resolve, reject) => this.canvas.toBlob(
        blob => blob ? resolve(blob) : reject(new Error('视频帧导出失败')),
        'image/jpeg', .96,
      ));
      if (this.closed) throw new Error('视频捕获已取消');
      return blob;
    } catch (cause) {
      this.close();
      throw cause;
    } finally { this.busy = false; }
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.canvas.width = this.canvas.height = 1;
    this.access.restore();
  }
}
