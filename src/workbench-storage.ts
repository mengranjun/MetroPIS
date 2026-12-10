import { loadAudioLibrary, saveAudioLibrary, type AudioLibraryState } from './audio-library';

// Queue draft saves and project imports share one writer, even before the workbench is opened.
let libraryWriteChain: Promise<void> = Promise.resolve();
export function writeWorkbenchSnapshot(library: AudioLibraryState) {
  libraryWriteChain = libraryWriteChain.catch(() => {}).then(() => saveAudioLibrary(library));
  return libraryWriteChain;
}

export function mergeProjectQueue(previous: AudioLibraryState, project: AudioLibraryState): AudioLibraryState {
  const assets = new Map(previous.assets.map(asset => [asset.id, asset]));
  for (const asset of project.assets) assets.set(asset.id, asset);
  return { ...project, assets: [...assets.values()] };
}

export async function readWorkbenchSnapshot() {
  await libraryWriteChain.catch(() => {});
  return loadAudioLibrary();
}

export function restoreWorkbenchSnapshot(incoming: AudioLibraryState) {
  const write = libraryWriteChain.catch(() => {}).then(async () => {
    const restored = mergeProjectQueue(await loadAudioLibrary(), incoming);
    await saveAudioLibrary(restored);
    return restored;
  });
  libraryWriteChain = write.then(() => {}, () => {});
  return write;
}

