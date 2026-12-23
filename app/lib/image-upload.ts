export function readImageAsDataUrl(file: File) {
  if (file.size > 1024 * 1024) {
    return Promise.reject(new Error("Choose an image smaller than 1 MB."));
  }
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
    return Promise.reject(new Error("Choose a PNG, JPEG, WebP, or GIF image."));
  }
  const reader = new FileReader();
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("The image file could not be read."));
    };
    reader.onerror = () => reject(new Error("The image file could not be read."));
    reader.readAsDataURL(file);
  });
}