# MediaPress 2.2.1 — second review

After the initial code publication, an additional decoder-boundary case reproduced an import hang for recognized images exceeding Pillow's pixel-safety limit. The importer and classifier now recognize that condition and use the existing bounded FFmpeg export fallback, without disabling Pillow's guard. A real decoder-limit regression test verifies both normal and unknown image extensions through import and actual JPEG export.

# MediaPress 2.2.0

- Queue promoted to the main workspace: 427px instead of 63px at 1366×768 with the same representative data; 315px instead of 50px at 960×650. Full-window expansion is available. Running/error states may use additional space.
- Per-file progress, running-row following, readable statuses, visible errors, optional technical details and per-result open/file-folder actions. The list remains selectable while encoding.
- Progress and outcome counters stay inline. Games only open on request. Empty queues cannot export a hidden demo.
- Start skips existing matching outputs; retry targets failed/skipped/cancelled items and keeps previous successful results. Changes are scoped by image/video settings.
- Export settings and destination persist; invalid preferences recover to defaults. Settings in tests and packaged self-test are isolated from user preferences.
- Folder import detects unknown extensions by content and no longer silently stops at 5000 files. Unrecognized files are counted.
- Original dimensions and frame timing are the default, including 4K/60fps and VFR. Compact mode explicitly selects 30fps and a 1920px bound. All audio tracks, supported text subtitles and chapters are retained. HDR-to-SDR and unsupported bitmap subtitles are disclosed.
- An infeasible target size no longer prevents conversion. The saved output carries a visible notice when the target cannot be met.
- Full-range SDR normalization fixes valid videos rejected by the old output-pixel-format check. Corrupt images are rejected instead of incorrectly reported as already optimized.
- One inaccessible source destination no longer blocks unrelated files in an automatic-output batch. Explicit shared-folder failures still request a new destination.

Source tests exercise real FFmpeg/Pillow codecs, original hashes, cancellation, retries, preferences, dense queues, unknown extensions, >2 GiB sparse containers, captions, chapters and audio. Portable launcher tests cover eight preparation/cache/integrity/recovery cases. Packaged self-test exercises the actual frozen desktop view, native playback and exports.
