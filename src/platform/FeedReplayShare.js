const failure = (code) => Object.assign(new Error(code), { code });

export async function shareReplay({ platform, replay, data, cache, signal, onProgress = () => {} }) {
  const mode = platform.videoShareMode?.();
  if (!mode) throw failure('replay-unsupported');
  if (!replay) throw failure('replay-empty');
  if (signal?.aborted) throw failure('CANCELLED');
  if (!cache.blob) cache.blob = await replay.encode({ signal, onProgress: (ratio) => onProgress('encode', ratio) });
  if (signal?.aborted) throw failure('CANCELLED');
  let attachment;
  if (mode === 'upload') {
    if (!cache.receipt) {
      onProgress('upload', 0);
      const uploaded = await platform.uploadFeedVideo(cache.blob, {
        requestId: data.requestId, signal,
        onProgress: ({ loaded, total }) => onProgress('upload', total ? loaded / total : 0),
      });
      if (!uploaded?.receipt) throw failure('replay-upload-failed');
      cache.receipt = uploaded.receipt;
    }
    attachment = { videoReceipt: cache.receipt };
  } else {
    // Older video-capable hosts accept small MP4s directly. Never disguise a
    // WebM as MP4, or silently drop the requested clip and post only text.
    if (cache.blob.type !== 'video/mp4' || cache.blob.size > 5 * 1024 * 1024) throw failure('replay-unsupported');
    if (!cache.inline) cache.inline = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result); reader.onerror = () => reject(failure('replay-encode-failed'));
      reader.readAsDataURL(cache.blob);
    });
    attachment = { video: cache.inline };
  }
  if (signal?.aborted) throw failure('CANCELLED');
  onProgress('confirm', 1);
  try { return await platform.shareToFeed({ ...data, ...attachment }); }
  catch (error) {
    // Upload receipts expire; re-request one for the same immutable upload on retry.
    if (error.code === 'INVALID_INPUT') cache.receipt = null;
    throw error;
  }
}
