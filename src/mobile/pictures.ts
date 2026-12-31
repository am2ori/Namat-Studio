/** A picture from the system's picker, in the form the marks on a page keep it. */
export const asDataUrl = ({ bytes, name }: { bytes: Uint8Array; name: string }): Promise<string> =>
  new Promise((resolve, reject) => {
    const type = /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg';
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([bytes], { type }));
  });
