/** 装载静音循环的电视视频，管理内置或导入素材及其资源释放。 */
export const PLACEHOLDER_VIDEO_URL = `${import.meta.env.BASE_URL}media/pis-placeholder.mp4`;

const loadTimeoutMs = 15000;
const cancelled = () => new DOMException('已取消视频加载。', 'AbortError');

/** A decoded, silent video, owned by its caller until dispose() is called. */
export async function createVideoSource(file?: File | null, signal?: AbortSignal): Promise<{ element: HTMLVideoElement; dispose: () => void }> {
  if (signal?.aborted) throw cancelled();
  const element = document.createElement('video');
  element.muted = true;
  element.defaultMuted = true;
  element.volume = 0;
  element.playsInline = true;
  element.loop = true;
  element.preload = 'auto';
  const objectUrl = file ? URL.createObjectURL(file) : undefined;
  let disposed = false;
  let clearLoading = () => {};
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearLoading();
    element.pause();
    element.removeAttribute('src');
    // load() releases the decoder and pending network requests after removing src.
    try { element.load(); } catch { /* Some browsers reject load() after a media failure. */ }
    element.remove();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  };

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearLoading();
        if (error) reject(error);
        else resolve();
      };
      const ready = () => {
        // Metadata alone is insufficient: drawImage needs a decoded video frame.
        if (element.readyState >= 2 && element.videoWidth > 0 && element.videoHeight > 0) finish();
      };
      const failed = () => finish(new Error('无法读取视频，请选择浏览器支持的 MP4、WebM 或其他视频文件。'));
      const aborted = () => finish(cancelled());
      const timeout = setTimeout(() => finish(new Error('视频加载超时，请检查文件后重试。')), loadTimeoutMs);
      clearLoading = () => {
        clearTimeout(timeout);
        element.removeEventListener('loadedmetadata', ready);
        element.removeEventListener('loadeddata', ready);
        element.removeEventListener('canplay', ready);
        element.removeEventListener('error', failed);
        signal?.removeEventListener('abort', aborted);
      };
      element.addEventListener('loadedmetadata', ready);
      element.addEventListener('loadeddata', ready);
      element.addEventListener('canplay', ready);
      element.addEventListener('error', failed);
      signal?.addEventListener('abort', aborted, { once: true });
      if (signal?.aborted) { aborted(); return; }
      element.src = objectUrl ?? PLACEHOLDER_VIDEO_URL;
      element.load();
      ready();
    });
    return { element, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
