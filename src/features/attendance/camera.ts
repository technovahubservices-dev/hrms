export function hasVideoFrame(video: HTMLVideoElement | null): boolean {
  return Boolean(video && !video.paused && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0);
}

export function cameraError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  const messages: Record<string, string> = {
    NotAllowedError: "Camera access was denied. Allow camera permission for this site and retry.",
    NotFoundError: "No camera was found. Connect a camera and retry.",
    NotReadableError: "The camera is busy. Close other camera apps and retry.",
    SecurityError: "Camera access requires localhost or HTTPS and allowed site permissions.",
  };
  return messages[name] || (error instanceof Error ? error.message : "The camera could not start.");
}

export function stopCamera(stream: MediaStream | null): void {
  stream?.getTracks().forEach(track => track.stop());
}

export async function attachCamera(video: HTMLVideoElement, stream: MediaStream): Promise<void> {
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  await video.play();
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("Camera opened but no video frame arrived.")), 12_000);
    const check = () => {
      if (hasVideoFrame(video)) { window.clearTimeout(timer); resolve(); }
      else if (stream.getVideoTracks().every(track => track.readyState !== "live")) { window.clearTimeout(timer); reject(new Error("Camera stream ended.")); }
      else window.setTimeout(check, 100);
    };
    check();
  });
}
