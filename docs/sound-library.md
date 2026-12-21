# Sound library

Importing, storing, finding and previewing the user's own sounds. For playing
them as notes, see [instruments.md](instruments.md).

## Layers

```
Browser / ImportedSounds     React: the Imported section of the browser
        │
useAssets                    React state: list, progress, errors
        │
AssetLibrary                 import, duplicates, rename, delete, usage. No React, no Web Audio
        │         └───── asset.ts         metadata, file checks, category guess (pure)
        │                importFiles.ts   file picker / drop -> files with their folder
AssetStore                   the storage interface
        └── createIndexedDbAssetStore     the only code that touches IndexedDB
```

All in `src/assets/`, except the two components in `src/project/`. Nothing is
uploaded anywhere.

## How the engine plays an imported sound

An imported sound has the address `asset:<id>`, which works anywhere a sample
URL does: `loadInstrument`, `previewSample`, `SampleLibrary.load`.
`SampleLibrary` gets the bytes for such an address from the `readAsset`
function `App` passes to `AudioEngine`. Caching, sharing one load between
callers, retry after a failure and `SampleLoadError` are the same code as for
URLs, and the engine doesn't know IndexedDB exists.

`previewSample(url)` plays a sound once without making it an instrument. A new
preview replaces the last, `stop()` ends it, and it goes straight to the master
bus so a muted track can't silence it.

## Decisions

- **An asset's id is a hash of the file's contents.** The same file under
  another name is found as a duplicate, and importing a deleted file again
  gives it the id it had, so anything that refers to it works again.
- **Metadata and audio are in separate object stores**, written in one
  transaction. Listing the library reads no audio.
- **Files are identified by their first bytes**, not by extension or the
  browser's MIME type. Whether the browser can decode one is only known when it
  is played; a failure shows on that row.
- **Files are imported one at a time**, so a large pack is never in memory at
  once. A bad file is skipped and reported. If storage fills up, the import
  stops and keeps what was added.
- **Categories are guessed** from the file name, then its folders. Sounds from
  an imported folder are listed under that folder, loose files under their type.

## Limits

- Sounds live in one browser on one computer. After the first import the app
  asks the browser not to clear them, which it may refuse.
- A project doesn't contain the sounds it uses.
- 100 MB per file.
- Hashing needs a secure page: `https://`, or `localhost` during development.
- Decoded sounds stay in memory until deleted or the page closes.

## Dropping sounds

| Dropped on | Result |
| --- | --- |
| Empty space on a melody track | A sample becomes a recording there; an instrument starts a new melody |
| A melody's clip | That melody plays with the sound |
| Anywhere else on the playlist | The same as empty space, on a new track |
| The piano roll | The open melody plays with the sound |

Audio files from outside the browser are imported first, then treated the same.
`useSoundDrop` does the playlist's part. See [arrangement.md](arrangement.md)
for how recordings play.

## Next

Dragging sounds onto drum rows.
