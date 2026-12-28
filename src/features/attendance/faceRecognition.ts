import type * as FaceApi from "face-api.js";

let models: Promise<typeof FaceApi> | undefined;
export function loadFaceModels(): Promise<typeof FaceApi> {
  models ??= import("face-api.js").then(async face => {
    const base = `${import.meta.env.BASE_URL}attendance-models`;
    await Promise.all([
      face.nets.tinyFaceDetector.loadFromUri(base),
      face.nets.faceLandmark68Net.loadFromUri(base),
      face.nets.faceRecognitionNet.loadFromUri(base),
    ]);
    return face;
  }).catch(error => { models = undefined; throw error; });
  return models;
}

export async function captureFaceDescriptor(video: HTMLVideoElement): Promise<number[]> {
  const stream = video.srcObject instanceof MediaStream ? video.srcObject : null;
  if (!stream || !stream.getVideoTracks().some(track => track.readyState === "live" && !track.muted)) {
    throw new Error("No live camera frame. Restart the camera and retry.");
  }
  const face = await loadFaceModels();
  const detections = await face.detectAllFaces(video, new face.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }))
    .withFaceLandmarks().withFaceDescriptors();
  if (!detections.length) throw new Error("No clear face detected. Face the camera in even lighting.");
  if (detections.length !== 1) throw new Error("Only one employee should be visible in the camera frame.");
  return Array.from(detections[0].descriptor);
}
